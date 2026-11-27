import type { PageBrowser } from '../browser.js';
import { UZSVM_BASE } from './detail.js';

/** Položka seznamu aukcí tak, jak ji vrací stránka ÚZSVM. */
export interface UzsvmListItem {
  Id: number;
  Name: string;
  Description: string | null;
  CategoryName: string;
  Price: string | null;
  NoPrice: boolean;
  AuctionStatus: number;
  MinimalIncrement: string | null;
  Organization: { u04Id: number; u04Name: string } | null;
  UpdatedDate: string;
  StatusName: string;
  DistrictName: string | null;
  StartDate: string | null;
  EndDate: string | null;
  NbrOfBids: number;
  ImageId: string | null;
}

export interface UzsvmListPage {
  pageCount: number;
  /** Počet položek v kategorii vozidel, jak ho uvádí web (pro kontrolu úplnosti). */
  categoryCount: number | null;
  auctions: UzsvmListItem[];
}

export type UzsvmListType = 'all' | 'prepared' | 'active' | 'closed' | 'canceled';

export const UZSVM_CATEGORY_VEHICLES = 39;

export function uzsvmListUrl(listType: UzsvmListType, page: number, pageSize = 100): string {
  const q = new URLSearchParams({ ListType: listType, CategoryId: String(UZSVM_CATEGORY_VEHICLES), PageSize: String(pageSize), Page: String(page) });
  return `${UZSVM_BASE}/Home/Auctions?${q}`;
}

/**
 * Otevře stránku seznamu v prohlížeči a přečte data, která si stránka sama
 * stáhla. Interní rozhraní nevoláme přímo (pravidlo z PRD).
 */
export async function loadUzsvmListPage(browser: PageBrowser, listType: UzsvmListType, page: number, pageSize = 100): Promise<UzsvmListPage> {
  const responses = await browser.captureJson(uzsvmListUrl(listType, page, pageSize), (url) => url.includes('/api/Property/AuctionList'));
  const body = responses.at(-1) as { PageCount?: number; Auctions?: UzsvmListItem[]; Categories?: CategoryNode[] } | undefined;
  if (!body || !Array.isArray(body.Auctions)) throw new Error(`ÚZSVM: stránka ${listType}/${page} nevrátila seznam aukcí`);
  return { pageCount: Number(body.PageCount ?? 0), categoryCount: findCategoryCount(body.Categories ?? [], UZSVM_CATEGORY_VEHICLES), auctions: body.Auctions };
}

interface CategoryNode {
  p02Id: number;
  FilteredCount?: number;
  Subcategories?: CategoryNode[] | null;
}

export function findCategoryCount(nodes: CategoryNode[], id: number): number | null {
  for (const n of nodes) {
    if (n.p02Id === id) return n.FilteredCount ?? null;
    const sub = findCategoryCount(n.Subcategories ?? [], id);
    if (sub != null) return sub;
  }
  return null;
}
