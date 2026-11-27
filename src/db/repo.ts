import type { Db, Param } from './types.js';
import type { VehicleFacts } from '../core/extract.js';
import { nowIso } from '../util/text.js';

export interface ItemInput {
  sourceId: string;
  sourceItemId: string;
  url: string;
  caseNumber?: string | null;
  title: string;
  description?: string | null;
  /** Povinné při prvním vložení. */
  status?: string;
  statusText?: string | null;
  venue?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  minBid?: number | null;
  estimate?: number | null;
  deposit?: number | null;
  minIncrement?: number | null;
  district?: string | null;
  organization?: string | null;
  isBulk?: boolean;
  kind?: string | null;
  kindReason?: string | null;
  groupKey?: string | null;
}

export interface ItemRow {
  id: number;
  source_id: string;
  source_item_id: string;
  url: string;
  title: string;
  description: string | null;
  status: string;
  kind: string | null;
  is_bulk: number;
  end_at: string | null;
  start_at: string | null;
  min_bid: number | null;
  detail_fetched_at: string | null;
  group_key: string | null;
  [k: string]: unknown;
}

/** Pole, jejichž změny se zapisují do historie místo tichého přepsání. */
const TRACKED: [keyof ItemInput, string][] = [
  ['status', 'status'],
  ['startAt', 'start_at'],
  ['endAt', 'end_at'],
  ['minBid', 'min_bid'],
  ['estimate', 'estimate'],
  ['deposit', 'deposit'],
  ['title', 'title'],
];

const COLS: [keyof ItemInput, string][] = [
  ['url', 'url'], ['caseNumber', 'case_number'], ['title', 'title'], ['description', 'description'],
  ['status', 'status'], ['statusText', 'status_text'], ['venue', 'venue'], ['startAt', 'start_at'],
  ['endAt', 'end_at'], ['minBid', 'min_bid'], ['estimate', 'estimate'], ['deposit', 'deposit'],
  ['minIncrement', 'min_increment'], ['district', 'district'], ['organization', 'organization'],
  ['isBulk', 'is_bulk'], ['kind', 'kind'], ['kindReason', 'kind_reason'], ['groupKey', 'group_key'],
];

function toParam(v: unknown): Param {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string') return v;
  return JSON.stringify(v);
}

export class Repo {
  constructor(readonly db: Db) {}

  async getItem(sourceId: string, sourceItemId: string): Promise<ItemRow | undefined> {
    return this.db.get<ItemRow>('SELECT * FROM item WHERE source_id = ? AND source_item_id = ?', [sourceId, sourceItemId]);
  }

  /**
   * Vloží nebo aktualizuje položku. Hodnoty `undefined` se nepřepisují
   * (seznam nezná všechno, co zná detail). Změny sledovaných polí se zapíšou do item_change.
   */
  async upsertItem(input: ItemInput): Promise<{ id: number; isNew: boolean; changed: string[] }> {
    const now = nowIso();
    const existing = await this.getItem(input.sourceId, input.sourceItemId);
    if (!existing) {
      const present = COLS.filter(([k]) => input[k] !== undefined);
      const names = ['source_id', 'source_item_id', 'first_seen_at', 'last_seen_at', ...present.map(([, c]) => c)];
      const vals: Param[] = [input.sourceId, input.sourceItemId, now, now, ...present.map(([k]) => toParam(input[k]))];
      const r = await this.db.run(`INSERT INTO item (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`, vals);
      return { id: r.lastId, isNew: true, changed: [] };
    }
    const changed: string[] = [];
    for (const [k, col] of TRACKED) {
      const nv = toParam(input[k]);
      if (input[k] === undefined || nv === null) continue;
      const ov = existing[col] as Param;
      if (ov !== null && ov !== undefined && String(ov) !== String(nv)) {
        changed.push(col);
        await this.db.run('INSERT INTO item_change (item_id, observed_at, field, old_value, new_value) VALUES (?,?,?,?,?)', [existing.id, now, col, String(ov), String(nv)]);
      }
    }
    const present = COLS.filter(([k]) => input[k] !== undefined && input[k] !== null);
    const sets = [...present.map(([, c]) => `${c} = ?`), 'last_seen_at = ?'];
    await this.db.run(`UPDATE item SET ${sets.join(', ')} WHERE id = ?`, [...present.map(([k]) => toParam(input[k])), now, existing.id]);
    return { id: existing.id, isNew: false, changed };
  }

  async markDetailFetched(itemId: number): Promise<void> {
    await this.db.run('UPDATE item SET detail_fetched_at = ? WHERE id = ?', [nowIso(), itemId]);
  }

