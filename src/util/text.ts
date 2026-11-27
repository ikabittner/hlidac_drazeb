/** Převede české číslo „84 000,00 Kč“ na celé koruny. */
export function parseCzk(s: string | null | undefined): number | null {
  if (s == null) return null;
  const m = String(s).replace(/[\s  ]/g, '').match(/-?\d+(?:,\d+)?/);
  if (!m) return null;
  return Math.round(Number(m[0].replace(',', '.')));
}

/** „27.11.2026 9:48“ → „2026-11-27T09:48:00“ (místní čas SEČ/SELČ, bez zóny). */
export function parseCzDateTime(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = s.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const [, d, mo, y, h = '0', mi = '0'] = m;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${h.padStart(2, '0')}:${mi}:00`;
}

export function normalizeSpace(s: string): string {
  return s.replace(/[  ]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

/**
 * Odstraní z textu e-maily a telefonní čísla. Jména kontaktních osob jsou
 * v samostatném bloku „Kontaktní údaje“, který se neukládá vůbec.
 */
export function redactContacts(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[e-mail]')
    // číslo nesmí navazovat na písmeno nebo číslici (VIN končí devíti číslicemi)
    .replace(/(?:\+420[\s\u00a0]?)?(?<![\p{L}\d/-])[2-9]\d{2}[\s\u00a0]?\d{3}[\s\u00a0]?\d{3}(?![\p{L}\d/])/gu, '[telefon]');
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function randomPause(min: number, max: number): Promise<void> {
  return sleep(min + Math.random() * Math.max(0, max - min));
}

/** Odstraní diakritiku a převede na malá písmena, pro porovnávání klíčových slov. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Místní pražský čas „2026-11-27T09:48:00“ → UTC ISO „2026-11-27T08:48:00.000Z“. */
export function pragueToUtc(local: string | null): string | null {
  if (!local) return null;
  const asUtc = new Date(`${local}Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Prague', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  // posun zóny v daný okamžik (zimní/letní čas)
  const p = Object.fromEntries(fmt.formatToParts(asUtc).map((x) => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offset = shown - asUtc.getTime();
  return new Date(asUtc.getTime() - offset).toISOString();
}

/** UTC čas bez zóny „2026-11-27T08:48:01.45“ → ISO se „Z“. */
export function utcNaiveToIso(s: string | null): string | null {
  if (!s) return null;
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
