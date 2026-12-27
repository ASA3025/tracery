/**
 * Collecting a stencil the server is making. Leaving the app usually kills the upload request (iOS cuts
 * the connection), but the server carries on, so when the artist comes back we ask for that stencil
 * straight away instead of waiting for the dead request to fail and sending the photo again.
 * No React Native imports, so the timing can be tested in Node.
 */

/** What the server says about a job: finished, still going, or it has never heard of it. */
export type JobStatus<T> = { state: 'done'; result: T } | { state: 'pending' } | { state: 'unknown' };

const POLL_MS = 1000;
const MAX_POLLS = 120;
/** The first request after coming back often lands on a dead connection, so a few failures in a row are fine. */
const MAX_FAILURES = 3;
const RETRY_MS = 300;
/** If the original request survived, its answer is already waiting on the phone. Give it a moment first. */
const GRACE_MS = 150;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Asks until the job is finished. `null`: the server doesn't know it (or never finished it), so send the photo again. */
export async function waitForJob<T>(
  check: () => Promise<JobStatus<T>>,
  { isFinal, stopped = () => false, pollMs = POLL_MS, retryMs = RETRY_MS }: { isFinal: (e: unknown) => boolean; stopped?: () => boolean; pollMs?: number; retryMs?: number },
): Promise<T | null> {
  let failures = 0;
  for (let i = 0; i < MAX_POLLS && !stopped(); i++) {
    let s: JobStatus<T>;
    try {
      s = await check();
      failures = 0;
    } catch (e) {
      if (isFinal(e) || ++failures > MAX_FAILURES) throw e;
      await wait(retryMs);
      continue;
    }
    if (s.state === 'done') return s.result;
    if (s.state === 'unknown') return null;
    await wait(pollMs);
  }
  return null;
}

type RaceOptions<T> = {
  /** The original request. The signal aborts it once the stencil has arrived another way. */
  send: (signal: AbortSignal) => Promise<T>;
  check: () => Promise<JobStatus<T>>;
  /** Calls back each time the app returns to the foreground; returns an unsubscribe. */
  onReturn: (cb: () => void) => () => void;
  /** An answer from the server that ends the job (out of credits, AI failed), not a connection problem. */
  isFinal: (e: unknown) => boolean;
  graceMs?: number;
  pollMs?: number;
  retryMs?: number;
};

/** Sends the request and, if the artist leaves and comes back meanwhile, also asks for the job directly. First answer wins. */
export function sendOrCollect<T>({ send, check, onReturn, isFinal, graceMs = GRACE_MS, pollMs, retryMs }: RaceOptions<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = new AbortController();
    let settled = false;
    let collecting = false;
    let sendError: { error: unknown } | null = null;

    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      finish();
      abort.abort();
    };

    const collect = async () => {
      if (collecting || settled) return;
      collecting = true;
      try {
        await wait(graceMs);
        const result = settled ? null : await waitForJob(check, { isFinal, stopped: () => settled, pollMs, retryMs });
        if (result !== null) settle(() => resolve(result));
      } catch (e) {
        if (isFinal(e)) settle(() => reject(e));
        // Otherwise the connection isn't back yet: leave it to the original request, or a retry.
      } finally {
        collecting = false;
        const failed = sendError;
        if (failed) settle(() => reject(failed.error));
      }
    };

    const unsubscribe = onReturn(() => void collect());
    send(abort.signal).then(
      (result) => settle(() => resolve(result)),
      (error) => {
        // A dropped connection doesn't matter while we're already collecting the stencil.
        if (collecting && !isFinal(error)) sendError = { error };
        else settle(() => reject(error));
      },
    );
  });
}
