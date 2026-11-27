/**
 * Nastavení z proměnných prostředí. Čte se při každém přístupu, protože
 * v Cloudflare Workeru se proměnné objeví až při spuštění handleru.
 */
const env = (k: string): string | undefined => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[k];
const num = (k: string, d: number) => Number(env(k) ?? d);
const cwd = () => (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

export const config = {
  get dbPath() { return env('HD_DB') ?? `${cwd()}/data/hlidac.sqlite`; },
  get storageDir() { return env('HD_STORAGE') ?? `${cwd()}/data/files`; },
  /** Pauza mezi stránkami v ms (náhodně v rozsahu min–max). */
  get pauseMinMs() { return num('HD_PAUSE_MIN_MS', 2500); },
  get pauseMaxMs() { return num('HD_PAUSE_MAX_MS', 6000); },
  /** Kolik stránek seznamu archivu projít za jeden běh doplňování historie. */
  get backfillPagesPerRun() { return num('HD_BACKFILL_PAGES', 8); },
  /** Kolik detailů archivu stáhnout za jeden běh doplňování historie. */
  get backfillDetailsPerRun() { return num('HD_BACKFILL_DETAILS', 150); },
  /** Kolik detailů stáhnout za denní běh (první běh jich má hodně, další jen nové a skončené). */
  get dailyDetailLimit() { return num('HD_DAILY_DETAILS', 200); },
  /** Ukládat fotky jen u aut v aktuálních aukcích (archiv bez fotek). */
  get savePhotos() { return (env('HD_SAVE_PHOTOS') ?? '1') === '1'; },
  get maxPhotos() { return num('HD_MAX_PHOTOS', 10); },
  get userAgent() { return env('HD_USER_AGENT') ?? 'HlidacDrazeb/0.1 (soukrome pouziti, 1x denne)'; },
};
