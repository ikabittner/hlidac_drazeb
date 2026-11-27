/**
 * Přihlášení heslem. Heslo je v secretu UI_PASSWORD, cookie nese HMAC
 * odvozený z hesla, takže změna hesla odhlásí všechna zařízení.
 */
const COOKIE = 'hd_session';
const enc = new TextEncoder();

async function sign(password: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode('hlidac-drazeb-session-v1'));
  return btoa(String.fromCharCode(...new Uint8Array(mac))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function isLoggedIn(req: Request, password: string | undefined): Promise<boolean> {
  if (!password) return false;
  const m = (req.headers.get('cookie') ?? '').match(new RegExp(`${COOKIE}=([^;]+)`));
  return Boolean(m && timingSafeEqual(m[1], await sign(password)));
}

export async function handleLogin(req: Request, password: string | undefined): Promise<Response> {
  const form = await req.formData();
  const given = String(form.get('password') ?? '');
  if (!password || !timingSafeEqual(given, password)) {
    return new Response(null, { status: 303, headers: { location: '/?chyba=1' } });
  }
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return new Response(null, {
    status: 303,
    headers: { location: '/', 'set-cookie': `${COOKIE}=${await sign(password)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${60 * 60 * 24 * 90}${secure}` },
  });
}

export function logout(): Response {
  return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0` } });
}
