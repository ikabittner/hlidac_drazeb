/**
 * Cloudflare Worker (varianta A).
 *
 * Naplánovaná úloha běží v noci jednou za hodinu. Každé spuštění má limit
 * 15 minut, proto se práce dělí:
 *   1. jednou denně projde seznamy ÚZSVM (FR1, FR8),
 *   2. ve zbylém čase stahuje detaily aut, které na ně čekají,
 *   3. posoudí běžící auta modelem (odhad ceny, stav, doporučení), je-li klíč,
 *   4. pak pokračuje v doplňování archivu (FR9),
 *   5. nakonec zkontroluje zdraví sběru (FR10).
 */
import { launch } from '@cloudflare/playwright';
import { d1Db } from './db/d1.js';
import { Repo } from './db/repo.js';
import { fetchHttp, pageBrowserFromContext, type PwContext } from './sources/browser.js';
import { RulesExtractor } from './core/extract.js';
import { runDaily, runDetails, runBackfill, SOURCE as UZSVM, type Deps, type RunStats } from './sources/uzsvm/collect.js';
import { checkHealth, sendWebhookAlert } from './monitor.js';
import type { FileStore } from './files.js';
import { handleUi } from './ui/handler.js';
import appHtml from './ui/app.html';
import { ClaudeAssessor } from './core/assess-claude.js';
import { assessPending } from './assess-run.js';

export interface Env {
  DB: D1Database;
  BROWSER: Fetcher;
  FILES?: R2Bucket;
  /** Klíč pro ruční spuštění přes HTTP (wrangler secret). */
  RUN_KEY?: string;
  /** Heslo do webové stránky (wrangler secret). */
  UI_PASSWORD?: string;
  /** Klíč ke Claude API pro posouzení aut (secret, volitelný). */
  ANTHROPIC_API_KEY?: string;
  HD_ALERT_WEBHOOK?: string;
  [k: string]: unknown;
}

/** Rezerva před 15minutovým limitem na úklid, zápis běhu a kontrolu zdraví. */
const BUDGET_MS = 12 * 60 * 1000;

function r2Store(bucket: R2Bucket | undefined): FileStore {
  if (!bucket) {
    // R2 zatím není zapnuté: soubory nestahujeme, odkazy na ně v databázi zůstávají
    return { async put() { throw new Error('úložiště R2 není připojené'); }, async delete() {} };
  }
  return {
    async put(key, bytes, contentType) { await bucket.put(key, bytes, { httpMetadata: { contentType } }); },
    async delete(key) { await bucket.delete(key); },
  };
}

/** Předá textové proměnné z env do process.env, odkud je čte config.ts. */
function exposeVars(env: Env, hasR2: boolean) {
  const p = (globalThis as unknown as { process?: { env: Record<string, string> } }).process;
  if (!p) return;
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string' && k.startsWith('HD_')) p.env[k] = v;
  if (!hasR2) p.env.HD_SAVE_PHOTOS = '0';
}

function pragueDate(d = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(d);
}