  async saveVehicle(itemId: number, facts: VehicleFacts, extractor: string): Promise<void> {
    const v = (k: keyof VehicleFacts) => (facts[k] ? facts[k]!.value : null);
    const evidence = JSON.stringify(facts);
    await this.db.run(
      `INSERT INTO vehicle (item_id, vin, make, model, year, first_registration, engine, fuel, transmission, power_kw,
         displacement_cm3, mileage_km, stk_until, keys, documents, drivable, defects, evidence, extractor, extracted_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(item_id) DO UPDATE SET vin=excluded.vin, make=excluded.make, model=excluded.model, year=excluded.year,
         first_registration=excluded.first_registration, engine=excluded.engine, fuel=excluded.fuel,
         transmission=excluded.transmission, power_kw=excluded.power_kw, displacement_cm3=excluded.displacement_cm3,
         mileage_km=excluded.mileage_km, stk_until=excluded.stk_until, keys=excluded.keys, documents=excluded.documents,
         drivable=excluded.drivable, defects=excluded.defects, evidence=excluded.evidence, extractor=excluded.extractor,
         extracted_at=excluded.extracted_at`,
      [itemId, v('vin'), v('make'), v('model'), v('year'), v('first_registration'), v('engine'), v('fuel'), v('transmission'),
        v('power_kw'), v('displacement_cm3'), v('mileage_km'), v('stk_until'), v('keys') == null ? null : String(v('keys')),
        v('documents'), v('drivable'), v('defects'), evidence, extractor, nowIso()].map(toParam),
    );
  }

  async setGroupKey(itemId: number, key: string): Promise<void> {
    await this.db.run('UPDATE item SET group_key = ? WHERE id = ?', [key, itemId]);
  }

  async saveDocument(itemId: number, doc: { type: string; name: string; url: string }): Promise<{ id: number; storageKey: string | null }> {
    await this.db.run('INSERT OR IGNORE INTO document (item_id, type, name, url) VALUES (?,?,?,?)', [itemId, doc.type, doc.name, doc.url]);
    const row = await this.db.get<{ id: number; storage_key: string | null }>('SELECT id, storage_key FROM document WHERE item_id = ? AND url = ?', [itemId, doc.url]);
    return { id: row!.id, storageKey: row!.storage_key };
  }

  async setDocumentStored(docId: number, storageKey: string): Promise<void> {
    await this.db.run('UPDATE document SET storage_key = ?, fetched_at = ? WHERE id = ?', [storageKey, nowIso(), docId]);
  }

  async saveResult(itemId: number, r: { outcome: string; finalPrice: number | null; participants: number | null; bids: number | null; note?: string | null; origin: 'web' | 'rucne' }): Promise<void> {
    await this.db.run(
      `INSERT INTO result (item_id, outcome, final_price, participants, bids, note, origin, recorded_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(item_id) DO UPDATE SET outcome=excluded.outcome, final_price=excluded.final_price, participants=excluded.participants,
         bids=excluded.bids, note=excluded.note, origin=excluded.origin, recorded_at=excluded.recorded_at
       WHERE result.origin = 'web' OR excluded.origin = 'rucne'`,
      [itemId, r.outcome, r.finalPrice, r.participants, r.bids, r.note ?? null, r.origin, nowIso()],
    );
  }

  async hasResult(itemId: number): Promise<boolean> {
    return Boolean(await this.db.get('SELECT 1 AS x FROM result WHERE item_id = ?', [itemId]));
  }

  async saveBids(itemId: number, bids: { bidId: string; participant: string | null; amount: number; at: string | null }[]): Promise<void> {
    for (const b of bids) {
      await this.db.run('INSERT OR IGNORE INTO bid (item_id, bid_id, participant, amount, at) VALUES (?,?,?,?,?)', [itemId, b.bidId, b.participant, b.amount, b.at]);
    }
  }

  async startRun(sourceId: string, kind: string): Promise<number> {
    const r = await this.db.run('INSERT INTO run (source_id, kind, started_at) VALUES (?,?,?)', [sourceId, kind, nowIso()]);
    return r.lastId;
  }

  async finishRun(runId: number, s: { ok: boolean; seen: number; isNew: number; changed: number; webCount: number | null; errors: string[] }): Promise<void> {
    await this.db.run(
      'UPDATE run SET finished_at = ?, ok = ?, items_seen = ?, items_new = ?, items_changed = ?, web_count = ?, errors = ? WHERE id = ?',
      [nowIso(), s.ok ? 1 : 0, s.seen, s.isNew, s.changed, s.webCount, JSON.stringify(s.errors.slice(0, 50)), runId],
    );
  }

  async getBackfill(sourceId: string, listType: string) {
    return this.db.get<{ next_page: number; total_pages: number | null; done: number }>('SELECT * FROM backfill_state WHERE source_id = ? AND list_type = ?', [sourceId, listType]);
  }

  async setBackfill(sourceId: string, listType: string, nextPage: number, totalPages: number | null, done: boolean): Promise<void> {
    await this.db.run(
      `INSERT INTO backfill_state (source_id, list_type, next_page, total_pages, done, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(source_id, list_type) DO UPDATE SET next_page=excluded.next_page, total_pages=excluded.total_pages, done=excluded.done, updated_at=excluded.updated_at`,
      [sourceId, listType, nextPage, totalPages, done ? 1 : 0, nowIso()],
    );
  }

  /** Auta, která čekají na stažení detailu (archiv i nové). */
  async itemsNeedingDetail(sourceId: string, limit: number, closedFirst = false): Promise<ItemRow[]> {
    return this.db.all<ItemRow>(
      `SELECT * FROM item WHERE source_id = ? AND kind IN ('osobni','uzitkove')
         AND (detail_fetched_at IS NULL OR (status IN ('ukoncena','zrusena') AND id NOT IN (SELECT item_id FROM result)))
       ORDER BY ${closedFirst ? "status IN ('ukoncena','zrusena') DESC," : "status IN ('vyhlasena','probiha') DESC,"} end_at DESC LIMIT ?`,
      [sourceId, limit],
    );
  }
}
