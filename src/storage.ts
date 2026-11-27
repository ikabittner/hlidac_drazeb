import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { FileStore } from './files.js';

export type { FileStore } from './files.js';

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
