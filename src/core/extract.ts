import { fold } from '../util/text.js';
import { MAKES, MODEL_TO_MAKE } from './vocab.js';
import { findMake } from './classify.js';

export interface Evidence<T = string | number> {
  value: T;
  /** Věta nebo úsek ze zdroje, ze kterého hodnota pochází. */
  quote: string;
}

export const VEHICLE_FIELDS = [
  'vin', 'make', 'model', 'year', 'first_registration', 'engine', 'fuel', 'transmission',
  'power_kw', 'displacement_cm3', 'mileage_km', 'stk_until', 'keys', 'documents', 'drivable', 'defects',
] as const;
export type VehicleField = (typeof VEHICLE_FIELDS)[number];
export type VehicleFacts = Partial<Record<VehicleField, Evidence>>;

/** Rozhraní, za kterým může být pravidlový extraktor nebo jazykový model. */
export interface Extractor {
  readonly name: string;
  extract(input: { title: string; text: string }): Promise<VehicleFacts>;
}

/** Vrátí větu kolem pozice. Hranice: nový řádek, středník, nebo tečka následovaná velkým písmenem. */
export function sentenceAround(text: string, start: number, end = start): string {
  let a = start;
  while (a > 0) {
    const ch = text[a - 1];
    if (ch === '\n' || ch === ';') break;
    if (ch === ' ' && text[a - 2] === '.' && /\p{Lu}/u.test(text[a] ?? '') && !isAbbrev(text, a - 2)) break;
    a--;
  }
  let b = end;
  while (b < text.length) {
    const ch = text[b];
    if (ch === '\n' || ch === ';') break;
    if (ch === '.' && text[b + 1] === ' ' && /\p{Lu}/u.test(text[b + 2] ?? '') && !isAbbrev(text, b)) {
      b++;
      break;
    }
    b++;
  }
  return text.slice(a, b).trim();
}

/** Tečka za zkratkou („zn. Škoda“, „č. 5“, „r. v.“) není konec věty. */
function isAbbrev(text: string, dotIndex: number): boolean {
  const word = /([\p{L}]+)$/u.exec(text.slice(Math.max(0, dotIndex - 6), dotIndex))?.[1] ?? '';
  return /^(zn|č|tov|r|v|ev|inv|obch|tzv|např|cca|ul|nám|odst|písm|mj|resp|Kč|s|t|tj|vč|max|min|tel|Ing|Mgr|Bc|JUDr|MUDr)$/i.test(word);
}

const num = (s: string) => Number(s.replace(/[\s .]/g, '').replace(',', '.'));

type Rule = { field: VehicleField; re: RegExp; value: (m: RegExpExecArray) => string | number | null };

/** Údaje o pneumatikách, baterii apod. nejsou údaje o autě (rok výroby pneumatiky ≠ rok výroby auta). */
const FOREIGN_CONTEXT = /(pneumati|pneu\b|baterie|akumulátor|autobateri|disk[yů]|výfuk|tachograf|nástavb|zástavb|přívěs|vozík)[^,;.\n]{0,40}$/i;
const CONTEXT_FIELDS = new Set<VehicleField>(['year', 'mileage_km', 'power_kw', 'displacement_cm3']);

