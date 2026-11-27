import { pageBrowserFromContext, type PageBrowser, type PwContext } from './browser.js';

/** Lokální Chromium přes Playwright (varianta B a vývoj). */
export async function launchPlaywright(): Promise<PageBrowser> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  return pageBrowserFromContext(context as unknown as PwContext, () => browser.close());
}
