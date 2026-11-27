import { join } from 'node:path';

export const config = {
  dbPath: process.env.HD_DB ?? join(process.cwd(), 'data', 'hlidac.sqlite'),
  storageDir: process.env.HD_STORAGE ?? join(process.cwd(), 'data', 'files'),
  /** Pauza mezi stránkami v ms (náhodně v rozsahu min–max). */
  pauseMinMs: Number(process.env.HD_PAUSE_MIN_MS ?? 2500),
  pauseMaxMs: Number(process.env.HD_PAUSE_MAX_MS ?? 6000),
  /** Kolik stránek seznamu archivu projít za jeden běh doplňování historie. */
  backfillPagesPerRun: Number(process.env.HD_BACKFILL_PAGES ?? 8),
  /** Kolik detailů archivu stáhnout za jeden běh doplňování historie. */
  backfillDetailsPerRun: Number(process.env.HD_BACKFILL_DETAILS ?? 150),
  /** Kolik detailů stáhnout za denní běh (první běh jich má hodně, další jen nové a skončené). */
  dailyDetailLimit: Number(process.env.HD_DAILY_DETAILS ?? 200),
  /** Ukládat fotky jen u aut v aktuálních aukcích (archiv bez fotek). */
  savePhotos: (process.env.HD_SAVE_PHOTOS ?? '1') === '1',
  maxPhotos: Number(process.env.HD_MAX_PHOTOS ?? 10),
  userAgent:
    process.env.HD_USER_AGENT ??
    'HlidacDrazeb/0.1 (soukrome pouziti, 1x denne)',
};