const RULES: Rule[] = [
  { field: 'vin', re: /\bVIN\b[\s:.-]*([A-HJ-NPR-Z0-9]{17})\b/gi, value: (m) => m[1].toUpperCase() },
  { field: 'vin', re: /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])([A-HJ-NPR-Z0-9]{17})\b/g, value: (m) => m[1] },
  { field: 'year', re: /(?:rok výroby|rok výr\.|rok v\.|r\.\s?v\.|roku výroby|vyroben[oý]? v roce|výroba)[\s:]*(\d{4})/gi, value: (m) => yearOk(Number(m[1])) },
  { field: 'first_registration', re: /(?:první registrace|prvního uvedení do provozu|první uvedení do provozu|uvedení do provozu)[^\d]{0,20}(\d{1,2}\.\s?\d{1,2}\.\s?\d{4})/gi, value: (m) => m[1].replace(/\s/g, '') },
  { field: 'mileage_km', re: /(\d{1,3}(?:[.,]\d{1,3})?)\s*tis\.?\s*km/gi, value: (m) => kmOk(Math.round(Number(m[1].replace(',', '.')) * 1000)) },
  { field: 'mileage_km', re: /(?:stav km|stav tachometru|tachometr\w*|najeto|nájezd|ujet\w* (?:km|kilometrů)|stav ujetých km|počítadla ujetých kilometrů)[^\d\n]{0,50}?(\d{1,3}(?:[ . ]\d{3})+|\d{3,7})\s*(?:km)?/gi, value: (m) => kmOk(num(m[1])) },
  { field: 'mileage_km', re: /(\d{1,3}(?:[ . ]\d{3})+|\d{4,7})\s*km\b/gi, value: (m) => kmOk(num(m[1])) },
  { field: 'displacement_cm3', re: /(\d[\d\s. ]{2,6})\s*(?:cm3|ccm3?|cm³|ccm)/gi, value: (m) => rangeOk(num(m[1]), 49, 9000) },
  // „max. výkon/otáčky: 47/5400“ z technického průkazu
  { field: 'power_kw', re: /výkon[^\d\n]{0,25}(\d{2,3}(?:[.,]\d)?)\s*(?:kW)?\s*\/\s*\d{3,5}/gi, value: (m) => rangeOk(Math.round(Number(m[1].replace(',', '.'))), 5, 600) },
  { field: 'power_kw', re: /(?<![\d\/.,])(\d{2,3})\s*kw\b/gi, value: (m) => rangeOk(Number(m[1]), 5, 600) },
  { field: 'stk_until', re: /(?:STK|technick\w* (?:prohlídk\w*|kontrol\w*)|technické způsobilosti)[^\n]{0,40}?(?:do|platnost\w*)?[\s:]*(\d{1,2}\s*\/\s*\d{4}|\d{1,2}\.\s?\d{1,2}\.\s?\d{4})/gi, value: (m) => m[1].replace(/\s/g, '') },
  { field: 'stk_until', re: /(bez (?:platné )?STK|nemá platnou STK|STK propadl\w*|technická prohlídka je propadlá|neplatn\w* STK)/gi, value: () => 'neplatná' },
  { field: 'transmission', re: /(manuáln\w*|\bmanual\b|automatick\w* (?:převodovk|rychlostní)\w*|automat\b|DSG)/gi, value: (m) => (/manu/i.test(m[1]) ? 'manuální' : 'automatická') },
  { field: 'drivable', re: /(nepojízdn\w*)/gi, value: () => 'ne' },
  { field: 'drivable', re: /(?<!ne)(pojízdn\w*)/gi, value: () => 'ano' },
  { field: 'keys', re: /(\d+)\s*(?:ks\s*)?(?:klíč\w*|klic\w*)/gi, value: (m) => Number(m[1]) },
  { field: 'keys', re: /(bez klíč\w*|klíče chybí|chybí klíč\w*)/gi, value: () => 0 },
  { field: 'documents', re: /(osvědčení o registraci|technick\w* průkaz\w*|\bORV\b|\bTP\b)/gi, value: () => 'uvedeny' },
  { field: 'documents', re: /(bez (?:dokladů|technického průkazu|TP|ORV)|doklady chybí)/gi, value: () => 'chybí' },
];