export async function runCycle(env: Env, budgetMs = BUDGET_MS): Promise<Record<string, unknown>> {
  exposeVars(env, Boolean(env.FILES));
  const db = d1Db(env.DB as never);
  const repo = new Repo(db);
  const started = Date.now();
  const summary: Record<string, unknown> = {};
  const browserHandle = await launch(env.BROWSER as never, { keep_alive: 120_000 });
  const context = await browserHandle.newContext({ locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  const browser = await pageBrowserFromContext(context as unknown as PwContext, () => browserHandle.close());
  const deps: Deps = {
    repo, browser, http: fetchHttp(), store: r2Store(env.FILES), extractor: new RulesExtractor(),
    log: (m) => console.log(m), deadline: started + budgetMs,
  };
  const finish = async (runId: number, s: RunStats, ok: boolean) =>
    repo.finishRun(runId, { ok, seen: s.seen, isNew: s.isNew, changed: s.changed, webCount: s.webCount, errors: s.errors });

  try {
    // 1. denní seznamy, jednou za pražský den
    const lastDaily = await db.get<{ started_at: string }>(
      `SELECT started_at FROM run WHERE source_id = ? AND kind = 'daily' AND ok = 1 ORDER BY id DESC LIMIT 1`, [UZSVM]);
    if (!lastDaily || pragueDate(new Date(lastDaily.started_at)) !== pragueDate()) {
      const runId = await repo.startRun(UZSVM, 'daily');
      try {
        const s = await runDaily(deps);
        await finish(runId, s, true);
        summary.daily = s;
      } catch (e) {
        await finish(runId, { seen: 0, isNew: 0, changed: 0, details: 0, results: 0, webCount: null, errors: [String((e as Error).stack ?? e)] }, false);
        throw e;
      }
    }
    // 2. detaily, které čekají (první dny jich je hodně)
    if (Date.now() < deps.deadline!) {
      const runId = await repo.startRun(UZSVM, 'details');
      const s: RunStats = { seen: 0, isNew: 0, changed: 0, details: 0, results: 0, webCount: null, errors: [] };
      await runDetails(deps, s, 500, false);
      await finish(runId, s, true);
      summary.details = s;
    }
    // 3. posouzení běžících aut modelem (jen když je nastavený klíč)
    if (env.ANTHROPIC_API_KEY && Date.now() < deps.deadline!) {
      const limit = Number((env.HD_ASSESS_PER_RUN as string) ?? 15);
      summary.assess = await assessPending(db, new ClaudeAssessor(env.ANTHROPIC_API_KEY), limit, deps.deadline);
    }
    // 4. archiv
    if (Date.now() < deps.deadline!) {
      const runId = await repo.startRun(UZSVM, 'backfill');
      const s = await runBackfill(deps);
      await finish(runId, s, true);
      summary.backfill = { ...s, errors: s.errors.length };
    }
  } finally {
    await browser.close().catch(() => {});
  }
  // 5. zdraví sběru
  const alerts = await checkHealth(db, [UZSVM]);
  for (const a of alerts) await sendWebhookAlert(a, env.HD_ALERT_WEBHOOK);
  summary.alerts = alerts.map((a) => a.subject);
  summary.seconds = Math.round((Date.now() - started) / 1000);
  return summary;
}

export default {
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runCycle(env).then(
        (s) => console.log('cyklus hotový', JSON.stringify(s)),
        async (e) => {
          console.error('cyklus selhal', e);
          await sendWebhookAlert({ subject: 'Hlídač dražeb: běh na Cloudflare selhal', body: String((e as Error).message ?? e) }, env.HD_ALERT_WEBHOOK);
        },
      ),
    );
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const key = request.headers.get('x-run-key');
    // strojový přístup s klíčem: stav a ruční spuštění
    if (key !== null) {
      if (!env.RUN_KEY || key !== env.RUN_KEY) return new Response('Nenalezeno', { status: 404 });
      const db = d1Db(env.DB as never);
      if (url.pathname === '/health') {
        const runs = await db.all(`SELECT id, kind, started_at, finished_at, ok, items_seen, items_new, web_count FROM run ORDER BY id DESC LIMIT 10`);
        const counts = await db.all(`SELECT kind, status, COUNT(*) AS n FROM item GROUP BY kind, status`);
        const results = await db.all(`SELECT outcome, COUNT(*) AS n FROM result GROUP BY outcome`);
        return Response.json({ runs, counts, results, alerts: await checkHealth(db, [UZSVM]) });
      }
      if (url.pathname === '/run' && request.method === 'POST') {
        // ruční spuštění; běží, dokud je klient připojený
        const minutes = Math.min(14, Number(url.searchParams.get('minutes') ?? 12));
        return Response.json(await runCycle(env, minutes * 60_000));
      }
      return new Response('Nenalezeno', { status: 404 });
    }
    // webová stránka pro člověka
    return handleUi(request, {
      db: () => d1Db(env.DB as never), password: env.UI_PASSWORD, appHtml,
      assessor: () => (env.ANTHROPIC_API_KEY ? new ClaudeAssessor(env.ANTHROPIC_API_KEY) : null),
    });
  },
} satisfies ExportedHandler<Env>;
