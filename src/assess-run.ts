import type { Db } from './db/types.js';
import type { Assessor, AssessOutput } from './core/assess.js';
import { repairEstimate } from './core/assess.js';
import { nowIso } from './util/text.js';

const FACT_FIELDS = ['make', 'model', 'year', 'first_registration', 'engine', 'fuel', 'transmission', 'power_kw', 'displacement_cm3', 'mileage_km', 'stk_until', 'drivable', 'keys', 'documents', 'vin'];
const SOURCE_NAMES: Record<string, string> = { uzsvm: 'ÚZSVM, elektronická aukce státního majetku', portaldrazeb: 'Portál dražeb, exekuční dražba' };

async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

const inputKey = (it: Record<string, unknown>) => sha256(`${it.title}\n${it.description ?? ''}\n${it.min_bid ?? ''}`);

/** Běžící auta (ne hromadná) s detailem, která ještě posouzená nejsou nebo se jim změnil popis či cena. */
export async function itemsToAssess(db: Db, limit: number): Promise<number[]> {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT i.id, i.title, i.description, i.min_bid,
            (SELECT a.input_hash FROM assessment a WHERE a.item_id = i.id ORDER BY a.id DESC LIMIT 1) AS last_hash
     FROM item i
     WHERE i.kind IN ('osobni','uzitkove') AND i.is_bulk = 0 AND i.status IN ('vyhlasena','probiha')
       AND i.detail_fetched_at IS NOT NULL
     ORDER BY i.end_at ASC`,
  );
  const out: number[] = [];
  for (const r of rows) {
    if (out.length >= limit) break;
    if (r.last_hash !== (await inputKey(r))) out.push(Number(r.id));
  }
  return out;
}

/** Posoudí jedno auto a uloží výsledek. */
export async function assessItem(db: Db, assessor: Assessor, itemId: number): Promise<AssessOutput> {
  const it = await db.get<Record<string, unknown>>('SELECT * FROM item WHERE id = ?', [itemId]);
  if (!it) throw new Error('položka neexistuje');
  const v = (await db.get<Record<string, unknown>>('SELECT * FROM vehicle WHERE item_id = ?', [itemId])) ?? {};
  const comparables = v.make && v.model
    ? await db.all<{ year: number | null; mileage_km: number | null; price: number; outcome: string; ended: string | null }>(
        `SELECT v.year, v.mileage_km, r.final_price AS price, r.outcome, i.end_at AS ended
         FROM vehicle v JOIN item i ON i.id = v.item_id JOIN result r ON r.item_id = i.id
         WHERE v.make = ? AND v.model = ? AND i.id != ? AND i.is_bulk = 0 AND r.final_price IS NOT NULL
           AND (? IS NULL OR v.year IS NULL OR ABS(v.year - ?) <= 2)
         ORDER BY i.end_at DESC LIMIT 25`,
        [String(v.make), String(v.model), itemId, (v.year as number) ?? null, (v.year as number) ?? null],
      )
    : [];
  const avoidRow = await db.get<{ value: string }>(`SELECT value FROM setting WHERE key = 'avoid'`);
  const out = await assessor.assess({
    title: String(it.title),
    description: String(it.description ?? ''),
    facts: Object.fromEntries(FACT_FIELDS.map((k) => [k, v[k] as string | number | null])),
    minBid: (it.min_bid as number) ?? null,
    estimate: (it.estimate as number) ?? null,
    endsAt: (it.end_at as string) ?? null,
    sourceName: SOURCE_NAMES[String(it.source_id)] ?? String(it.source_id),
    comparables,
    avoid: avoidRow ? (JSON.parse(avoidRow.value) as string[]) : [],
    today: nowIso().slice(0, 10),
  });
  const a = out.assessment;
  await db.run(
    `INSERT INTO assessment (item_id, created_at, model, input_hash, verdict, risk_class, market_low, market_mid, market_high, repair_estimate, result, usage)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [itemId, nowIso(), out.model, await inputKey(it), a.risk.verdict, a.risk.class, a.market.low_czk, a.market.mid_czk, a.market.high_czk,
      repairEstimate(a), JSON.stringify({ ...a, dropped_issues: out.droppedIssues }), JSON.stringify(out.usage)],
  );
  return out;
}

/** Posoudí čekající auta, dokud nedojde limit nebo čas. */
export async function assessPending(db: Db, assessor: Assessor, limit: number, deadline?: number): Promise<{ done: number; errors: string[] }> {
  const ids = await itemsToAssess(db, limit);
  const errors: string[] = [];
  let done = 0;
  for (const id of ids) {
    if (deadline && Date.now() > deadline) break;
    try {
      await assessItem(db, assessor, id);
      done++;
    } catch (e) {
      errors.push(`posouzení ${id}: ${(e as Error).message}`);
    }
  }
  return { done, errors };
}