const FUELS: [RegExp, string][] = [
  [/palivo[:\s]+(nafta|diesel|motorová nafta|NM)\b/i, 'nafta'],
  [/palivo[:\s]+(benzín|benzin|BA ?\d*|BA|natural)\b/i, 'benzín'],
  [/palivo[:\s]+(LPG|CNG|elektr\w*|hybrid\w*)/i, ''],
  [/\b(nafta|diesel|TDI|CDI|HDI|dCi|CRDi|TDCi|JTD|\d[.,]\d ?D)\b/i, 'nafta'],
  [/\b(benzín|benzin|TSI|MPI|FSI|TFSI|\d[.,]\d ?i)\b/i, 'benzín'],
  [/\b(LPG)\b/i, 'LPG'],
  [/\b(CNG|G-TEC)\b/i, 'CNG'],
  [/\b(elektromobil|elektrický pohon|BEV)\b/i, 'elektro'],
  [/\b(hybrid\w*)\b/i, 'hybrid'],
];

const DEFECT_WORDS = /(koroz|rez|poškoz|vad[ay]|havár|havarov|nehod|únik|opotřeb|nefunkč|zahoř|ohoř|klepe|kouř|prasklin|nutná oprav|nutný servis|nutná kontrol|chybí)/i;

function yearOk(y: number) {
  return y >= 1950 && y <= new Date().getFullYear() + 1 ? y : null;
}
function kmOk(k: number) {
  return k >= 500 && k <= 2_000_000 ? k : null;
}
function rangeOk(v: number, lo: number, hi: number) {
  return v >= lo && v <= hi ? v : null;
}

/** Pravidlový extraktor. Vymyšlené hodnoty nevrací: co nenajde, zůstane neuvedené. */
export class RulesExtractor implements Extractor {
  readonly name = 'rules-v1';

  async extract({ title, text }: { title: string; text: string }): Promise<VehicleFacts> {
    const full = `${title}\n${text}`;
    const out: VehicleFacts = {};
    const set = (field: VehicleField, value: string | number | null, start: number, end: number) => {
      if (value == null || out[field]) return;
      out[field] = { value, quote: sentenceAround(full, start, end) };
    };

    for (const r of RULES) {
      if (out[r.field]) continue;
      r.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = r.re.exec(full))) {
        if (CONTEXT_FIELDS.has(r.field) && FOREIGN_CONTEXT.test(full.slice(Math.max(0, m.index - 60), m.index))) continue;
        set(r.field, r.value(m), m.index, m.index + m[0].length);
        if (out[r.field]) break;
      }
    }

    for (const [re, label] of FUELS) {
      const m = re.exec(full);
      if (m) {
        const v = label || fuelLabel(m[1]);
        set('fuel', v, m.index, m.index + m[0].length);
        break;
      }
    }

    const mt = makeModel(title);
    const md = mt ? null : makeModel(text.slice(0, 400));
    const mm = mt ? { ...mt, fromTitle: true } : md ? { ...md, fromTitle: false } : null;
    if (mm) {
      const src = mm.fromTitle ? title : text;
      set('make', mm.make, 0, 0);
      if (out.make) out.make.quote = sentenceAround(src, mm.index, mm.index);
      if (mm.model) out.model = { value: mm.model, quote: out.make!.quote };
    }

    const eng = /\b(\d[.,]\d)\s?(TDI|TSI|HDI|CDI|dCi|MPI|FSI|TFSI|CRDi|TDCi|JTD|16V|V6|V8)\b/i.exec(full);
    if (eng) set('engine', `${eng[1].replace(',', '.')} ${eng[2].toUpperCase()}`, eng.index, eng.index + eng[0].length);

    if (!out.year && out.first_registration) {
      const y = Number(String(out.first_registration.value).slice(-4));
      if (yearOk(y)) out.year = { value: y, quote: `${out.first_registration.quote} (rok z první registrace)` };
    }
    if (!out.year && out.vin) {
      const y = modelYearFromVin(String(out.vin.value));
      if (y) out.year = { value: y, quote: `${out.vin.quote} (rok modelu z 10. znaku VIN, orientační)` };
    }

    const defects: string[] = [];
    for (const s of full.split(/\n|(?<=[a-zá-ž]\.)\s+(?=\p{Lu})/u)) {
      if (DEFECT_WORDS.test(s) && !/kauc|aukčn|smlouv|zájemc|prohlídk/i.test(s)) defects.push(s.trim());
    }
    if (defects.length) out.defects = { value: defects.join(' | ').slice(0, 1500), quote: defects[0] };

    return out;
  }
}

