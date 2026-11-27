import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseUzsvmDetail } from '../src/sources/uzsvm/detail.js';
import { resultFromDetail, mapStatus } from '../src/sources/uzsvm/collect.js';

const fx = (n: string) => readFileSync(new URL(`./fixtures/uzsvm-detail-${n}.html`, import.meta.url), 'utf8');

describe('ÚZSVM detail', () => {
  it('prodaná aukce: konečná cena, příhozy, účastníci', () => {
    const d = parseUzsvmDetail(fx('sold'));
    expect(d.idCode).toBe('166822-A64154');
    expect(d.finalPrice).toBe(84000);
    expect(d.minBid).toBe(30000);
    expect(d.bidCount).toBe(42);
    expect(d.bids).toHaveLength(42);
    expect(d.bids[0]).toMatchObject({ amount: 84000, participant: '1eee9bcb', at: '2026-11-27T09:46:00' });
    expect(d.participants).toBe(7);
    expect(d.endAt).toBe('2026-11-27T09:48:00');
    expect(resultFromDetail(d)).toMatchObject({ outcome: 'prodano', finalPrice: 84000, bids: 42, participants: 7 });
  });

  it('zrušená aukce: důvod, kauce, dokumenty, bez kontaktů', () => {
    const d = parseUzsvmDetail(fx('cancelled'));
    expect(d.cancelled).toBe(true);
    expect(d.cancelReason).toMatch(/nesložení kauce/);
    expect(d.deposit).toBe(110000);
    expect(d.documents.map((x) => x.name)).toContain('Aukční vyhláška věci movité s kaucí.pdf');
    expect(resultFromDetail(d)).toMatchObject({ outcome: 'zruseno', finalPrice: null });
    expect(d.fields['Kontaktní údaje']).toBeUndefined();
    expect(d.description).not.toMatch(/@/);
  });

  it('vyhlášená aukce: termín a nejnižší podání, bez výsledku', () => {
    const d = parseUzsvmDetail(fx('announced'));
    expect(d.stateHeading).toBe('Aukce vyhlášena');
    expect(d.minBid).toBe(16500);
    expect(d.startAt).toBe('2026-12-01T10:00:00');
    expect(d.photos.length).toBeGreaterThan(3);
    expect(d.documents).toHaveLength(3);
    expect(resultFromDetail(d)).toBeNull();
    expect(d.description).toMatch(/Možnosti prohlídky/);
  });

  it('mapuje stavy ze seznamu', () => {
    expect(mapStatus('Aukce (ukončena)', 2)).toBe('ukoncena');
    expect(mapStatus('Aukce (automaticky ukončena)', 2)).toBe('ukoncena');
    expect(mapStatus('Aukce (zmařena)', 2)).toBe('ukoncena');
    expect(mapStatus('Aukce vyhlášena (01.12.2026 10:00 - 21.12.2026 10:00)', 0)).toBe('vyhlasena');
    expect(mapStatus('Aukce zrušena', 2)).toBe('zrusena');
  });
});
