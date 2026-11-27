import { describe, it, expect } from 'vitest';
import { openSqlite } from '../src/db/db.js';
import { Repo } from '../src/db/repo.js';
import { parseCzk, pragueToUtc, redactContacts, utcNaiveToIso } from '../src/util/text.js';

describe('databáze', () => {
  it('změny ceny a termínu se nepřepisují, přidávají se', async () => {
    const db = await openSqlite(':memory:');
    const repo = new Repo(db);
    const base = { sourceId: 'uzsvm', sourceItemId: '1', url: 'u', title: 'Škoda Fabia', status: 'vyhlasena', minBid: 50000, endAt: '2026-12-01T09:00:00.000Z' };
    const a = await repo.upsertItem(base);
    expect(a.isNew).toBe(true);
    const b = await repo.upsertItem({ ...base, minBid: 40000 });
    expect(b).toMatchObject({ id: a.id, isNew: false, changed: ['min_bid'] });
    const ch = await db.all('SELECT field, old_value, new_value FROM item_change');
    expect(ch).toEqual([{ field: 'min_bid', old_value: '50000', new_value: '40000' }]);
    // hodnota, kterou zdroj neposlal, se nesmaže
    await repo.upsertItem({ ...base, minBid: undefined });
    expect((await repo.getItem('uzsvm', '1'))?.min_bid).toBe(40000);
    await db.close();
  });

  it('ruční výsledek web nepřepíše', async () => {
    const db = await openSqlite(':memory:');
    const repo = new Repo(db);
    const { id } = await repo.upsertItem({ sourceId: 'portaldrazeb', sourceItemId: 'x', url: 'u', title: 't', status: 'ukoncena' });
    await repo.saveResult(id, { outcome: 'prodano', finalPrice: 99000, participants: 3, bids: 10, origin: 'rucne' });
    await repo.saveResult(id, { outcome: 'vysledek_jinde', finalPrice: null, participants: null, bids: null, origin: 'web' });
    expect(await db.get('SELECT outcome, final_price FROM result')).toEqual({ outcome: 'prodano', final_price: 99000 });
    await db.close();
  });
});

describe('text', () => {
  it('české částky', () => {
    expect(parseCzk('84 000,00 Kč')).toBe(84000);
    expect(parseCzk('1 075 000,00 Kč')).toBe(1075000);
    expect(parseCzk(null)).toBeNull();
  });
  it('pražský čas na UTC (zima i léto)', () => {
    expect(pragueToUtc('2026-11-27T09:48:00')).toBe('2026-11-27T08:48:00.000Z');
    expect(pragueToUtc('2026-07-01T10:00:00')).toBe('2026-07-01T08:00:00.000Z');
    expect(utcNaiveToIso('2026-11-27T08:48:01.45')).toBe('2026-11-27T08:48:01.450Z');
  });
  it('odstraní e-maily a telefony, VIN a částky nechá', () => {
    const s = redactContacts('Kontakt pan X, tlf: 602938430, e-mail: x.y@uzsvm.gov.cz. VIN WDF44760313097922, kauce 110 000 Kč, účet 6015-9127761/0710.');
    expect(s).not.toMatch(/602938430|@/);
    expect(s).toMatch(/WDF44760313097922/);
    expect(s).toMatch(/110 000 Kč/);
    expect(s).toMatch(/9127761\/0710/);
    // VIN končící devíti číslicemi není telefon
    expect(redactContacts('VIN: TMBJY46Y414244260')).toBe('VIN: TMBJY46Y414244260');
    expect(redactContacts('tel. 321 744 153')).toBe('tel. [telefon]');
  });
});
