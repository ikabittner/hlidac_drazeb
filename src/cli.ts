import { parseArgs } from 'node:util';
import { config } from './config.js';
import { openSqlite, type Db } from './db/db.js';
import { Repo } from './db/repo.js';
import { fetchHttp } from './sources/browser.js';
import { launchPlaywright } from './sources/browser-node.js';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { localStore } from './storage.js';
import { RulesExtractor } from './core/extract.js';
import { runDaily, runBackfill, SOURCE as UZSVM } from './sources/uzsvm/collect.js';
import { checkHealth, sendWebhookAlert, type Alert } from './monitor.js';
import { computeCap, CARAUKCE_FEES, NO_FEES, type RiskClass } from './core/valuation.js';
import { marketStats } from './core/market.js';
import { fold } from './util/text.js';

const HELP = `Hlídač dražeb

  collect            denní sběr ÚZSVM (FR1, FR8) + kontrola zdraví (FR10)
  backfill           jeden díl doplnění archivu ÚZSVM (FR9), pouštěj denně až do konce
  health             zkontroluje poslední běhy a pošle upozornění
  stats              přehled databáze
  assess [--limit N] [--id ID]   posoudí běžící auta modelem (odhad ceny, stav, doporučení)
  reextract          znovu vytěží údaje o autech z uložených popisů (po úpravě pravidel)
  prices <značka> [model] [--year R]   dosažené ceny z ukončených aukcí
  market <cena> <cena> ...             medián a dolní kvartil ručně zadaných inzerátů
  cap --q1 <Kč> --class A|B|C [--fees caraukce] [--cost název=Kč ...] [--margin Kč]
                                       strop příhozu
`;

async function withDb<T>(fn: (db: Db, repo: Repo) => Promise<T>): Promise<T> {
  const db = await openSqlite(config.dbPath);
  try {
    return await fn(db, new Repo(db));
  } finally {
    await db.close();
  }
}

async function sendAlert(a: Alert): Promise<void> {
  const path = config.dbPath.replace(/[^/]+$/, 'alerts.log');
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `[${new Date().toISOString()}] ${a.subject}\n${a.body}\n\n`);
  await sendWebhookAlert(a, process.env.HD_ALERT_WEBHOOK);
}

const log = (m: string) => console.log(`[${new Date().toLocaleTimeString('cs-CZ')}] ${m}`);

