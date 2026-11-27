import type { Db } from './types.js';

/** Minimum z rozhraní Cloudflare D1, které potřebujeme. */
interface D1Like {
  prepare(sql: string): {
    bind(...v: unknown[]): {
      run(): Promise<{ meta: { changes?: number; last_row_id?: number } }>;
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
    };
  };
  exec(sql: string): Promise<unknown>;
}

/** Adaptér Cloudflare D1 na rozhraní Db. Schéma se nahrává přes wrangler (npm run cf:schema). */
export function d1Db(d1: D1Like): Db {
  return {
    async run(sql, params = []) {
      const r = await d1.prepare(sql).bind(...params).run();
      return { changes: Number(r.meta.changes ?? 0), lastId: Number(r.meta.last_row_id ?? 0) };
    },
    async get(sql, params = []) {
      return ((await d1.prepare(sql).bind(...params).first()) ?? undefined) as never;
    },
    async all(sql, params = []) {
      return (await d1.prepare(sql).bind(...params).all()).results as never;
    },
    async exec(sql) {
      await d1.exec(sql);
    },
    async close() {},
  };
}
