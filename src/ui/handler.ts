import type { Db } from '../db/types.js';
import { handleApi } from './api.js';
import { handleLogin, isLoggedIn, logout } from './auth.js';
import type { Assessor } from '../core/assess.js';

const SECURITY_HEADERS: Record<string, string> = {
  // fotky se načítají přímo z webu zdroje, proto img-src https:
  'content-security-policy': "default-src 'self'; img-src 'self' https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'cache-control': 'no-store',
};

const LOGIN_HTML = (error: boolean) => `<!doctype html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Hlídač dražeb</title><style>
:root{--bg:#f6f7f9;--panel:#fff;--text:#16191d;--muted:#5d6670;--line:#e3e6ea;--accent:#1f5fbf;--bad:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#111418;--panel:#1a1e24;--text:#e8ebef;--muted:#9aa3ad;--line:#2b313a;--accent:#7aa7ff;--bad:#ff8a80}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:16px}
form{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:24px;width:100%;max-width:340px;display:grid;gap:12px}
h1{font-size:20px;margin:0}input,button{font:inherit;padding:9px 11px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--text)}
button{background:var(--accent);border-color:var(--accent);color:#fff;cursor:pointer}p{margin:0;color:var(--muted);font-size:13px}.err{color:var(--bad)}
</style></head><body><form method="post" action="/login"><h1>Hlídač dražeb</h1>
${error ? '<p class="err">Špatné heslo.</p>' : '<p>Soukromý nástroj. Přihlas se heslem.</p>'}
<input type="password" name="password" autocomplete="current-password" placeholder="Heslo" autofocus required>
<button type="submit">Přihlásit</button></form></body></html>`;

function withHeaders(r: Response): Response {
  const out = new Response(r.body, r);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

/** Webová stránka: přehled, seznam aut, detail (FR11). Přístup jen s heslem. */
export async function handleUi(req: Request, opts: { db: () => Db; password: string | undefined; appHtml: string; assessor?: () => Assessor | null }): Promise<Response> {
  const url = new URL(req.url);
  if (!opts.password) return withHeaders(new Response('Stránka není nastavená: chybí heslo UI_PASSWORD.', { status: 503 }));
  if (url.pathname === '/login' && req.method === 'POST') return withHeaders(await handleLogin(req, opts.password));
  if (url.pathname === '/logout' && req.method === 'POST') return withHeaders(logout());
  const logged = await isLoggedIn(req, opts.password);
  if (url.pathname.startsWith('/api/')) {
    if (!logged) return withHeaders(Response.json({ error: 'nepřihlášen' }, { status: 401 }));
    // ochrana proti zápisu z cizí stránky: zápis jen s JSON tělem ze stejného původu
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) return withHeaders(Response.json({ error: 'cizí původ' }, { status: 403 }));
    }
    try {
      return withHeaders(await handleApi(req, opts.db(), opts.assessor));
    } catch (e) {
      return withHeaders(Response.json({ error: (e as Error).message }, { status: 500 }));
    }
  }
  if (url.pathname === '/' && req.method === 'GET') {
    const html = logged ? opts.appHtml : LOGIN_HTML(url.searchParams.has('chyba'));
    return withHeaders(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  }
  return withHeaders(new Response('Nenalezeno', { status: 404 }));
}
