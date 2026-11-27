import { config } from '../config.js';
import { randomPause } from '../util/text.js';

/**
 * Prohlížeč bez okna. Rozhraní je úzké, aby šlo později podložit
 * Cloudflare Browser Rendering (@cloudflare/playwright).
 */
export interface PageBrowser {
  /** Otevře stránku a vrátí JSON odpovědi, které si stránka sama stáhla a které projdou filtrem. */
  captureJson(url: string, match: (responseUrl: string) => boolean): Promise<unknown[]>;
  close(): Promise<void>;
}

export interface HttpClient {
  getText(url: string): Promise<string>;
  getBytes(url: string): Promise<{ bytes: Uint8Array; contentType: string }>;
}

/** Pauza mezi požadavky na stejný web. */
export function politePause(): Promise<void> {
  return randomPause(config.pauseMinMs, config.pauseMaxMs);
}

/** Minimum z Playwright API, které potřebujeme. Splňuje ho Node Playwright i @cloudflare/playwright. */
interface PwResponse { url(): string; json(): Promise<unknown> }
interface PwPage {
  on(event: 'response', fn: (r: PwResponse) => void): unknown;
  goto(url: string, opts: { waitUntil: 'networkidle'; timeout: number }): Promise<unknown>;
  close(): Promise<void>;
}
interface PwRoute { request(): { resourceType(): string }; abort(): Promise<void>; continue(): Promise<void> }
export interface PwContext {
  newPage(): Promise<PwPage>;
  route(pattern: string, fn: (route: PwRoute) => unknown): Promise<void>;
}

/** Postaví PageBrowser nad kontextem Playwrightu (Node i Cloudflare). */
export async function pageBrowserFromContext(context: PwContext, close: () => Promise<void>): Promise<PageBrowser> {
  // fotky a písma nepotřebujeme, šetří přenos i čas
  await context.route('**/*', (route) => {
    const t = route.request().resourceType();
    return t === 'image' || t === 'font' || t === 'media' ? route.abort() : route.continue();
  });
  return {
    async captureJson(url, match) {
      const page = await context.newPage();
      const pending: Promise<unknown>[] = [];
      page.on('response', (r) => {
        if (!match(r.url())) return;
        pending.push(r.json().catch(() => undefined));
      });
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 90_000 });
        const out = await Promise.all(pending);
        return out.filter((x) => x !== undefined);
      } finally {
        await page.close();
      }
    },
    close,
  };
}

export function fetchHttp(): HttpClient {
  const headers = { 'user-agent': config.userAgent, 'accept-language': 'cs' };
  return {
    async getText(url) {
      const r = await fetch(url, { headers, redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status} pro ${url}`);
      return r.text();
    },
    async getBytes(url) {
      const r = await fetch(url, { headers, redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status} pro ${url}`);
      return { bytes: new Uint8Array(await r.arrayBuffer()), contentType: r.headers.get('content-type') ?? '' };
    },
  };
}
