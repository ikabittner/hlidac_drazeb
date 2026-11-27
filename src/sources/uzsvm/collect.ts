import type { Repo } from '../../db/repo.js';
import type { FileStore } from '../../files.js';
import type { Extractor } from '../../core/extract.js';
import { classify } from '../../core/classify.js';
import { config } from '../../config.js';
import { parseCzk, pragueToUtc, utcNaiveToIso, redactContacts, randomPause } from '../../util/text.js';
import { politePause, type HttpClient, type PageBrowser } from '../browser.js';
import { loadUzsvmListPage, type UzsvmListItem, type UzsvmListType, UZSVM_CATEGORY_VEHICLES } from './list.js';
import { parseUzsvmDetail, uzsvmDetailUrl, type UzsvmDetail } from './detail.js';

export const SOURCE = 'uzsvm';
const CAR_KINDS = new Set(['osobni', 'uzitkove']);

export interface Deps {
  repo: Repo;
  browser: PageBrowser;
  http: HttpClient;
  store: FileStore;
  extractor: Extractor;
  log?: (msg: string) => void;
  /** Čas (ms od epochy), po kterém se nezačíná další stránka ani detail. Kvůli limitu Cloudflare. */
  deadline?: number;
}

export const timeUp = (deps: Deps) => deps.deadline != null && Date.now() > deps.deadline;

export interface RunStats {
  seen: number;
  isNew: number;
  changed: number;
  details: number;
  results: number;
  webCount: number | null;
  errors: string[];
}

export function mapStatus(statusName: string, auctionStatus: number): string {
  const s = statusName.toLowerCase();
  if (s.includes('zrušen')) return 'zrusena';
  if (s.includes('ukončen') || s.includes('zmařen')) return 'ukoncena';
  if (s.includes('probíh')) return 'probiha';
  if (s.includes('vyhlášen')) return 'vyhlasena';
  return ['vyhlasena', 'probiha', 'ukoncena'][auctionStatus] ?? 'neznamy';
}

function statusFromHeading(h: string | null): string | undefined {
  const s = (h ?? '').toLowerCase();
  if (s.includes('zrušen')) return 'zrusena';
  if (s.includes('ukončen') || s.includes('zmařen')) return 'ukoncena';
  if (s.includes('probíh')) return 'probiha';
  if (s.includes('vyhlášen')) return 'vyhlasena';
  return undefined;
}

/** Zpracuje řádek seznamu. Vrátí id položky a jestli je potřeba stáhnout detail. */
export async function processListItem(repo: Repo, a: UzsvmListItem): Promise<{ id: number; isNew: boolean; changed: string[]; needsDetail: boolean }> {
  const description = a.Description ? redactContacts(a.Description) : null;
  const c = classify(a.Name, description ?? '');
  const status = mapStatus(a.StatusName, a.AuctionStatus);
  const closed = status === 'ukoncena' || status === 'zrusena';
  const r = await repo.upsertItem({
    sourceId: SOURCE,
    sourceItemId: String(a.Id),
    url: uzsvmDetailUrl(a.Id),
    title: a.Name,
    description,
    status,
    statusText: a.StatusName,
    venue: 'eas_uzsvm',
    startAt: utcNaiveToIso(a.StartDate),
    endAt: utcNaiveToIso(a.EndDate),
    // u vyhlášené aukce je Price nejnižší podání, u ukončené konečná cena
    minBid: closed ? undefined : parseCzk(a.Price),
    minIncrement: parseCzk(a.MinimalIncrement),
    district: a.DistrictName,
    organization: a.Organization?.u04Name ?? null,
    isBulk: c.isBulk,
    kind: c.kind,
    kindReason: c.reason + (c.forParts ? ' · na náhradní díly' : ''),
  });
  const row = await repo.getItem(SOURCE, String(a.Id));
  const isCar = CAR_KINDS.has(c.kind);
  const needsDetail = isCar && (r.isNew || r.changed.length > 0 || !row?.detail_fetched_at || (closed && !(await repo.hasResult(r.id))));
  return { ...r, needsDetail };
}

function docType(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('vyhlášk') || n.includes('vyhlask')) return 'vyhlaska';
  if (n.includes('posud')) return 'posudek';
  if (n.includes('smlouv')) return 'smlouva';
  return 'jine';
}

