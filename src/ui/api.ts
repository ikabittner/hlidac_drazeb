import type { Db } from '../db/types.js';
import { checkHealth } from '../monitor.js';
import { computeCap, CARAUKCE_FEES, NO_FEES, DEFAULT_PARAMS, suggestRiskClass, type RiskClass } from '../core/valuation.js';
import { marketStats, searchParams } from '../core/market.js';
import { fold, nowIso } from '../util/text.js';
import { repairEstimate, type Assessment, type Assessor } from '../core/assess.js';
import { assessItem } from '../assess-run.js';

const USER_STATES = ['sledovat', 'prohlidka', 'drazit', 'vynechat', 'koupeno'];
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: { 'cache-control': 'no-store' } });

/** JSON rozhraní pro stránku. Volá se jen po přihlášení. */
export async function handleApi(req: Request, db: Db, assessor?: () => Assessor | null): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, '');
  let m: RegExpMatchArray | null;

  if (path === '/overview' && req.method === 'GET') return json(await overview(db));
  if (path === '/items' && req.method === 'GET') return json(await listItems(db, url.searchParams));
  if ((m = path.match(/^\/items\/(\d+)$/)) && req.method === 'GET') {
    const d = await itemDetail(db, Number(m[1]), assessor);
    return d ? json(d) : json({ error: 'nenalezeno' }, 404);
  }
  if ((m = path.match(/^\/items\/(\d+)\/state$/)) && req.method === 'POST') {
    const b = (await req.json()) as { user_state?: string | null; user_notes?: string | null };
    if (b.user_state != null && b.user_state !== '' && !USER_STATES.includes(b.user_state)) return json({ error: 'neznámý stav' }, 400);
    await db.run('UPDATE item SET user_state = ?, user_notes = ? WHERE id = ?', [b.user_state || null, b.user_notes ?? null, Number(m[1])]);
    return json({ ok: true });
  }
  if ((m = path.match(/^\/items\/(\d+)\/assess$/)) && req.method === 'POST') {
    const a = assessor?.();
    if (!a) return json({ error: 'Posouzení není nastavené: chybí klíč ANTHROPIC_API_KEY.' }, 503);
    await assessItem(db, a, Number(m[1]));
    return json({ ok: true });
  }
  if ((m = path.match(/^\/items\/(\d+)\/valuation$/)) && req.method === 'POST') {
    return json(await saveValuation(db, Number(m[1]), (await req.json()) as ValuationBody));
  }
  return json({ error: 'nenalezeno' }, 404);
}

async function overview(db: Db) {
  const [runs, counts, results, backfill, upcoming, totals] = await Promise.all([
    db.all(`SELECT id, source_id, kind, started_at, finished_at, ok, items_seen, items_new, items_changed, web_count, errors FROM run ORDER BY id DESC LIMIT 25`),
    db.all(`SELECT kind, status, COUNT(*) AS n, SUM(detail_fetched_at IS NOT NULL) AS with_detail FROM item GROUP BY kind, status`),
    db.all(`SELECT outcome, COUNT(*) AS n, CAST(AVG(final_price) AS INT) AS avg_price FROM result GROUP BY outcome`),
    db.all(`SELECT * FROM backfill_state`),
    db.all(`SELECT i.id, i.title, i.end_at, i.start_at, i.min_bid, i.status, i.user_state, v.year, v.mileage_km, a.verdict, a.market_mid
            FROM item i LEFT JOIN vehicle v ON v.item_id = i.id
            LEFT JOIN assessment a ON a.id = (SELECT MAX(id) FROM assessment WHERE item_id = i.id)
            WHERE i.kind IN ('osobni','uzitkove') AND i.status IN ('vyhlasena','probiha') ORDER BY i.end_at LIMIT 8`),
    db.get<{ cars: number; active: number; waiting: number; watched: number }>(
      `SELECT SUM(kind IN ('osobni','uzitkove')) AS cars,
              SUM(kind IN ('osobni','uzitkove') AND status IN ('vyhlasena','probiha')) AS active,
              SUM(kind IN ('osobni','uzitkove') AND detail_fetched_at IS NULL) AS waiting,
              SUM(user_state IS NOT NULL AND user_state != 'vynechat') AS watched
       FROM item`),
  ]);
  const alerts = await checkHealth(db, ['uzsvm']);
  return { runs, counts, results, backfill, upcoming, totals, alerts, now: nowIso() };
}

async function listItems(db: Db, q: URLSearchParams) {
  const scope = q.get('scope') ?? 'active';
  const kind = q.get('kind') ?? 'cars';
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (kind === 'cars') where.push(`i.kind IN ('osobni','uzitkove')`);
  else if (kind !== 'all') { where.push('i.kind = ?'); params.push(kind); }
  if (scope === 'active') where.push(`i.status IN ('vyhlasena','probiha')`);
  else if (scope === 'ended') where.push(`i.status IN ('ukoncena','zrusena')`);
  else if (scope === 'watched') where.push(`i.user_state IS NOT NULL AND i.user_state != 'vynechat'`);
  const order = scope === 'active' ? 'i.end_at ASC' : 'i.end_at DESC';
  const rows = await db.all<Record<string, unknown>>(
    `SELECT i.id, i.title, i.status, i.kind, i.is_bulk, i.start_at, i.end_at, i.min_bid, i.district, i.user_state, i.url,
            v.make, v.model, v.year, v.mileage_km, v.fuel, v.power_kw, v.drivable, v.stk_until,
            r.outcome, r.final_price, r.bids, a.verdict, a.market_mid, a.risk_class
     FROM item i LEFT JOIN vehicle v ON v.item_id = i.id LEFT JOIN result r ON r.item_id = i.id
     LEFT JOIN assessment a ON a.id = (SELECT MAX(id) FROM assessment WHERE item_id = i.id)
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT 2000`,
    params,
  );
  const term = fold(q.get('q') ?? '').trim();
  const filtered = term ? rows.filter((r) => fold(`${r.title} ${r.make ?? ''} ${r.model ?? ''} ${r.district ?? ''}`).includes(term)) : rows;
  const limit = Math.min(500, Number(q.get('limit') ?? 200));
  return { total: filtered.length, items: filtered.slice(0, limit) };
}

