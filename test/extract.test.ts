import { describe, it, expect } from 'vitest';
import { RulesExtractor, sentenceAround, modelYearFromVin } from '../src/core/extract.js';

const ex = new RulesExtractor();

describe('vytěžení údajů', () => {
  it('Octavia z ÚZSVM: hodnoty i zdrojové věty', async () => {
    const text =
      'Osobní automobil Škoda Octavia, RZ 5A64484, VIN TMBBS21ZX62170701, datum první registrace 19. 12. 2005. Osvědčení o technické způsobilosti vozidla do 1/2026. Motor o výkonu 77 kW. Stav ujetých km ke dni převozu do skladů ÚZSVM 366535 km. Rychlostní skříň manuálně ovládaná, 5 stupňová. Vozidlo je nepojízdné, nutná kontrola celého vozu a odborný servis.';
    const f = await ex.extract({ title: 'Škoda Octavia RZ 5A64484', text });
    expect(f.vin?.value).toBe('TMBBS21ZX62170701');
    expect(f.make?.value).toBe('Škoda');
    expect(f.model?.value).toBe('Octavia');
    expect(f.mileage_km?.value).toBe(366535);
    expect(f.power_kw?.value).toBe(77);
    expect(f.stk_until?.value).toBe('1/2026');
    expect(f.transmission?.value).toBe('manuální');
    expect(f.drivable?.value).toBe('ne');
    expect(f.year?.value).toBe(2005);
    expect(f.mileage_km?.quote).toBe('Stav ujetých km ke dni převozu do skladů ÚZSVM 366535 km.');
    expect(f.stk_until?.quote).toBe('Osvědčení o technické způsobilosti vozidla do 1/2026.');
  });

  it('rok výroby pneumatiky není rok výroby auta', async () => {
    const text = 'VIN: TMBHT61Z1C2050554 Rok v.: 2011\nStav tachometru: 335 706 Palivo: NM\nkola opatřené letními pneumatikami, LP pneumatika rok výroby 2018, ostatní pneumatiky rok výroby 2019';
    const f = await ex.extract({ title: 'Motorové vozidlo Škoda Octavia 1,6 77 kW', text });
    expect(f.year?.value).toBe(2011);
    expect(f.mileage_km?.value).toBe(335706);
    expect(f.fuel?.value).toBe('nafta');
  });

  it('jen pneumatika s rokem: rok zůstane neuvedený', async () => {
    const f = await ex.extract({ title: 'Škoda Fabia', text: 'Pneumatiky rok výroby 2019, hloubka dezénu 5 mm.' });
    expect(f.year).toBeUndefined();
  });

  it('nájezd v tisících', async () => {
    const f = await ex.extract({ title: 'Škoda Fabia Combi', text: 'Najeto cca 107 tis. km, STK do 10.06.2028.' });
    expect(f.mileage_km?.value).toBe(107000);
    expect(f.stk_until?.value).toBe('10.06.2028');
  });

  it('nic si nevymýšlí: prázdný popis dá jen značku a model z názvu', async () => {
    const f = await ex.extract({ title: 'Ford C-Max', text: '' });
    expect(Object.keys(f).sort()).toEqual(['make', 'model']);
    expect(f.model?.value).toBe('C-MAX');
  });

  it('bez STK', async () => {
    const f = await ex.extract({ title: 'Škoda Fabia, 999 ccm, 55 kW, RZ 5AA2028 - bez STK', text: '' });
    expect(f.stk_until?.value).toBe('neplatná');
    expect(f.displacement_cm3?.value).toBe(999);
  });

  it('věta nekončí za zkratkou', () => {
    const t = 'Osobní automobil tov. zn. Škoda Fabia, r. v. 2007. Najeto 100 000 km.';
    expect(sentenceAround(t, t.indexOf('2007'))).toBe('Osobní automobil tov. zn. Škoda Fabia, r. v. 2007.');
  });

  it('rok modelu z VIN jen u koncernu VW a jako záloha', async () => {
    const now = new Date('2026-11-27');
    expect(modelYearFromVin('TMBJB6NJ0GZ050339', now)).toBe(2016);
    expect(modelYearFromVin('TMBBS21ZX62170701', now)).toBe(2006);
    expect(modelYearFromVin('WF0AXXGCDA1G89817', now)).toBeNull();
    const f = await ex.extract({ title: 'Škoda Fabia, 999 ccm, 55 kW', text: 'VIN: TMBJB6NJ0GZ050339' });
    expect(f.year?.quote).toMatch(/orientační/);
  });

  it('údaje ve formátu technického průkazu', async () => {
    const text = '- obchodní označení: FABIA COMBI\n- 5 dveřový, počet míst k sezení 5, barva šedá, řazení manual\n- VIN: TMBJY46Y414244260\n- max. výkon. 47/5400 kW/min\n- zdvih. objem: 1198 cm3\n- osvědčení o technické způsobilosti platné do: 14.03.2026';
    const f = await ex.extract({ title: 'Osobní automobil Škoda Fabia Combi', text });
    expect(f.power_kw?.value).toBe(47);
    expect(f.stk_until?.value).toBe('14.03.2026');
    expect(f.transmission?.value).toBe('manuální');
    expect(f.vin?.value).toBe('TMBJY46Y414244260');
    expect(f.displacement_cm3?.value).toBe(1198);
  });
});