export function resultFromDetail(d: UzsvmDetail): { outcome: string; finalPrice: number | null; participants: number | null; bids: number | null; note: string | null } | null {
  const ended = /ukončen|zrušen|zmařen/i.test(d.stateHeading ?? '') || d.cancelled;
  if (!ended) return null;
  const bids = d.bidCount ?? d.bids.length;
  // vítěz nezaplatil: cenu bereme z nejvyššího příhozu, je to signál poptávky, ne prodej
  if (/zmařen/i.test(d.stateHeading ?? '') || d.fields['Důvod zmaření']) {
    const top = d.bids.length ? Math.max(...d.bids.map((b) => b.amount)) : null;
    return { outcome: 'zmareno', finalPrice: top, participants: d.participants, bids, note: d.fields['Důvod zmaření'] ?? null };
  }
  if (d.cancelled) return { outcome: 'zruseno', finalPrice: null, participants: d.participants, bids, note: d.cancelReason };
  if (d.finalPrice != null && bids > 0) return { outcome: 'prodano', finalPrice: d.finalPrice, participants: d.participants, bids, note: null };
  return { outcome: 'neprodano', finalPrice: null, participants: d.participants, bids, note: 'bez příhozu' };
}

/** Stáhne a uloží detail aukce, údaje o autě, výsledek a u aktivních aukcí i soubory. */
export async function processDetail(deps: Deps, itemId: number, sourceItemId: string, opts: { downloadFiles: boolean }): Promise<{ result: boolean }> {
  const { repo, http, store, extractor } = deps;
  const html = await http.getText(uzsvmDetailUrl(sourceItemId));
  const d = parseUzsvmDetail(html);
  if (!d.title) throw new Error(`ÚZSVM detail ${sourceItemId}: stránka nemá očekávanou strukturu`);

  const c = classify(d.title, d.description);
  await repo.upsertItem({
    sourceId: SOURCE,
    sourceItemId,
    url: uzsvmDetailUrl(sourceItemId),
    caseNumber: d.idCode,
    title: d.title,
    description: d.description || undefined,
    startAt: pragueToUtc(d.startAt),
    endAt: pragueToUtc(d.endAt),
    minBid: d.minBid,
    deposit: d.deposit,
    minIncrement: d.minIncrement,
    organization: d.organization,
    isBulk: c.isBulk,
    status: d.cancelled ? 'zrusena' : statusFromHeading(d.stateHeading),
  });

  // hromadné položky se nerozdělují a údaje o jednom autě z nich netěžíme
  let vin: string | null = null;
  if (!c.isBulk) {
    const facts = await extractor.extract({ title: d.title, text: d.description });
    await repo.saveVehicle(itemId, facts, extractor.name);
    vin = facts.vin ? String(facts.vin.value) : null;
  }
  // spojení opakovaných aukcí: VIN, jinak číslo nabídky (první část ID)
  const offerId = d.idCode?.split('-')[0];
  const groupKey = vin ? `vin:${vin}` : offerId ? `uzsvm:${offerId}` : null;
  if (groupKey) await repo.setGroupKey(itemId, groupKey);

  for (const p of d.photos) await repo.saveDocument(itemId, { type: 'photo', name: p.name, url: p.url });
  for (const doc of d.documents) await repo.saveDocument(itemId, { type: docType(doc.name), name: doc.name, url: doc.url });

  const res = resultFromDetail(d);
  if (res) {
    await repo.saveResult(itemId, { ...res, origin: 'web' });
    await repo.saveBids(itemId, pragueBids(d));
  } else if (opts.downloadFiles) {
    await downloadFiles(deps, itemId, sourceItemId, d);
  }
  await repo.markDetailFetched(itemId);
  return { result: Boolean(res) };
}

function pragueBids(d: UzsvmDetail) {
  return d.bids.map((b) => ({ ...b, at: pragueToUtc(b.at) }));
}

async function downloadFiles(deps: Deps, itemId: number, sourceItemId: string, d: UzsvmDetail): Promise<void> {
  const files = [
    ...(config.savePhotos ? d.photos.slice(0, config.maxPhotos).map((p) => ({ ...p, type: 'photo' })) : []),
    ...d.documents.filter((x) => /\.pdf$/i.test(x.name)).map((x) => ({ ...x, type: docType(x.name) })),
  ];
  for (const f of files) {
    const doc = await deps.repo.saveDocument(itemId, { type: f.type, name: f.name, url: f.url });
    if (doc.storageKey) continue;
    try {
      // soubory načítá i běžný prohlížeč hned se stránkou, stačí krátká pauza
      await randomPause(300, 900);
      const { bytes, contentType } = await deps.http.getBytes(f.url);
      const ext = (f.name.match(/\.[a-z0-9]{2,4}$/i)?.[0] ?? '').toLowerCase();
      const key = `${SOURCE}/${sourceItemId}/${doc.id}${ext}`;
      await deps.store.put(key, bytes, contentType);
      await deps.repo.setDocumentStored(doc.id, key);
    } catch (e) {
      deps.log?.(`soubor ${f.url}: ${(e as Error).message}`);
    }
  }
}

