import { describe, it, expect } from 'vitest';
import { computeCap, buyerFees, CARAUKCE_FEES, NO_FEES, DEFAULT_PARAMS, suggestRiskClass } from '../src/core/valuation.js';
import { marketStats } from '../src/core/market.js';

const params = { ...DEFAULT_PARAMS, defaultCosts: { prepis: 1000, doprava: 4000 }, negotiationDiscount: 0.1, margin: 20000, reserves: { A: 10000, B: 20000 }, roundTo: 100 };

describe('strop příhozu', () => {
  it('bez poplatků: kvartil po slevě minus náklady, rezerva a marže', () => {
    const r = computeCap({ marketQ1: 200000, riskClass: 'A', params });
    // 200 000 × 0,9 = 180 000 − 5 000 − 10 000 − 20 000 = 145 000
    expect(r.cap).toBe(145000);
    expect(r.breakdown.available).toBe(145000);
  });

  it('s poplatky caraukce.cz se celková cena vejde do limitu', () => {
    const r = computeCap({ marketQ1: 200000, riskClass: 'B', fees: CARAUKCE_FEES, params });
    const limit = r.breakdown.available;
    expect(r.cap! + buyerFees(r.cap!, CARAUKCE_FEES)).toBeLessThanOrEqual(limit);
    expect(r.cap! + params.roundTo + buyerFees(r.cap! + params.roundTo, CARAUKCE_FEES)).toBeGreaterThan(limit);
  });

  it('poplatek caraukce.cz: 4 000 + 1,5 % + 2 300, vše + DPH', () => {
    expect(buyerFees(100000, CARAUKCE_FEES)).toBe(Math.round((4000 + 1500 + 2300) * 1.21));
    expect(buyerFees(10000, CARAUKCE_FEES)).toBe(Math.round((4000 + 2300) * 1.21));
  });

  it('třída C nemá strop', () => {
    expect(computeCap({ marketQ1: 200000, riskClass: 'C', params }).cap).toBeNull();
  });

  it('položky jde přepsat i vyřadit', () => {
    const r = computeCap({ marketQ1: 200000, riskClass: 'A', params, costs: { doprava: null, stk: 1500 }, override: { margin: 30000 } });
    expect(r.breakdown.costs).toEqual({ prepis: 1000, stk: 1500 });
    expect(r.cap).toBe(180000 - 2500 - 10000 - 30000);
  });

  it('nevyplatí se → strop 0 s varováním', () => {
    const r = computeCap({ marketQ1: 30000, riskClass: 'B', params, fees: NO_FEES });
    expect(r.cap).toBe(0);
    expect(r.warning).toMatch(/nevyplatí/);
  });

  // Příklad ze specifikace má vrátit 104 000 Kč (FR6). Specifikace leží ve vaultu,
  // vstupní čísla příkladu je potřeba sem doplnit.
  it.todo('příklad ze specifikace vrátí 104 000 Kč');
});

describe('riziková třída (návrh)', () => {
  it('nepojízdné → C', () => expect(suggestRiskClass({ drivable: 'ne' }).riskClass).toBe('C'));
  it('bez STK → B', () => expect(suggestRiskClass({ stk_until: 'neplatná', mileage_km: 100000 }).riskClass).toBe('B'));
  it('vše v pořádku → A', () => expect(suggestRiskClass({ stk_until: '5/2027', mileage_km: 100000 }).riskClass).toBe('A'));
  it('problémový motor → C', () => expect(suggestRiskClass({ engine: '1.2 TSI', stk_until: '1/2027', mileage_km: 1 }, ['1.2 TSI']).riskClass).toBe('C'));
});

describe('trh', () => {
  it('medián a dolní kvartil', () => {
    const s = marketStats([100, 200, 300, 400, 500]);
    expect(s).toMatchObject({ n: 5, median: 300, q1: 200, warning: null });
  });
  it('méně než pět inzerátů → varování', () => {
    expect(marketStats([100, 200]).warning).toMatch(/nespolehlivý/);
  });
});
