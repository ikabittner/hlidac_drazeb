export type Param = string | number | null;

/**
 * Minimální rozhraní nad databází. Je asynchronní, aby šlo stejné repo
 * použít s Cloudflare D1 (async) i s lokálním node:sqlite (sync).
 */
export interface Db {
  run(sql: string, params?: Param[]): Promise<{ changes: number; lastId: number }>;
  get<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}
