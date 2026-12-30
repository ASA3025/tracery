import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { config } from './config';
import { deleteStencilFiles, fileStorage, relocate } from './files';
import { newId } from './id';
import { isSameAccount } from './owner';
import { STENCIL_FILE_FIELDS, type Account, type Collection, type PendingJob, type Settings, type Stencil } from './types';

/** The stencil with its file URIs pointed at this install's Documents folder. */
function relocateStencil(st: Stencil): Stencil {
  const out = { ...st } as Stencil;
  for (const f of STENCIL_FILE_FIELDS) if (out[f]) (out as Record<string, unknown>)[f] = relocate(out[f]);
  if (out.syncedFiles) {
    const synced = { ...out.syncedFiles };
    for (const f of STENCIL_FILE_FIELDS) if (synced[f]) synced[f] = relocate(synced[f]);
    out.syncedFiles = synced;
  }
  return out;
}

type State = {
  hydrated: boolean;
  onboarded: boolean;
  account: Account;
  settings: Settings;
  stencils: Stencil[];
  collections: Collection[];
  /** Backed-up stencils deleted on this phone, still to be deleted from the backup. */
  deletedIds: string[];
  collectionsRev: number;
  collectionsSyncedRev: number;
  collectionsRemoteAt: number;
  /** Account whose backup this phone's library was last synced with. */
  libraryOwner: string | null;
  /** AI stencils asked for but not yet received (the artist may have left the app mid-way). */
  pendingJobs: PendingJob[];
  addPendingJob: (job: PendingJob) => void;
  removePendingJob: (requestId: string) => void;
  addCollection: (name: string) => string;
  renameCollection: (id: string, name: string) => void;
  deleteCollection: (id: string) => void;
  toggleInCollection: (stencilId: string, collectionId: string) => void;
  setOnboarded: (v: boolean) => void;
  updateAccount: (patch: Partial<Account>) => void;
  /**
   * An answer from the server about an account. Ignored if the artist has signed out or switched account
   * since asking, so one account's count never shows under another.
   */
  refreshAccount: (fresh: Partial<Account>) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  addStencil: (s: Stencil) => void;
  updateStencil: (id: string, patch: Partial<Stencil>) => void;
  removeStencil: (id: string) => void;
  signOut: () => void;
  /** Sync only: record what was backed up, without counting it as a change. */
  markSynced: (id: string, patch: Pick<Stencil, 'syncedRev' | 'syncedFiles' | 'remoteUpdatedAt'>) => void;
  /** Sync only: add or replace a stencil restored from the backup. */
  importStencil: (s: Stencil) => void;
  /** Sync only: drop a stencil deleted on another phone (no tombstone). */
  dropStencil: (id: string) => void;
  forgetDeleted: (id: string) => void;
  setCollectionsFromBackup: (collections: Collection[], remoteAt: number) => void;
  markCollectionsSynced: (rev: number, remoteAt: number) => void;
  setLibraryOwner: (userId: string | null) => void;
  /** Removes every stencil and collection from this phone (after signing out). */
  clearLibrary: () => void;
};

const bump = (s: Stencil): Stencil => ({ ...s, rev: (s.rev ?? 1) + 1 });

export const emptyAccount: Account = {
  userId: null,
  token: null,
  artistName: null,
  studio: null,
  signedInWith: null,
  plan: null,
  creditsLeft: 0,
  creditsTotal: 0,
  freeLeft: config.freeAiStencils,
  resetsAt: null,
  renewsAt: null,
};

