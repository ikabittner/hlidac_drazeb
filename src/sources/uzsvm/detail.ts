import * as cheerio from 'cheerio/slim';
import { normalizeSpace, parseCzDateTime, parseCzk, redactContacts } from '../../util/text.js';

export const UZSVM_BASE = 'https://nabidkamajetku.gov.cz';

export interface UzsvmBid {
  bidId: string;
  participant: string | null;
  amount: number;
  at: string | null;
}

export interface UzsvmDetail {
  title: string;
  idCode: string | null;
  /** Nadpis stavu, např. „Aukce ukončena“, „Aukce vyhlášena“. */
  stateHeading: string | null;
  startAt: string | null;
  endAt: string | null;
  finalPrice: number | null;
  minBid: number | null;
  minIncrement: number | null;
  deposit: number | null;
  bidCount: number | null;
  bids: UzsvmBid[];
  participants: number;
  cancelled: boolean;
  cancelReason: string | null;
  organization: string | null;
  /** Popis + popis předmětu + možnosti prohlídky, bez kontaktů. */
  description: string;
  photos: { name: string; url: string }[];
  documents: { name: string; url: string }[];
  /** Všechny dvojice popisek–hodnota kromě kontaktů, pro ladění. */
  fields: Record<string, string>;
}

const SKIP_LABELS = new Set(['Kontaktní údaje', 'Výše nabídky', 'Popis chyby']);

export function parseUzsvmDetail(html: string): UzsvmDetail {
  const $ = cheerio.load(html);
  const root = $('#detail').length ? $('#detail') : $('body');

  const fields: Record<string, string> = {};
  root.find('label').each((_, el) => {
    const label = normalizeSpace($(el).text()).replace(/:$/, '');
    if (!label || SKIP_LABELS.has(label) || fields[label] !== undefined) return;
    const col = $(el).closest('[class*="col-"]');
    const valueCol = col.nextAll('[class*="col-"]').first();
    if (!valueCol.length) return;
    const pre = valueCol.find('.text-prewrap');
    const raw = pre.length ? pre.text() : valueCol.text();
    fields[label] = normalizeSpace(raw);
  });

  const term = fields['Termín aukce'] ?? fields['Původní termín aukce'] ?? '';
  const [startRaw, endRaw] = term.split(/\s+-\s+/);

  const bids: UzsvmBid[] = [];
  root.find('#bid-history-table tbody tr[data-bid-id]').each((_, tr) => {
    const tds = $(tr).find('td');
    const amount = parseCzk($(tds[1]).text());
    if (amount == null) return;
    bids.push({
      bidId: String($(tr).attr('data-bid-id')),
      participant: $(tr).attr('data-participant-id') ?? null,
      amount,
      at: parseCzDateTime($(tds[2]).text()),
    });
  });

  const stateHeading = normalizeSpace(root.find('#bid-section h3').first().text()) || null;
  const cancelReason = fields['Důvod zrušení'] || null;

  const photos: { name: string; url: string }[] = [];
  const seen = new Set<string>();
  root.find('a[data-lightbox="property"]').each((_, a) => {
    const href = $(a).attr('href');
    if (!href || seen.has(href)) return;
    seen.add(href);
    photos.push({ name: $(a).attr('data-title') ?? '', url: new URL(href, UZSVM_BASE).toString() });
  });

  const documents: { name: string; url: string }[] = [];
  root.find('ol li a[href*="/api/Property/Attachment/"]').each((_, a) => {
    const href = new URL($(a).attr('href')!, UZSVM_BASE).toString();
    if (documents.some((d) => d.url === href)) return; // dokument k nabídce i k aukci
    documents.push({ name: normalizeSpace($(a).text()), url: href });
  });

  const descParts = [fields['Popis'], fields['Možnosti prohlídky'] && `Možnosti prohlídky: ${fields['Možnosti prohlídky']}`].filter(Boolean);

  return {
    title: normalizeSpace(root.find('h2').first().text()),
    idCode: (root.find('.search-id').text().match(/\(([^)]+)\)/) ?? [])[1] ?? null,
    stateHeading,
    startAt: parseCzDateTime(startRaw),
    endAt: parseCzDateTime(endRaw),
    finalPrice: parseCzk(fields['Konečná cena']),
    minBid: parseCzk(fields['Nejnižší podání']),
    minIncrement: parseCzk(fields['Minimální navýšení ceny']),
    deposit: parseCzk(fields['Kauce']),
    bidCount: fields['Počet příhozů'] != null ? parseCzk(fields['Počet příhozů']) : null,
    bids,
    participants: new Set(bids.map((b) => b.participant).filter(Boolean)).size,
    cancelled: Boolean(fields['Datum zrušení'] || cancelReason),
    cancelReason,
    organization: fields['Instituce'] ?? null,
    description: redactContacts(descParts.join('\n\n')),
    photos,
    documents,
    fields,
  };
}

export function uzsvmDetailUrl(id: string | number): string {
  return `${UZSVM_BASE}/Home/AuctionDetail/${id}`;
}