/** Výrobci, kteří 10. znak VIN používají jako rok modelu (koncern VW). */
const VIN_YEAR_WMI = /^(TMB|WVW|WV1|WV2|WVG|WAU|WUA|VSS|TRU)/;
const VIN_YEAR_CODES = 'ABCDEFGHJKLMNPRSTVWXY';

/**
 * Rok modelu z VIN. Kód se opakuje po 30 letech, volíme novější cyklus,
 * pokud nevychází do budoucnosti. U starých aut (před 2001) může být o 30 let vedle,
 * proto se používá jen jako záloha, když text rok neuvádí.
 */
export function modelYearFromVin(vin: string, now = new Date()): number | null {
  if (vin.length !== 17 || !VIN_YEAR_WMI.test(vin)) return null;
  const c = vin[9];
  if (/[1-9]/.test(c)) return 2000 + Number(c);
  const i = VIN_YEAR_CODES.indexOf(c);
  if (i < 0) return null;
  const recent = 2010 + i;
  return recent <= now.getFullYear() + 1 ? recent : 1980 + i;
}

function fuelLabel(s: string): string {
  const f = fold(s);
  if (f.startsWith('lpg')) return 'LPG';
  if (f.startsWith('cng')) return 'CNG';
  if (f.startsWith('elektr')) return 'elektro';
  if (f.startsWith('hybrid')) return 'hybrid';
  return s;
}

export function makeModel(s: string): { make: string; model: string | null; index: number } | null {
  const f = fold(s);
  const key = findMake(f);
  if (!key) return null;
  const info = MAKES[key];
  const makeName = info.name;
  const re = new RegExp(`(^|[^a-z])${key}([^a-z]|$)`);
  let idx = f.search(re);
  let after = '';
  if (idx >= 0) {
    idx += f[idx] === key[0] ? 0 : 1;
    after = f.slice(idx + key.length);
  } else {
    // značka dovozená z modelu
    const model = Object.entries(MODEL_TO_MAKE).find(([m, k]) => k === key && new RegExp(`(^|[^a-z])${m}([^a-z]|$)`).test(f));
    idx = model ? f.indexOf(model[0]) : 0;
    after = ' ' + f.slice(idx);
  }
  const allModels = [...info.models, ...(key === 'vw' ? MAKES.volkswagen.models : []), ...(key === 'huyndai' ? MAKES.hyundai.models : []), ...(key === 'range rover' ? ['sport', 'evoque', 'velar'] : [])];
  const tokens = after.replace(/\s[-–]\s|^[-–]/g, ' ').replace(/[–,:(\/]/g, ' ').trim().split(/\s+/).filter((t) => !['zn.', 'zn', 'benz', 'tov.', 'tovarni', 'znacky'].includes(t));
  let model: string | null = null;
  if (tokens.length) {
    const t0 = tokens[0].replace(/[^a-z0-9.\-']/g, '');
    const hit = allModels.find((m) => m === t0 || m === `${t0} ${tokens[1] ?? ''}`.trim());
    if (hit) model = pretty(hit === 'oktavia' || hit === 'octavi' ? 'octavia' : hit);
    else if (t0 && !/^(rz|r\.?v\.?|vin|\d{3,4}|ccm|cm3|kw)$/.test(t0)) model = pretty(t0);
  }
  return { make: makeName, model, index: Math.max(0, idx) };
}

function pretty(s: string): string {
  if (/^[a-z]{1,3}\d|^\d|^[a-z]{1,2}$|-/.test(s)) return s.toUpperCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