export const defaultSettings: Settings = {
  defaultStyle: 'outline',
  defaultWeight: 'Medium',
  portraitAuto: true,
  units: 'cm',
  paper: 'A4',
  notifications: true,
  ink: 'black',
  printer: 'thermal',
};

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      hydrated: false,
      onboarded: false,
      account: emptyAccount,
      settings: defaultSettings,
      stencils: [],
      collections: [],
      deletedIds: [],
      collectionsRev: 0,
      collectionsSyncedRev: 0,
      collectionsRemoteAt: 0,
      libraryOwner: null,
      addCollection: (name) => {
        const id = newId();
        set({ collections: [...get().collections, { id, name: name.trim() }], collectionsRev: get().collectionsRev + 1 });
        return id;
      },
      renameCollection: (id, name) =>
        set({ collections: get().collections.map((c) => (c.id === id ? { ...c, name: name.trim() } : c)), collectionsRev: get().collectionsRev + 1 }),
      deleteCollection: (id) =>
        set({
          collections: get().collections.filter((c) => c.id !== id),
          collectionsRev: get().collectionsRev + 1,
          stencils: get().stencils.map((s) => (s.collections?.includes(id) ? bump({ ...s, collections: s.collections.filter((c) => c !== id) }) : s)),
        }),
      toggleInCollection: (stencilId, collectionId) =>
        set({
          stencils: get().stencils.map((s) => {
            if (s.id !== stencilId) return s;
            const cur = s.collections ?? [];
            return bump({ ...s, collections: cur.includes(collectionId) ? cur.filter((c) => c !== collectionId) : [...cur, collectionId] });
          }),
        }),
      setOnboarded: (onboarded) => set({ onboarded }),
      updateAccount: (patch) => set({ account: { ...get().account, ...patch } }),
      refreshAccount: (fresh) => {
        if (isSameAccount(get().account, fresh)) get().updateAccount(fresh);
      },
      updateSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),
      pendingJobs: [],
      addPendingJob: (job) => set({ pendingJobs: [...get().pendingJobs.filter((j) => j.requestId !== job.requestId), job] }),
      removePendingJob: (requestId) => set({ pendingJobs: get().pendingJobs.filter((j) => j.requestId !== requestId) }),
      addStencil: (s) => set({ stencils: [{ ...s, rev: 1, syncedRev: undefined, syncedFiles: undefined, remoteUpdatedAt: undefined }, ...get().stencils] }),
      updateStencil: (id, patch) =>
        set({ stencils: get().stencils.map((s) => (s.id === id ? bump({ ...s, ...patch }) : s)) }),
      removeStencil: (id) => {
        const gone = get().stencils.find((s) => s.id === id);
        deleteStencilFiles(id);
        set({
          stencils: get().stencils.filter((s) => s.id !== id),
          // Only stencils that reached the backup need deleting there.
          deletedIds: gone?.syncedRev !== undefined ? [...get().deletedIds, id] : get().deletedIds,
        });
      },
      signOut: () => set({ account: emptyAccount, onboarded: false }),
      markSynced: (id, patch) => set({ stencils: get().stencils.map((s) => (s.id === id ? { ...s, ...patch } : s)) }),
      importStencil: (stencil) => {
        const rest = get().stencils.filter((s) => s.id !== stencil.id);
        // Newest first, like the rest of the library.
        set({ stencils: [...rest, stencil].sort((a, b) => b.createdAt - a.createdAt) });
      },
      dropStencil: (id) => {
        deleteStencilFiles(id);
        set({ stencils: get().stencils.filter((s) => s.id !== id) });
      },
      forgetDeleted: (id) => set({ deletedIds: get().deletedIds.filter((d) => d !== id) }),
      setCollectionsFromBackup: (collections, remoteAt) =>
        set({ collections, collectionsRemoteAt: remoteAt, collectionsSyncedRev: get().collectionsRev }),
      markCollectionsSynced: (rev, remoteAt) => set({ collectionsSyncedRev: rev, collectionsRemoteAt: remoteAt }),
      setLibraryOwner: (libraryOwner) => set({ libraryOwner }),
      clearLibrary: () => {
        get().stencils.forEach((s) => deleteStencilFiles(s.id));
        set({ stencils: [], collections: [], deletedIds: [], collectionsRev: 0, collectionsSyncedRev: 0, collectionsRemoteAt: 0, libraryOwner: null, pendingJobs: [] });
      },
    }),
    {
      name: 'tracery-state',
      version: 1,
      storage: createJSONStorage(() => fileStorage),
      partialize: ({ onboarded, account, settings, stencils, collections, deletedIds, collectionsRev, collectionsSyncedRev, collectionsRemoteAt, libraryOwner, pendingJobs }) => ({
        onboarded,
        account,
        settings,
        stencils,
        collections,
        deletedIds,
        collectionsRev,
        collectionsSyncedRev,
        collectionsRemoteAt,
        libraryOwner,
        pendingJobs,
      }),
      // New settings get their defaults when an older save is loaded.
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<State>;
        // After an app update iOS moves the app's folder: point saved files at the new one.
        const stencils = s.stencils?.map(relocateStencil);
        const pendingJobs = s.pendingJobs?.map((j) => ({ ...j, opts: { ...j.opts, photoUri: relocate(j.opts.photoUri) } }));
        return { ...current, ...s, ...(stencils ? { stencils } : {}), ...(pendingJobs ? { pendingJobs } : {}), settings: { ...current.settings, ...(s.settings ?? {}) } };
      },
    },
  ),
);

// The file storage is synchronous, so the saved state loads while `create()` is still
// running, before `useStore` exists. Mark the store hydrated once it is defined instead of
// from onRehydrateStorage (that threw, left `hydrated` false and kept the splash up forever).
const markHydrated = () => useStore.setState({ hydrated: true });
if (useStore.persist.hasHydrated()) markHydrated();
else {
  useStore.persist.onFinishHydration(markHydrated);
  // If reading the save fails, start with defaults rather than hang on the splash screen.
  setTimeout(markHydrated, 3000);
}

export const useStencil = (id: string | undefined) =>
  useStore((s) => s.stencils.find((x) => x.id === id));

/** Is the user paying (any plan)? Paying users get clean files straight away. */
export const isSubscribed = (a: Account) => a.plan !== null;

/** How many AI stencils the user can still make right now. */
export const aiStencilsLeft = (a: Account) => (isSubscribed(a) ? a.creditsLeft : a.freeLeft);