async function collect(kind: 'daily' | 'backfill') {
  await withDb(async (db, repo) => {
    const runId = await repo.startRun(UZSVM, kind);
    const browser = await launchPlaywright();
    const deps = { repo, browser, http: fetchHttp(), store: localStore(config.storageDir), extractor: new RulesExtractor(), log };
    try {
      if (kind === 'daily') {
        const s = await runDaily(deps);
        await repo.finishRun(runId, { ok: s.errors.length === 0 || s.seen > 0, seen: s.seen, isNew: s.isNew, changed: s.changed, webCount: s.webCount, errors: s.errors });
        log(`hotovo: ${s.seen} položek, ${s.isNew} nových, ${s.changed} změněných, ${s.details} detailů, ${s.results} výsledků, chyb ${s.errors.length}`);
        const active = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM item WHERE source_id = ? AND status IN ('vyhlasena','probiha') AND last_seen_at >= (SELECT started_at FROM run WHERE id = ?)`, [UZSVM, runId]);
        log(`kontrola úplnosti: web uvádí ${s.webCount ?? '?'} aktivních v kategorii, v databázi z dnešního běhu ${active?.n}`);
      } else {
        const s = await runBackfill(deps);
        await repo.finishRun(runId, { ok: true, seen: s.seen, isNew: s.isNew, changed: s.changed, webCount: null, errors: s.errors });
        log(`archiv: stránka ${s.nextPage - 1}/${s.totalPages ?? '?'}, ${s.seen} položek, ${s.details} detailů, ${s.results} výsledků${s.done ? ', HOTOVO' : ''}`);
      }
    } catch (e) {
      await repo.finishRun(runId, { ok: false, seen: 0, isNew: 0, changed: 0, webCount: null, errors: [String((e as Error).stack ?? e)] });
      throw e;
    } finally {
      await browser.close();
    }
    if (kind === 'daily') for (const a of await checkHealth(db, [UZSVM])) await sendAlert(a);
  });
}

async function stats() {
  await withDb(async (db) => {
    const q = (sql: string) => db.all(sql);
    console.log('Položky podle druhu a stavu:');
    console.table(await q(`SELECT kind, status, COUNT(*) AS n, SUM(is_bulk) AS hromadne FROM item GROUP BY kind, status ORDER BY kind, status`));
    console.log('Výsledky:');
    console.table(await q(`SELECT r.outcome, COUNT(*) AS n, CAST(AVG(r.final_price) AS INT) AS prumer FROM result r GROUP BY r.outcome`));
    console.log('Archiv:');
    console.table(await q(`SELECT * FROM backfill_state`));
    console.log('Poslední běhy:');
    console.table(await q(`SELECT id, kind, started_at, ok, items_seen, items_new, items_changed, web_count FROM run ORDER BY id DESC LIMIT 5`));
  });
}

async function prices(make: string, model: string | undefined, year: number | undefined) {
  await withDb(async (db) => {
    const all = await db.all<Record<string, string | number | null>>(
      `SELECT v.make, v.model, v.year, v.mileage_km AS km, v.fuel, i.min_bid AS nejnizsi, r.final_price AS cena, r.bids AS prihozy,
              substr(i.end_at, 1, 10) AS konec, i.url
       FROM vehicle v JOIN item i ON i.id = v.item_id JOIN result r ON r.item_id = i.id
       WHERE r.outcome = 'prodano' AND i.is_bulk = 0 ORDER BY v.year, r.final_price`);
    const rows = all.filter(
      (r) =>
        fold(String(r.make ?? '')).includes(fold(make)) &&
        (!model || fold(String(r.model ?? '')).includes(fold(model))) &&
        (!year || (r.year != null && Math.abs(Number(r.year) - year) <= 1)),
    );
    console.table(rows);
    const s = marketStats(rows.map((r) => Number(r.cena)), 1);
    console.log(`n=${s.n}, medián ${s.median ?? '-'} Kč, dolní kvartil ${s.q1 ?? '-'} Kč`);
  });
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      year: { type: 'string' },
      q1: { type: 'string' },
      class: { type: 'string' },
      fees: { type: 'string' },
      cost: { type: 'string', multiple: true },
      margin: { type: 'string' },
      limit: { type: 'string' },
      id: { type: 'string' },
    },
  });
  const [cmd, ...rest] = positionals;
  switch (cmd) {
    case 'collect':
      return collect('daily');
    case 'backfill':
      return collect('backfill');
    case 'health':
      return withDb(async (db) => {
        const alerts = await checkHealth(db, [UZSVM]);
        for (const a of alerts) await sendAlert(a);
        if (!alerts.length) console.log('Sběr v pořádku.');
      });
    case 'stats':
      return stats();
    case 'assess':
      return withDb(async (db) => {
        const { ClaudeAssessor } = await import('./core/assess-claude.js');
        const { assessItem, assessPending } = await import('./assess-run.js');
        const a = new ClaudeAssessor();
        if (values.id) {
          const out = await assessItem(db, a, Number(values.id));
          console.log(JSON.stringify(out, null, 2));
        } else {
          console.log(await assessPending(db, a, Number(values.limit ?? 5)));
        }
      });
    case 'reextract':
      return withDb(async (db, repo) => {
        const ex = new RulesExtractor();
        const rows = await db.all<{ id: number; title: string; description: string | null }>(
          `SELECT i.id, i.title, i.description FROM item i JOIN vehicle v ON v.item_id = i.id WHERE i.is_bulk = 0`);
        for (const r of rows) await repo.saveVehicle(r.id, await ex.extract({ title: r.title, text: r.description ?? '' }), ex.name);
        console.log(`Přepočítáno ${rows.length} aut.`);
      });
    case 'prices':
      if (!rest[0]) throw new Error('Zadej značku, např. prices skoda octavia --year 2015');
      return prices(rest[0], rest[1], values.year ? Number(values.year) : undefined);
    case 'market': {
      const s = marketStats(rest.map(Number));
      console.log(s);
      return;
    }
    case 'cap': {
      const costs: Record<string, number | null> = {};
      for (const c of values.cost ?? []) {
        const [k, v] = c.split('=');
        costs[k] = v === '' || v === 'x' ? null : Number(v);
      }
      const r = computeCap({
        marketQ1: Number(values.q1),
        riskClass: (values.class ?? 'B').toUpperCase() as RiskClass,
        fees: values.fees === 'caraukce' ? CARAUKCE_FEES : NO_FEES,
        costs,
        override: values.margin ? { margin: Number(values.margin) } : undefined,
      });
      console.log(JSON.stringify(r, null, 2));
      return;
    }
    default:
      console.log(HELP);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
