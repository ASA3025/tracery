/**
 * Works out what to tell the artist when a stencil is slow to arrive, so slow internet isn't mistaken
 * for a stuck app. Plain logic, no React Native imports, so it can be tested in Node.
 */

/** Where a stencil has got to: photo still uploading, being drawn, or finished and downloading. */
export type JobStage = 'sending' | 'drawing' | 'ready';

export type Probe = {
  /** `null`: the server couldn't be reached in time. */
  stage: JobStage | null;
  /** How long the server took to answer this small question. */
  tookMs: number;
  /** Time since the stencil was started (or since the artist came back to the app). */
  elapsedMs: number;
  /** What the check before this one said. */
  previous: JobStage | null;
};

/** When to check first, and how often after that. */
export const FIRST_CHECK_MS = 8000;
export const CHECK_EVERY_MS = 4000;
/** A small request normally takes well under a second, even on mobile data. */
const SLOW_ANSWER_MS = 3000;
/** Drawing usually takes 12 to 26 seconds. */
const LONG_DRAWING_MS = 45_000;

export type Note = { title: string; body: string };

export function connectionNote({ stage, tookMs, elapsedMs, previous }: Probe): Note | null {
  if (stage === null) {
    return { title: 'Slow or no internet', body: 'We’re having trouble reaching Tracery. We’ll keep trying. Wi-Fi or a stronger signal will help.' };
  }
  if (stage === 'sending' && elapsedMs >= FIRST_CHECK_MS) {
    return { title: 'Your internet is slow', body: 'Your photo is still sending. Wi-Fi or a stronger signal will speed it up.' };
  }
  // Finished on two checks in a row: the download is what's taking the time.
  if (stage === 'ready' && previous === 'ready') {
    return { title: 'Your internet is slow', body: 'Your stencil is finished and still downloading. It’s safe, and it will land in your Library.' };
  }
  if (tookMs >= SLOW_ANSWER_MS) {
    return { title: 'Your internet is slow', body: 'Your stencil is being drawn, but it may take longer to reach you.' };
  }
  if (stage === 'drawing' && elapsedMs >= LONG_DRAWING_MS) {
    return { title: 'Taking longer than usual', body: 'Your internet is fine. This one is just taking longer to draw.' };
  }
  return null;
}