async function itemDetail(db: Db, id: number, assessor?: () => Assessor | null) {
  const item = await db.get<Record<string, unknown>>('SELECT * FROM item WHERE id = ?', [id]);
  if (!item) return null;
  const [vehicle, result, bids, changes, documents, comparisons, valuations, assessmentRow] = await Promise.all([
    db.get<Record<string, unknown>>('SELECT * FROM vehicle WHERE item_id = ?', [id]),
    db.get('SELECT * FROM result WHERE item_id = ?', [id]),
    db.all('SELECT participant, amount, at FROM bid WHERE item_id = ? ORDER BY amount DESC LIMIT 200', [id]),
    db.all('SELECT observed_at, field, old_value, new_value FROM item_change WHERE item_id = ? ORDER BY id DESC', [id]),
    db.all('SELECT type, name, url, storage_key IS NOT NULL AS stored, deleted_at FROM document WHERE item_id = ? ORDER BY type, id', [id]),
    db.all('SELECT * FROM comparison WHERE item_id = ? ORDER BY id DESC LIMIT 5', [id]),
    db.all('SELECT * FROM valuation WHERE item_id = ? ORDER BY id DESC LIMIT 5', [id]),
    db.get<Record<string, unknown>>('SELECT id, created_at, model, result FROM assessment WHERE item_id = ? ORDER BY id DESC LIMIT 1', [id]),
  ]);
  // orientační strop z odhadu modelu: dolní odhad tržní ceny místo kvartilu inzerátů, opravy jako náklad
  let assessment: (Assessment & { created_at: string; model: string; dropped_issues?: number }) | null = null;
  let autoCap: unknown = null;
  if (assessmentRow) {
    assessment = { ...(JSON.parse(String(assessmentRow.result)) as Assessment), created_at: String(assessmentRow.created_at), model: String(assessmentRow.model) };
    autoCap = computeCap({
      marketQ1: assessment.market.low_czk,
      riskClass: assessment.risk.class,
      costs: { opravy_podle_popisu: repairEstimate(assessment) },
    });
  }
  if (vehicle) vehicle.evidence = JSON.parse(String(vehicle.evidence ?? '{}'));
  // ceny podobných aut z archivu (stejná značka a model, rok ±2)
  let similar: unknown[] = [];
  if (vehicle?.make && vehicle?.model) {
    similar = await db.all(
      `SELECT i.id, i.title, i.end_at, i.min_bid, v.year, v.mileage_km, v.fuel, r.final_price, r.bids, r.outcome
       FROM vehicle v JOIN item i ON i.id = v.item_id JOIN result r ON r.item_id = i.id
       WHERE v.make = ? AND v.model = ? AND i.id != ? AND i.is_bulk = 0 AND r.outcome IN ('prodano','zmareno')
         AND (? IS NULL OR v.year IS NULL OR ABS(v.year - ?) <= 2)
       ORDER BY i.end_at DESC LIMIT 30`,
      [String(vehicle.make), String(vehicle.model), id, (vehicle.year as number) ?? null, (vehicle.year as number) ?? null],
    );
  }
  const risk = suggestRiskClass({
    drivable: vehicle?.drivable as string, defects: vehicle?.defects as string, stk_until: vehicle?.stk_until as string,
    mileage_km: vehicle?.mileage_km as number, engine: vehicle?.engine as string, forParts: String(item.kind_reason ?? '').includes('náhradní díly'),
  });
  const search = vehicle ? searchParams(vehicle as never) : null;
  return { item, vehicle, result, bids, changes, documents, comparisons, valuations, similar, risk, search, params: DEFAULT_PARAMS, assessment, autoCap, canAssess: Boolean(assessor?.()) };
}

interface ValuationBody {
  prices: number[];
  riskClass: RiskClass;
  fees?: 'caraukce' | 'none';
  costs?: Record<string, number | null>;
  margin?: number;
  searchUrl?: string;
}

async function saveValuation(db: Db, id: number, b: ValuationBody) {
  const stats = marketStats((b.prices ?? []).map(Number));
  if (stats.q1 == null) return { error: 'Zadej aspoň jednu cenu.' };
  const cap = computeCap({
    marketQ1: stats.q1, riskClass: b.riskClass, fees: b.fees === 'caraukce' ? CARAUKCE_FEES : NO_FEES,
    costs: b.costs, override: b.margin != null ? { margin: b.margin } : undefined,
  });
  const now = nowIso();
  await db.run('INSERT INTO comparison (item_id, created_at, n_listings, median, q1, prices, search_url) VALUES (?,?,?,?,?,?,?)',
    [id, now, stats.n, stats.median, stats.q1, JSON.stringify(b.prices), b.searchUrl ?? null]);
  await db.run('INSERT INTO valuation (item_id, created_at, risk_class, costs, reserve, margin, cap, params_version, breakdown) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, now, cap.riskClass, JSON.stringify(cap.breakdown.costs), cap.breakdown.reserve, cap.breakdown.margin, cap.cap, cap.breakdown.paramsVersion, JSON.stringify({ ...cap, stats })]);
  return { stats, cap };
}
