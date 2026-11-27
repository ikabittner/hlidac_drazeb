import { describe, it, expect } from 'vitest';
import { classify } from '../src/core/classify.js';

// Názvy ze skutečného archivu ÚZSVM.
const cases: [string, string, boolean?][] = [
  ['Osobní automobil Škoda Fabia Combi', 'osobni'],
  ['Škoda Octavia, 1598 ccm, 85 kW, RZ 7AD6688 - bez STK', 'osobni'],
  ['MERCEDES BENZ S63 AMG 4 MATIC', 'osobni'],
  ['Osobní automobil tov. zn. Ford Galaxy - II. kolo', 'osobni'],
  ['ŠKODA Fabia Combi Ambiente 1,2 (inv. č. 801313), 2. kolo', 'osobni'],
  ['ŠKODA OCTAVIA III - 2.0 TSI 140kW 4x4 - na náhradní díly (3)', 'osobni'],
  ['Volkswagen Transporter, skříňový, 1 968 ccm, 103 kW, RZ 2AS2498', 'uzitkove'],
  ['Nákl.automobil skříňový s izotermní a chladírenskou nástavbou Mercedes Benz Vito 111 CDI KAWA, RZ: 5AC 2286', 'uzitkove'],
  ['Užitkové vozidlo Fiat Ducato', 'uzitkove'],
  ['Volkswagen Amarok, 1968 cm3, 103 kW, RZ 4AZ2877', 'uzitkove'],
  ['Pravý a levý světlomet pro OA Škoda Octavia II po faceliftu', 'ostatni'],
  ['Disky na automobil Fabia', 'ostatni'],
  ['Autozvedák Škoda', 'ostatni'],
  ['Vůz železniční cisternový 3354 7854 374-7, inv. č. S03970', 'jine_vozidlo'],
  ['Člun Zodiac ZOOM 310S - OP', 'jine_vozidlo'],
  ['Přívěs nákladní s roštem', 'jine_vozidlo'],
  ['Terénní motocykl KTM LC4 620 ccm 37 kW', 'jine_vozidlo'],
  ['Iveco Stralis N3 zametač', 'jine_vozidlo'],
  ['Kolo krosové Rockmachine 19"', 'jine_vozidlo'],
  ['Soubor BE10 – 3x Volkswagen Transporter', 'uzitkove', true],
  ['Soubor vozidel PLZ2 - 3x Škoda Fabia RZ 4AZ2146, 4AZ2152, 4AZ2157', 'osobni', true],
  ['Zastaralé motocykly - 11 ks', 'jine_vozidlo', true],
];

describe('třídění', () => {
  it.each(cases)('%s → %s', (title, kind, bulk = false) => {
    const c = classify(title);
    expect(c.kind).toBe(kind);
    expect(c.isBulk).toBe(bulk);
  });

  it('hromadnou položku pozná podle více VIN v popisu', () => {
    const c = classify('Soubor vozidel IZS', '- Škoda Yeti, VIN: TMBLC45L4G6054553.\n- Škoda Octavia, VIN: TMBLJ7NE1G0064789');
    expect(c.isBulk).toBe(true);
  });

  it('auto na díly označí', () => {
    expect(classify('ŠKODA KODIAQ 2.0 - 140 KW 4x4 (6) - na náhradní díly').forParts).toBe(true);
  });
});
