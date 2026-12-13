import { Directory, File, Paths } from 'expo-file-system';

/** All stencil files live in <documents>/stencils/<id>/... so they survive app restarts. */
const root = () => {
  const dir = new Directory(Paths.document, 'stencils');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

export const stencilDir = (id: string) => {
  const dir = new Directory(root(), id);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

export function writeBase64(id: string, name: string, base64: string): string {
  const file = new File(stencilDir(id), name);
  if (file.exists) file.delete();
  file.create();
  file.write(base64, { encoding: 'base64' });
  // Bust image caches when a file is rewritten (touch-up saves over the clean file).
  return `${file.uri}?v=${Date.now()}`;
}

export async function copyInto(id: string, name: string, fromUri: string): Promise<string> {
  const target = new File(stencilDir(id), name);
  if (target.exists) target.delete();
  new File(fromUri.split('?')[0]).copySync(target);
  return target.uri;
}

export async function readBase64(uri: string): Promise<string> {
  const bytes = await new File(uri.split('?')[0]).bytes();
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