/** PDF se po skončení aukce maže, zůstává jen odkaz (pravidlo z PRD). */
export async function cleanupEndedDocuments(repo: Repo, store: FileStore): Promise<number> {
  const rows = await repo.db.all<{ id: number; storage_key: string }>(
    `SELECT d.id, d.storage_key FROM document d JOIN item i ON i.id = d.item_id
     WHERE d.type != 'photo' AND d.storage_key IS NOT NULL AND d.deleted_at IS NULL AND i.status IN ('ukoncena','zrusena')`);
  for (const r of rows) {
    await store.delete(r.storage_key);
    await repo.db.run('UPDATE document SET storage_key = NULL, deleted_at = ? WHERE id = ?', [new Date().toISOString(), r.id]);
  }
  return rows.length;
}

async function walkList(deps: Deps, listType: UzsvmListType, stats: RunStats, maxPages: number, stopWhenKnown: boolean, captureCount = false): Promise<number[]> {
  const ids: number[] = [];
  for (let page = 1; page <= maxPages; page++) {
    if (page > 1 && timeUp(deps)) break;
    if (page > 1) await politePause();
    const res = await loadUzsvmListPage(deps.browser, listType, page);
    if (captureCount && page === 1) stats.webCount = res.categoryCount;
    let fresh = 0;
    for (const a of res.auctions) {
      stats.seen++;
      const r = await processListItem(deps.repo, a);
      if (r.isNew) stats.isNew++;
      if (r.changed.length) stats.changed++;
      if (r.needsDetail) ids.push(r.id);
      if (r.isNew || r.changed.length || r.needsDetail) fresh++;
    }
    deps.log?.(`ÚZSVM ${listType} str. ${page}/${res.pageCount}: ${res.auctions.length} položek, ${fresh} nových nebo změněných`);
    if (page >= res.pageCount) break;
    if (stopWhenKnown && fresh === 0) break;
  }
  return ids;
}

/** Denní sběr (FR1 + FR8): aktivní aukce celé, ukončené a zrušené od nejnovějších po známé. */
export async function runDaily(deps: Deps): Promise<RunStats> {
  const stats: RunStats = { seen: 0, isNew: 0, changed: 0, details: 0, results: 0, webCount: null, errors: [] };
  await walkList(deps, 'all', stats, 20, false, true);
  await politePause();
  await walkList(deps, 'closed', stats, 5, true);
  await politePause();
  await walkList(deps, 'canceled', stats, 2, true);

  await runDetails(deps, stats, config.dailyDetailLimit, false);
  await cleanupEndedDocuments(deps.repo, deps.store);
  return stats;
}

/** Doplní detaily aut, které na ně čekají. Aktivní aukce stahují i soubory. */
export async function runDetails(deps: Deps, stats: RunStats, limit: number, closedFirst: boolean): Promise<void> {
  const todo = await deps.repo.itemsNeedingDetail(SOURCE, limit, closedFirst);
  for (const it of todo) {
    if (timeUp(deps)) break;
    try {
      await politePause();
      const active = it.status === 'vyhlasena' || it.status === 'probiha';
      const r = await processDetail(deps, it.id, it.source_item_id, { downloadFiles: active });
      stats.details++;
      if (r.result) stats.results++;
    } catch (e) {
      stats.errors.push(`detail ${it.source_item_id}: ${(e as Error).message}`);
    }
  }
}

/**
 * Jednorázové doplnění archivu (FR9). Pomalu a rozloženo do více dní:
 * každý běh projde pár stránek seznamu a omezený počet detailů aut.
 */
export async function runBackfill(deps: Deps, pages = config.backfillPagesPerRun, details = config.backfillDetailsPerRun): Promise<RunStats & { done: boolean; nextPage: number; totalPages: number | null }> {
  const stats: RunStats = { seen: 0, isNew: 0, changed: 0, details: 0, results: 0, webCount: null, errors: [] };
  const st = (await deps.repo.getBackfill(SOURCE, 'closed')) ?? { next_page: 1, total_pages: null, done: 0 };
  let page = st.next_page;
  let total = st.total_pages;
  let listDone = Boolean(st.done);
  for (let i = 0; i < pages && !listDone && !timeUp(deps); i++, page++) {
    if (i > 0) await politePause();
    const res = await loadUzsvmListPage(deps.browser, 'closed', page);
    total = res.pageCount;
    for (const a of res.auctions) {
      stats.seen++;
      const r = await processListItem(deps.repo, a);
      if (r.isNew) stats.isNew++;
    }
    deps.log?.(`archiv ÚZSVM str. ${page}/${total}: ${res.auctions.length} položek`);
    if (page >= total || res.auctions.length === 0) listDone = true;
  }
  await deps.repo.setBackfill(SOURCE, 'closed', page, total, listDone);

  await runDetails(deps, stats, details, true);
  const remaining = (await deps.repo.itemsNeedingDetail(SOURCE, 1)).length;
  return { ...stats, done: listDone && remaining === 0, nextPage: page, totalPages: total };
}

export { UZSVM_CATEGORY_VEHICLES };
