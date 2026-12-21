import { Skia, type SkImage } from '@shopify/react-native-skia';
import { File } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { relocate } from './files';

/**
 * Loads a stencil file from this phone into Skia.
 *
 * Our file URIs carry a `?v=<time>` cache-buster. Skia's own `useImage` hands
 * the whole string to iOS, which can't open a file URL with a query, so the
 * picture silently never loaded (Touch up and Skin preview showed nothing).
 * Reading the bytes ourselves, without the query, always works.
 */
export function useLocalImage(uri: string | null | undefined): SkImage | null {
  // Remember which file the loaded image came from, so a stale one is never shown.
  const [loaded, setLoaded] = useState<{ uri: string; image: SkImage | null } | null>(null);
  useEffect(() => {
    let live = true;
    if (!uri) return;
    (async () => {
      try {
        const path = relocate(uri).split('?')[0];
        const bytes = path.startsWith('file:') ? await new File(path).bytes() : new Uint8Array(await (await fetch(uri)).arrayBuffer());
        const img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes));
        if (live) setLoaded({ uri, image: img });
      } catch (e) {
        console.warn('Could not load image', uri, e);
      }
    })();
    return () => {
      live = false;
    };
  }, [uri]);
  return loaded && loaded.uri === uri ? loaded.image : null;
}
