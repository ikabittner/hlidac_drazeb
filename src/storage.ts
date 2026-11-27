import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Úložiště souborů. Lokálně složka, v Cloudflare R2. */
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export function localStore(root: string): FileStore {
  return {
    async put(key, bytes) {
      const p = join(root, key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, bytes);
    },
    async delete(key) {
      await rm(join(root, key), { force: true });
    },
  };
}
