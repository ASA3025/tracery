/**
 * Where clean stencil files live until the artist unlocks them.
 * Local disk (a persistent volume) for launch; an S3/R2 bucket can replace this later.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { config } from './config.js';

const safe = (id: string) => {
  if (!/^[a-z]+_[a-z0-9]+$/i.test(id)) throw new Error('bad id');
  return id;
};
const path = (userId: string, id: string) => join(config.storageDir, safe(userId), `${safe(id)}.png`);

export const storage = {
  async put(userId: string, id: string, png: Buffer) {
    await mkdir(join(config.storageDir, safe(userId)), { recursive: true });
    await writeFile(path(userId, id), png);
  },
  async get(userId: string, id: string): Promise<Buffer | null> {
    try {
      return await readFile(path(userId, id));
    } catch {
      return null;
    }
  },
  async deleteUser(userId: string) {
    await rm(join(config.storageDir, safe(userId)), { recursive: true, force: true });
  },
};
