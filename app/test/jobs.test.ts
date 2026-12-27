import { test } from 'node:test';
import assert from 'node:assert/strict';

import { sendOrCollect, waitForJob, type JobStatus } from '../src/lib/jobs.ts';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const isFinal = (e: unknown) => (e as Error).message === 'final';

/** An app that can be told it came back to the foreground. */
function app() {
  const subs = new Set<() => void>();
  return {
    comeBack: () => subs.forEach((cb) => cb()),
    listeners: () => subs.size,
    onReturn: (cb: () => void) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
  };
}
const fast = { isFinal, graceMs: 5, pollMs: 5, retryMs: 2 };
const done = async (): Promise<JobStatus<string>> => ({ state: 'done', result: 'collected' });

test('coming back collects a finished stencil even though the old request hangs, and aborts it', async () => {
  const a = app();
  let signal: AbortSignal | undefined;
  const p = sendOrCollect<string>({ ...fast, send: (s) => ((signal = s), new Promise(() => {})), check: done, onReturn: a.onReturn });
  a.comeBack();
  assert.equal(await p, 'collected');
  assert.equal(signal?.aborted, true);
  assert.equal(a.listeners(), 0);
});

test('an answer already on the phone wins, without asking the server', async () => {
  const a = app();
  let checks = 0;
  const p = sendOrCollect<string>({ ...fast, graceMs: 20, send: () => wait(5).then(() => 'original'), check: () => (checks++, done()), onReturn: a.onReturn });
  a.comeBack();
  assert.equal(await p, 'original');
  await wait(30);
  assert.equal(checks, 0);
});

test('the old request failing while a stencil is being collected is ignored', async () => {
  const a = app();
  let n = 0;
  const p = sendOrCollect<string>({
    ...fast,
    send: () => wait(8).then(() => Promise.reject(new Error('connection lost'))),
    check: async () => (++n < 4 ? { state: 'pending' } : done()),
    onReturn: a.onReturn,
  });
  a.comeBack();
  assert.equal(await p, 'collected');
});

test('if the server never got the photo, the connection error comes through so it is sent again', async () => {
  const a = app();
  const p = sendOrCollect<string>({
    ...fast,
    send: () => wait(8).then(() => Promise.reject(new Error('connection lost'))),
    check: async () => ({ state: 'unknown' }),
    onReturn: a.onReturn,
  });
  a.comeBack();
  await assert.rejects(p, /connection lost/);
});

test('a final answer (out of credits) ends it; a failed check does not', async () => {
  const a = app();
  const final = sendOrCollect<string>({ ...fast, send: () => new Promise(() => {}), check: () => Promise.reject(new Error('final')), onReturn: a.onReturn });
  a.comeBack();
  await assert.rejects(final, /final/);

  const b = app();
  const offline = sendOrCollect<string>({ ...fast, send: () => wait(30).then(() => 'original'), check: () => Promise.reject(new Error('offline')), onReturn: b.onReturn });
  b.comeBack();
  assert.equal(await offline, 'original');
});

test('waitForJob keeps asking while the stencil is being drawn', async () => {
  let n = 0;
  assert.equal(await waitForJob<string>(async () => (++n < 3 ? { state: 'pending' } : done()), { isFinal, pollMs: 1 }), 'collected');
  assert.equal(n, 3);
  assert.equal(await waitForJob<string>(async () => ({ state: 'unknown' }), { isFinal }), null);
});

test('a couple of dead connections right after coming back do not stop the stencil being collected', async () => {
  let n = 0;
  const flaky = () => (++n < 3 ? Promise.reject(new Error('connection lost')) : done());
  assert.equal(await waitForJob<string>(flaky, { isFinal, retryMs: 1 }), 'collected');
  await assert.rejects(waitForJob<string>(() => Promise.reject(new Error('offline')), { isFinal, retryMs: 1 }), /offline/);
});
