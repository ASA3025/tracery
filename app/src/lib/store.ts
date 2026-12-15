import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { config } from './config';
import { deleteStencilFiles, fileStorage } from './files';
import type { Account, Settings, Stencil } from './types';

type State = {
  hydrated: boolean;
  onboarded: boolean;
  account: Account;
  settings: Settings;
  stencils: Stencil[];
  setOnboarded: (v: boolean) => void;
  updateAccount: (patch: Partial<Account>) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  addStencil: (s: Stencil) => void;
  updateStencil: (id: string, patch: Partial<Stencil>) => void;
  removeStencil: (id: string) => void;
  signOut: () => void;
};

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
  mirror: true,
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
      setOnboarded: (onboarded) => set({ onboarded }),
      updateAccount: (patch) => set({ account: { ...get().account, ...patch } }),
      updateSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),
      addStencil: (s) => set({ stencils: [s, ...get().stencils] }),
      updateStencil: (id, patch) =>
        set({ stencils: get().stencils.map((s) => (s.id === id ? { ...s, ...patch } : s)) }),
      removeStencil: (id) => {
        deleteStencilFiles(id);
        set({ stencils: get().stencils.filter((s) => s.id !== id) });
      },
      signOut: () => set({ account: emptyAccount, onboarded: false }),
    }),
    {
      name: 'tracery-state',
      version: 1,
      storage: createJSONStorage(() => fileStorage),
      partialize: ({ onboarded, account, settings, stencils }) => ({ onboarded, account, settings, stencils }),
      // New settings get their defaults when an older save is loaded.
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<State>;
        return { ...current, ...s, settings: { ...current.settings, ...(s.settings ?? {}) } };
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
