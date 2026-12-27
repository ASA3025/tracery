import { Image, type ImageRef } from 'expo-image';
import { useEffect, useState } from 'react';

import { colors } from './theme';
import type { Stencil } from './types';

/**
 * Pictures decoded ahead of time. Given a file, expo-image reads and decodes it only once the view is on
 * screen, which leaves the stencil paper blank at first. Decoding before the screen opens means the
 * stencil is there from the first frame.
 */
type Entry = { promise: Promise<ImageRef | null>; ref: ImageRef | null };
const cache = new Map<string, Entry>();
/** Two stencils' worth (photo + lines). Decoded pictures are several MB each. */
const KEEP = 4;
/** Sharp on the biggest phones without holding the full 2048 px picture. */
const MAX_SIDE = 1600;

const keyOf = (uri: string, tint?: string) => `${tint ?? ''}|${uri}`;

function decode(uri: string, tint?: string): Entry {
  const key = keyOf(uri, tint);
  const hit = cache.get(key);
  if (hit) {
    // Most recently used last.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const entry: Entry = { ref: null, promise: Promise.resolve(null) };
  entry.promise = Image.loadAsync({ uri }, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE, tintColor: tint }).then(
    (ref) => (entry.ref = ref),
    () => {
      cache.delete(key);
      return null;
    },
  );
  cache.set(key, entry);
  // Views hold on to what they show, so dropping an old entry never blanks a picture.
  for (const old of cache.keys()) {
    if (cache.size <= KEEP) break;
    cache.delete(old);
  }
  return entry;
}

/** Gets a stencil's pictures ready for its screen. Resolves when they are, or after `maxWaitMs`. */
export function prepareStencil(s: Stencil, maxWaitMs = 1500): Promise<void> {
  const jobs = [decode(s.cleanUri ?? s.previewUri, colors.line).promise];
  if (!s.lettering) jobs.push(decode(s.sourceUri).promise);
  return Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, maxWaitMs))]).then(() => undefined);
}

/** The decoded picture: at once if it was prepared, `null` while it loads, `'failed'` if it can't be decoded. */
export function useDecoded(uri: string, tint?: string): ImageRef | 'failed' | null {
  const [loaded, setLoaded] = useState<{ uri: string; image: ImageRef | 'failed' } | null>(null);
  useEffect(() => {
    let live = true;
    void decode(uri, tint).promise.then((ref) => {
      if (live) setLoaded((cur) => (cur?.uri === uri && cur.image === ref ? cur : { uri, image: ref ?? 'failed' }));
    });
    return () => {
      live = false;
    };
  }, [uri, tint]);
  return loaded?.uri === uri ? loaded.image : (cache.get(keyOf(uri, tint))?.ref ?? null);
}
