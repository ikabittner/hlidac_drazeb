import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const schemaPath = join(dirname(fileURLToPath(import.meta.url)), 'schema.sql');

export async function openSqlite(path: string): Promise<Db> {
  // node:sqlite je v Node 22 experimentální; varování nepotřebujeme vidět v každém běhu.
  const origEmit = process.emitWarning;
  process.emitWarning = ((w: string | Error, ...rest: unknown[]) => {
    if (String(w).includes('SQLite')) return;
    return (origEmit as (...a: unknown[]) => void).call(process, w, ...rest);
  }) as typeof process.emitWarning;
  const { DatabaseSync } = await import('node:sqlite');
  process.emitWarning = origEmit;

  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const wrap: Db = {
    async run(sql, params = []) {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
    },
    async get(sql, params = []) {
      return db.prepare(sql).get(...params) as never;
    },
    async all(sql, params = []) {
      return db.prepare(sql).all(...params) as never;
    },
    async exec(sql) {
      db.exec(sql);
    },
    async close() {
      db.close();
    },
  };
  await wrap.exec(readFileSync(schemaPath, 'utf8'));
  return wrap;
}
