import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { api } from './api';
import { isDemoMode } from './config';
import { CHECK_EVERY_MS, connectionNote, FIRST_CHECK_MS, type JobStage, type Note } from './connection';

/** While a stencil is being made: a message when the internet is slow, `null` when all is well. */
export function useConnectionNote(requestId: string): Note | null {
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => {
    if (isDemoMode) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let start = Date.now();
    let previous: JobStage | null = null;
    let visit = 0;

    const check = async () => {
      const mine = visit;
      const asked = Date.now();
      const stage = await api.stencilStage(requestId).catch(() => null);
      // Left the app meanwhile: that answer says nothing about the internet.
      if (!live || mine !== visit) return;
      const now = Date.now();
      setNote(connectionNote({ stage, tookMs: now - asked, elapsedMs: now - start, previous }));
      previous = stage;
      timer = setTimeout(check, CHECK_EVERY_MS);
    };
    const begin = () => {
      visit++;
      clearTimeout(timer);
      start = Date.now();
      previous = null;
      timer = setTimeout(check, FIRST_CHECK_MS);
    };
    begin();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') begin();
      else if (st === 'background') {
        visit++;
        clearTimeout(timer);
      }
    });
    return () => {
      live = false;
      clearTimeout(timer);
      sub.remove();
    };
  }, [requestId]);
  return note;
}
