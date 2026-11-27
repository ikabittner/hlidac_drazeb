/** Statistika ručně zadaných cen srovnatelných inzerátů (FR5). */
export interface MarketStats {
  n: number;
  median: number | null;
  q1: number | null;
  warning: string | null;
}

/** Kvantil s lineární interpolací (stejně jako Excel QUARTILE.INC). */
export function quantile(sorted: number[], p: number): number {
  if (!sorted.length) throw new Error('prázdný seznam');
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function marketStats(prices: number[], minListings = 5): MarketStats {
  const s = prices.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return { n: 0, median: null, q1: null, warning: 'Žádné ceny.' };
  return {
    n: s.length,
    median: Math.round(quantile(s, 0.5)),
    q1: Math.round(quantile(s, 0.25)),
    warning: s.length < minListings ? `Jen ${s.length} inzerátů, odhad je nespolehlivý (doporučeno aspoň ${minListings}).` : null,
  };
}

export interface SearchParams {
  make: string | null;
  model: string | null;
  yearFrom: number | null;
  yearTo: number | null;
  kmFrom: number | null;
  kmTo: number | null;
  fuel: string | null;
  transmission: string | null;
}

/** Parametry hledání srovnatelných aut: rok ±1, nájezd ±30 000 km. */
export function searchParams(v: { make?: string | null; model?: string | null; year?: number | null; mileage_km?: number | null; fuel?: string | null; transmission?: string | null }): SearchParams {
  return {
    make: v.make ?? null,
    model: v.model ?? null,
    yearFrom: v.year ? v.year - 1 : null,
    yearTo: v.year ? v.year + 1 : null,
    kmFrom: v.mileage_km != null ? Math.max(0, v.mileage_km - 30_000) : null,
    kmTo: v.mileage_km != null ? v.mileage_km + 30_000 : null,
    fuel: v.fuel ?? null,
    transmission: v.transmission ?? null,
  };
}
