/**
 * Riziková třída a strop příhozu (FR6).
 *
 * strop = takový příhoz, aby
 *   příhoz + poplatky zdroje(příhoz) + náklady + rezerva(třída) + marže
 *   ≤ dolní kvartil trhu × (1 − sleva na vyjednávání)
 *
 * Třída C strop nedostane. Každou položku jde ručně přepsat.
 */

export type RiskClass = 'A' | 'B' | 'C';

/** Poplatky kupujícího u daného zdroje. */
export interface BuyerFees {
  /** Pevný poplatek, např. administrativní 4 000 Kč u caraukce.cz. */
  fixed: number;
  /** Procento z ceny (0.015 = 1,5 %). */
  percent: number;
  /** Od jaké ceny se procento počítá. */
  percentFrom: number;
  /** Přepis vozidla účtovaný zdrojem. */
  transfer: number;
  /** Poplatky jsou bez DPH a připočte se 21 %. */
  vat: boolean;
}

export const NO_FEES: BuyerFees = { fixed: 0, percent: 0, percentFrom: 0, transfer: 0, vat: false };

/** Podle podmínek caraukce.cz (VOP soutěž), ověřeno 20. 11. 2026. */
export const CARAUKCE_FEES: BuyerFees = { fixed: 4000, percent: 0.015, percentFrom: 15000, transfer: 2300, vat: true };

export interface ValuationParams {
  version: string;
  /** Sleva z dolního kvartilu, kterou čekáš při prodeji (0.05 = 5 %). */
  negotiationDiscount: number;
  /** Minimální marže na auto v Kč. */
  margin: number;
  /** Rezerva na skryté vady podle třídy. */
  reserves: Record<Exclude<RiskClass, 'C'>, number>;
  /** Výchozí náklady po položkách, které se dají u auta přepsat. */
  defaultCosts: Record<string, number>;
  /** Zaokrouhlení stropu dolů (Kč). */
  roundTo: number;
}

/** Návrh výchozích hodnot. Uprav podle sebe (otevřená otázka 1 v PRD). */
export const DEFAULT_PARAMS: ValuationParams = {
  version: 'v1-navrh',
  negotiationDiscount: 0.05,
  margin: 25_000,
  reserves: { A: 10_000, B: 25_000 },
  defaultCosts: {
    prepis: 800,
    proverka_cebia: 689,
    doprava: 3_000,
    priprava_a_cisteni: 2_500,
    inzerce: 1_000,
  },
  roundTo: 500,
};

export function buyerFees(bid: number, f: BuyerFees): number {
  const base = f.fixed + f.transfer + (bid >= f.percentFrom ? f.percent * bid : 0);
  return Math.round(base * (f.vat ? 1.21 : 1));
}

export interface CapInput {
  /** Dolní kvartil cen srovnatelných inzerátů. */
  marketQ1: number;
  riskClass: RiskClass;
  fees?: BuyerFees;
  params?: ValuationParams;
  /** Náklady po položkách; přepíšou a doplní výchozí. Hodnota null položku vyřadí. */
  costs?: Record<string, number | null>;
  /** Ruční přepis jednotlivých kroků výpočtu. */
  override?: Partial<{ negotiationDiscount: number; margin: number; reserve: number }>;
}

export interface CapResult {
  cap: number | null;
  riskClass: RiskClass;
  breakdown: {
    marketQ1: number;
    negotiationDiscount: number;
    target: number;
    costs: Record<string, number>;
    costsTotal: number;
    reserve: number;
    margin: number;
    available: number;
    fees: number;
    paramsVersion: string;
  };
  warning: string | null;
}

export function computeCap(input: CapInput): CapResult {
  const p = input.params ?? DEFAULT_PARAMS;
  const fees = input.fees ?? NO_FEES;
  const discount = input.override?.negotiationDiscount ?? p.negotiationDiscount;
  const margin = input.override?.margin ?? p.margin;
  const costs: Record<string, number> = { ...p.defaultCosts };
  for (const [k, v] of Object.entries(input.costs ?? {})) {
    if (v == null) delete costs[k];
    else costs[k] = v;
  }
  const costsTotal = Object.values(costs).reduce((a, b) => a + b, 0);
  const reserve = input.riskClass === 'C' ? 0 : (input.override?.reserve ?? p.reserves[input.riskClass]);
  const target = Math.round(input.marketQ1 * (1 - discount));
  const available = target - costsTotal - reserve - margin;

  const breakdown = { marketQ1: input.marketQ1, negotiationDiscount: discount, target, costs, costsTotal, reserve, margin, available, fees: 0, paramsVersion: p.version };

  if (input.riskClass === 'C') return { cap: null, riskClass: 'C', breakdown, warning: 'Třída C: strop se nepočítá, auto vynech nebo ho přeřaď po prohlídce.' };

  const k = fees.vat ? 1.21 : 1;
  const fixed = (fees.fixed + fees.transfer) * k;
  // nejvyšší příhoz s procentním poplatkem; když vyjde pod hranicí, kde se procento počítá,
  // platí příhoz bez procenta, ale nejvýš těsně pod tou hranicí
  let bid = (available - fixed) / (1 + fees.percent * k);
  if (bid < fees.percentFrom) bid = Math.min(available - fixed, fees.percentFrom - 1);
  let cap = Math.floor(bid / p.roundTo) * p.roundTo;
  // zaokrouhlení poplatku může strop posunout přes limit o korunu, dorovnej
  while (cap > 0 && cap + buyerFees(cap, fees) > available) cap -= p.roundTo;
  breakdown.fees = cap > 0 ? buyerFees(cap, fees) : 0;

  if (cap <= 0) return { cap: 0, riskClass: input.riskClass, breakdown, warning: 'Po nákladech, rezervě a marži nezbývá nic. Auto se nevyplatí.' };
  return { cap, riskClass: input.riskClass, breakdown, warning: null };
}

/** Návrh rizikové třídy z vytěžených údajů. Je to jen nápověda, rozhoduješ ty. */
export function suggestRiskClass(v: {
  drivable?: string | null;
  defects?: string | null;
  stk_until?: string | null;
  mileage_km?: number | null;
  engine?: string | null;
  forParts?: boolean;
}, problemEngines: string[] = []): { riskClass: RiskClass; reasons: string[] } {
  const reasons: string[] = [];
  const d = (v.defects ?? '').toLowerCase();
  if (v.forParts) reasons.push('nabízeno na náhradní díly');
  if (v.drivable === 'ne') reasons.push('nepojízdné');
  if (/havár|havarov|nehod|zahoř|ohoř|vyhoř|zaplav|povod/.test(d)) reasons.push('havárie, požár nebo voda v popisu');
  const engine = (v.engine ?? '').toLowerCase();
  const bad = problemEngines.find((e) => engine && engine.includes(e.toLowerCase()));
  if (bad) reasons.push(`problémový motor ${bad}`);
  if (reasons.length) return { riskClass: 'C', reasons };

  if (v.mileage_km == null) reasons.push('nájezd neuveden');
  if (v.stk_until === 'neplatná' || v.stk_until == null) reasons.push('STK neplatná nebo neuvedená');
  if (/koroz|únik|klepe|kouř|nefunkč|vad/.test(d)) reasons.push('popsané vady');
  if (reasons.length) return { riskClass: 'B', reasons };
  return { riskClass: 'A', reasons: ['bez zjevných rizik v popisu'] };
}
