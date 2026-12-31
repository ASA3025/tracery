/**
 * Requests can finish after the artist has signed out or switched account. These decide whether an answer
 * still belongs here. No React Native imports, so they can be tested in Node.
 */
import type { Account, PendingJob } from './types';

/** Is this answer about the account signed in now? */
export const isSameAccount = (now: Pick<Account, 'userId'>, fresh: Partial<Pick<Account, 'userId'>>) =>
  Boolean(fresh.userId) && fresh.userId === now.userId;

/** Is this stencil still wanted? Not once it's cancelled, or its account signed out (which clears the list). */
export const isWanted = (jobs: Pick<PendingJob, 'requestId' | 'cancelled'>[], requestId: string) =>
  jobs.some((j) => j.requestId === requestId && !j.cancelled);
