/**
 * Where clean stencil files live until the artist unlocks them.
 * Local disk (a persistent volume) for launch; an S3/R2 bucket can replace this later.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { config } from './config.js';

const safe = (id: string) => {
  if (!/^[a-z]+_[a-z0-9]+$/i.test(id)) throw new Error('bad id');
  return id;
};
/** App-made stencil ids (lowercase letters, digits, underscore). */
export const validLibraryId = (id: string) => /^[a-z0-9_]{4,64}$/i.test(id);
/** File names the app saves: preview.png, clean.png, source.jpg, skin-123.jpg ... */
export const validLibraryName = (name: string) => /^[a-z0-9_-]{1,48}\.(png|jpg|jpeg)$/i.test(name);
const safeLib = (id: string) => {
  if (!validLibraryId(id)) throw new Error('bad id');
  return id;
};
const safeName = (name: string) => {
  if (!validLibraryName(name)) throw new Error('bad name');
  return name;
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
  async remove(userId: string, id: string) {
    await rm(path(userId, id), { force: true });
  },
  /** Moves a stencil's clean file to another account. */
  async move(fromUserId: string, toUserId: string, id: string) {
    await mkdir(join(config.storageDir, safe(toUserId)), { recursive: true });
    await rename(path(fromUserId, id), path(toUserId, id));
  },
  /** Library backup files: <user>/lib/<stencil id>/<name>. */
  async putLibraryFile(userId: string, stencilId: string, name: string, bytes: Buffer) {
    const dir = join(config.storageDir, safe(userId), 'lib', safeLib(stencilId));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, safeName(name)), bytes);
  },
  async getLibraryFile(userId: string, stencilId: string, name: string): Promise<Buffer | null> {
    try {
      return await readFile(join(config.storageDir, safe(userId), 'lib', safeLib(stencilId), safeName(name)));
    } catch {
      return null;
    }
  },
  async deleteLibraryStencil(userId: string, stencilId: string) {
    await rm(join(config.storageDir, safe(userId), 'lib', safeLib(stencilId)), { recursive: true, force: true });
  },
  async deleteUser(userId: string) {
    await rm(join(config.storageDir, safe(userId)), { recursive: true, force: true });
  },
};
