import { Directory, File, Paths } from 'expo-file-system';

/** All stencil files live in <documents>/stencils/<id>/... so they survive app restarts. */
const root = () => {
  const dir = new Directory(Paths.document, 'stencils');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

/**
 * iOS gives the app a new data folder path (…/Application/<new id>/Documents)
 * after an update or reinstall, so file URIs saved by an older build point at
 * a folder that no longer exists. Re-point anything under …/Documents/ at
 * today's Documents folder. Keeps any `?v=` cache-buster.
 */
export function relocate(uri: string): string;
export function relocate(uri: string | null | undefined): string | null | undefined;
export function relocate(uri: string | null | undefined) {
  if (!uri || !uri.startsWith('file:')) return uri;
  const m = /\/Documents\/(.+)$/.exec(uri);
  if (!m) return uri;
  const docs = Paths.document.uri.endsWith('/') ? Paths.document.uri : `${Paths.document.uri}/`;
  return docs + m[1];
}

export const stencilDir = (id: string) => {
  const dir = new Directory(root(), id);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

export function writeBase64(id: string, name: string, base64: string): string {
  const dir = stencilDir(id);
  // Each save gets its own file name (clean-1734960000000.png). Rewriting the same file and
  // busting caches with ?v= left iOS showing the old picture after a Touch up save.
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  const file = new File(dir, `${base}-${Date.now()}${ext}`);
  if (file.exists) file.delete();
  file.create();
  file.write(base64, { encoding: 'base64' });
  for (const old of dir.list()) {
    if (old instanceof File && old.name !== file.name && isVersionOf(old.name, base, ext)) old.delete();
  }
  return file.uri;
}

/** "clean.png" and "clean-123.png" are versions of "clean.png"; "clean-bent.png" is not. */
export const isVersionOf = (fileName: string, base: string, ext: string) => {
  if (fileName === `${base}${ext}`) return true;
  if (!fileName.startsWith(`${base}-`) || !fileName.endsWith(ext)) return false;
  return /^\d+$/.test(fileName.slice(base.length + 1, fileName.length - ext.length));
};

export async function copyInto(id: string, name: string, fromUri: string): Promise<string> {
  const target = new File(stencilDir(id), name);
  if (target.exists) target.delete();
  new File(relocate(fromUri).split('?')[0]).copySync(target);
  return target.uri;
}

export async function readBase64(uri: string): Promise<string> {
  const bytes = await new File(relocate(uri).split('?')[0]).bytes();
  return bytesToBase64(bytes);
}

export function deleteStencilFiles(id: string) {
  const dir = new Directory(root(), id);
  if (dir.exists) dir.delete();
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return out;
}

/** JSON key/value storage for zustand persist, backed by a file in documents. */
export const fileStorage = {
  getItem: (name: string): string | null => {
    const f = new File(Paths.document, `${name}.json`);
    return f.exists ? f.textSync() : null;
  },
  setItem: (name: string, value: string) => {
    const f = new File(Paths.document, `${name}.json`);
    if (!f.exists) f.create();
    f.write(value);
  },
  removeItem: (name: string) => {
    const f = new File(Paths.document, `${name}.json`);
    if (f.exists) f.delete();
  },
};
