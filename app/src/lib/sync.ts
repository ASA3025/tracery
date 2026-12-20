/**
 * Library backup. Signed-in artists (Apple, Google or email) get every stencil, its files and
 * their collections copied to their account, so the library comes back on a new phone or after
 * signing out and in again. Guests keep their library on the phone only; it is uploaded the
 * first time they sign in.
 *
 * Each stencil carries a `rev` that goes up on every change; it's backed up when `rev` differs
 * from `syncedRev`. Files are only sent again when their uri changes (rewritten files get a new
 * `?v=`). Last writer wins: fine for one artist on one or two phones.
 */
import { AppState } from 'react-native';
import { File } from 'expo-file-system';

import { api, getAuthToken, type BackupStencil } from './api';
import { isDemoMode } from './config';
import { stencilDir } from './files';
import { useStore } from './store';
import { STENCIL_FILE_FIELDS, type Collection, type Stencil, type StencilFileField } from './types';

export const backupAvailable = () => {
  const a = useStore.getState().account;
  return !isDemoMode && Boolean(a.token && a.userId) && a.signedInWith !== null && a.signedInWith !== 'guest';
};

const isDirty = (s: Stencil) => s.syncedRev !== (s.rev ?? 1);

/** Stencils (and deletes) on this phone not yet in the backup. */
export function pendingBackup(): number {
  const st = useStore.getState();
  return st.stencils.filter(isDirty).length + st.deletedIds.length + (st.collectionsRev !== st.collectionsSyncedRev ? 1 : 0);
}

const fileName = (uri: string) => uri.split('?')[0].split('/').pop() ?? '';

/** What goes to the server: everything except phone paths and sync bookkeeping. */
function backupMeta(s: Stencil): Record<string, unknown> {
  const { rev: _r, syncedRev: _s, syncedFiles: _f, remoteUpdatedAt: _u, sourceUri: _1, previewUri: _2, cleanUri: _3, skinPhotoUri: _4, ...rest } = s;
  const files: Partial<Record<StencilFileField, string>> = {};
  for (const f of STENCIL_FILE_FIELDS) if (s[f]) files[f] = fileName(s[f]!);
  return { ...rest, files };
}

async function push(s: Stencil) {
  const rev = s.rev ?? 1;
  let { updatedAt, files: onServer } = await api.libraryPut(s.id, backupMeta(s));
  const synced: Partial<Record<StencilFileField, string>> = { ...(s.syncedFiles ?? {}) };
  for (const field of STENCIL_FILE_FIELDS) {
    const uri = s[field];
    if (!uri) continue;
    const name = fileName(uri);
    if (synced[field] === uri && onServer.includes(name)) continue;
    const file = new File(uri.split('?')[0]);
    if (!file.exists) continue;
    ({ updatedAt, files: onServer } = await api.libraryPutFile(s.id, name, await file.bytes()));
    synced[field] = uri;
  }
  useStore.getState().markSynced(s.id, { syncedRev: rev, syncedFiles: synced, remoteUpdatedAt: updatedAt });
}

/** Downloads a backed-up stencil onto this phone. Skipped until its files are all uploaded. */
async function pull(r: BackupStencil) {
  const meta = (r.meta ?? {}) as Partial<Stencil> & { files?: Partial<Record<StencilFileField, string>> };
  const names = meta.files ?? {};
  if (!names.previewUri || !names.sourceUri || !r.files.includes(names.previewUri) || !r.files.includes(names.sourceUri)) return;
  const token = getAuthToken();
  const uris: Partial<Record<StencilFileField, string>> = {};
  for (const field of STENCIL_FILE_FIELDS) {
    const name = names[field];
    if (!name || !r.files.includes(name)) continue;
    const dest = new File(stencilDir(r.id), name);
    await File.downloadFileAsync(api.libraryFileUrl(r.id, name), dest, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      idempotent: true,
    });
    uris[field] = `${dest.uri}?v=${r.updatedAt}`;
  }
  const { files: _files, ...rest } = meta;
  useStore.getState().importStencil({
    ...(rest as Stencil),
    id: r.id,
    sourceUri: uris.sourceUri!,
    previewUri: uris.previewUri!,
    cleanUri: uris.cleanUri ?? null,
    skinPhotoUri: uris.skinPhotoUri,
    rev: 0,
    syncedRev: 0,
    syncedFiles: uris,
    remoteUpdatedAt: r.updatedAt,
  });
}

async function syncCollections(remote: { list: Collection[]; updatedAt: number } | null, first: boolean) {
  const st = useStore.getState();
  const rev = st.collectionsRev;
  if (first) {
    // First sync for this account on this phone: keep both sides.
    const merged = [...(remote?.list ?? [])];
    for (const c of st.collections) if (!merged.some((m) => m.id === c.id)) merged.push(c);
    st.setCollectionsFromBackup(merged, remote?.updatedAt ?? 0);
    if (merged.length !== (remote?.list.length ?? 0)) {
      const { updatedAt } = await api.libraryCollections(merged);
      useStore.getState().markCollectionsSynced(useStore.getState().collectionsRev, updatedAt);
    }
  } else if (rev !== st.collectionsSyncedRev) {
    const { updatedAt } = await api.libraryCollections(st.collections);
    useStore.getState().markCollectionsSynced(rev, updatedAt);
  } else if (remote && remote.updatedAt > st.collectionsRemoteAt) {
    st.setCollectionsFromBackup(remote.list, remote.updatedAt);
  }
}

async function syncOnce() {
  if (!backupAvailable()) return;
  const owner = useStore.getState().account.userId!;
  const first = useStore.getState().libraryOwner !== owner;
  const remote = await api.library();

  const deletedHere = new Set(useStore.getState().deletedIds);
  for (const id of deletedHere) {
    await api.libraryDelete(id);
    useStore.getState().forgetDeleted(id);
  }

  for (const r of remote.stencils) {
    if (deletedHere.has(r.id)) continue;
    const st = useStore.getState();
    const local = st.stencils.find((s) => s.id === r.id);
    if (r.deleted) {
      // Deleted on another phone. A local edit made since wins and is backed up again.
      if (local && !isDirty(local)) st.dropStencil(local.id);
      continue;
    }
    if (local && (isDirty(local) || r.updatedAt <= (local.remoteUpdatedAt ?? 0))) continue;
    try {
      await pull(r);
    } catch {
      // One stencil failing to download shouldn't stop the rest; it's tried again next sync.
    }
  }

  for (const s of useStore.getState().stencils) if (isDirty(s)) await push(s);

  await syncCollections(remote.collections, first);
  useStore.getState().setLibraryOwner(owner);
}

let running: Promise<void> | null = null;
let again = false;

/** Backs up and restores the library. Safe to call often: runs one at a time. Throws on failure. */
export function syncLibrary(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

const quietly = () => void syncLibrary().catch(() => undefined);

let started = false;
/** Called once at launch: syncs now, after changes (a few seconds later), and when the app comes back. */
export function startLibrarySync() {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  quietly();
  useStore.subscribe((state, prev) => {
    if (!backupAvailable()) return;
    if (state.account.userId !== prev.account.userId || state.account.signedInWith !== prev.account.signedInWith) {
      // Just signed in: restore the library straight away.
      quietly();
      return;
    }
    const changed = state.stencils !== prev.stencils || state.collections !== prev.collections || state.deletedIds !== prev.deletedIds;
    if (!changed || pendingBackup() === 0) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(quietly, 3000);
  });
  AppState.addEventListener('change', (s) => {
    if (s === 'active') quietly();
  });
}
