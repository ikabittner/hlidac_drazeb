import type { Db } from './db/types.js';

export interface Alert {
  subject: string;
  body: string;
}

/**
 * Pošle upozornění na webhook (HD_ALERT_WEBHOOK), pokud je nastavený.
 * Posílá se jen předmět a text, žádná data o autech. E-mail doplníme,
 * až bude rozhodnuto, kam ranní přehled posílat.
 */
export async function sendWebhookAlert(a: Alert, hook: string | undefined): Promise<void> {
  console.error(`UPOZORNĚNÍ: ${a.subject}\n${a.body}`);
  if (!hook) return;
  await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `${a.subject}\n${a.body}` }) }).catch((e) =>
    console.error('Webhook upozornění selhal:', (e as Error).message),
  );
}

/**
 * Kontrola zdraví sběru (FR10). Volá se na konci každého běhu i samostatně,
 * takže výpadek plánovače se projeví nejpozději při další kontrole.
 */
export async function checkHealth(db: Db, sourceIds: string[], maxAgeHours = 30): Promise<Alert[]> {
  const alerts: Alert[] = [];
  for (const s of sourceIds) {
    const last = await db.get<{ started_at: string; ok: number | null; items_seen: number; errors: string }>(
      `SELECT * FROM run WHERE source_id = ? AND kind = 'daily' ORDER BY id DESC LIMIT 1`, [s]);
    const lastOk = await db.get<{ started_at: string }>(
      `SELECT started_at FROM run WHERE source_id = ? AND kind = 'daily' AND ok = 1 AND items_seen > 0 ORDER BY id DESC LIMIT 1`, [s]);
    if (!last) {
      alerts.push({ subject: `Sběr ${s}: zatím žádný běh`, body: 'Denní sběr ještě neproběhl.' });
      continue;
    }
    if (last.ok === 0) alerts.push({ subject: `Sběr ${s} selhal`, body: `Běh ${last.started_at}: ${last.errors}` });
    else if (last.ok === 1 && last.items_seen === 0) alerts.push({ subject: `Sběr ${s} vrátil nula položek`, body: `Běh ${last.started_at}. Web možná změnil strukturu.` });
    const ageH = lastOk ? (Date.now() - Date.parse(lastOk.started_at)) / 3.6e6 : Infinity;
    if (ageH > maxAgeHours) alerts.push({ subject: `Sběr ${s}: ${lastOk ? `poslední úspěšný běh před ${Math.round(ageH)} h` : 'žádný úspěšný běh'}`, body: 'Zkontroluj plánovač a přístup k webu.' });
  }
  return alerts;
}
