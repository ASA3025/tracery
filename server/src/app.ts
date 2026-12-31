import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { bodyLimit } from 'hono/body-limit';

import { checkSecret, hashSecret, issueToken, newCode, normaliseEmail, PASSWORD_MIN, validEmail, verifyApple, verifyGoogle, verifyToken, type VerifiedIdentity } from './auth.js';
import { config } from './config.js';
import { canUseAi, chargeAi, isSubscribed, publicAccount, refundAi, startPeriod, addTopUp } from './credits.js';
import { signupCodes, claimWaitlist, hasIdentity, library, newId, stencils, trials, users, type Identities, type User } from './db.js';
import { drawStencil } from './engine/gemini.js';
import { analyzePhoto, aiConfigured } from './engine/gemini.js';
import { makeStencilImage, normalisePhoto } from './engine/index.js';
import type { Detail, LineWeight, StencilStyle } from './engine/types.js';
import { watermark } from './engine/watermark.js';
import { PLANS, TOP_UP, type PlanId } from './plans.js';
import { noAccountEmail, resetCodeEmail, setPasswordCodeEmail, signupCodeEmail } from './emails.js';
import { mailConfigured, sendMail, type Mailer } from './mail.js';
import { checkOverdue, handleRevenueCatEvent, syncFromRevenueCat } from './revenuecat.js';
import { storage, validLibraryId, validLibraryName } from './storage.js';

type Env = { Variables: { user: User; startedAt?: number } };

export type AppDeps = { draw?: typeof drawStencil; analyze?: typeof analyzePhoto; mail?: Mailer; mailReady?: () => boolean };

const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

export function createApp(deps: AppDeps = {}) {
  const draw = deps.draw ?? drawStencil;
  const analyze = deps.analyze ?? analyzePhoto;
  const mail = deps.mail ?? sendMail;
  const mailReady = deps.mailReady ?? mailConfigured;
  const app = new Hono<Env>();
  const recent = new Map<string, number[]>();

  app.onError((err, c) => {
    log('error', { path: c.req.path, err: String(err?.stack ?? err) });
    return c.json({ error: 'Something went wrong on our side. Please try again.' }, 500);
  });

  app.get('/health', (c) => c.json({ ok: true, ai: aiConfigured(), mail: mailReady() }));

  // ---------- auth ----------
  /** Signing in or opening the app. A plan whose month has run out is checked first, so it never shows a plan that ended or moved. */
  const session = async (c: Context<Env>, user: User) => c.json({ token: await issueToken(user.id), account: publicAccount(await checkOverdue(user)) });

  app.post('/v1/auth/guest', async (c) => {
    const { installId, resume } = await c.req.json<{ installId?: string; resume?: boolean }>();
    if (!installId || installId.length < 8 || installId.length > 128) return c.json({ error: 'installId required' }, 400);
    // One guest account per install, so reinstalling the app or clearing data doesn't refill free stencils.
    let user = users.byInstall(installId);
    // This phone's account was upgraded to Apple/Google/email. `resume` (an expired session) keeps
    // using it; otherwise the artist signed out and chose "Continue without an account", so they
    // must not land back in that account. They get a fresh guest with no free stencils: this
    // phone's free trial was already used. Signing up from there gives the new account its own.
    if (user && hasIdentity(user) && !resume) {
      users.detachInstall(user.id);
      user = undefined;
    }
    if (!user) {
      // Also none after deleting an account or guest here: a phone gets one trial, ever.
      const hadTrial = trials.phoneHadOne(installId);
      user = users.create({ install_id: installId });
      if (hadTrial) user = users.update(user.id, { free_left: 0, trial_withheld: 1 });
    }
    return session(c, user);
  });

  app.post('/v1/auth/apple', async (c) => {
    const { identityToken, fullName, installId } = await c.req.json<{ identityToken: string; fullName?: string | null; installId?: string }>();
    let id: VerifiedIdentity;
    try {
      id = await verifyApple(identityToken);
    } catch {
      return c.json({ error: 'Apple sign-in could not be verified' }, 401);
    }
    return session(c, claimWaitlist(rememberEmail(await linkIdentity({ apple_sub: id.sub }, id.email, installId, fullName ?? null), id.email), id.email));
  });

  app.post('/v1/auth/google', async (c) => {
    const { idToken, installId } = await c.req.json<{ idToken: string; installId?: string }>();
    let id: VerifiedIdentity;
    try {
      id = await verifyGoogle(idToken);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 401);
    }
    return session(c, claimWaitlist(rememberEmail(await linkIdentity({ google_sub: id.sub }, id.email, installId, null), id.email), id.email));
  });

  // ---------- email + password ----------
  const failures = new Map<string, number[]>();
  /** At most 10 wrong passwords or codes per email per 15 minutes. */
  const tooManyTries = (email: string) => {
    const now = Date.now();
    const list = (failures.get(email) ?? []).filter((t) => now - t < 15 * 60_000);
    failures.set(email, list);
    return list.length >= 10;
  };
  const failed = (email: string) => failures.set(email, [...(failures.get(email) ?? []), Date.now()]);
  const TOO_MANY_CODES = 'We have already sent a few codes. Check your junk folder, or wait 15 minutes and try again.';
  /** At most 3 emailed codes per address per 15 minutes, so nobody can flood an inbox or use up our daily emails. */
  const codesSent = new Map<string, number[]>();
  const tooManyCodes = (email: string) => {
    const now = Date.now();
    const list = (codesSent.get(email) ?? []).filter((t) => now - t < 15 * 60_000);
    if (list.length >= 3) return true;
    codesSent.set(email, [...list, now]);
    return false;
  };
  /** At most 20 emails an hour from one connection: they go to any address, so a script could use up our daily emails. */
  const codesByIp = new Map<string, number[]>();
  const tooManyFromIp = (ip: string | undefined) => {
    if (!ip) return false;
    const now = Date.now();
    for (const [k, times] of codesByIp) if (times.every((t) => now - t >= 3600_000)) codesByIp.delete(k);
    const list = (codesByIp.get(ip) ?? []).filter((t) => now - t < 3600_000);
    if (list.length >= 20) return true;
    codesByIp.set(ip, [...list, now]);
    return false;
  };
  const passwordProblem = (password: unknown) =>
    typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > 200
      ? `Use a password of at least ${PASSWORD_MIN} characters`
      : null;

  const EXISTS = { error: 'There is already an account with that email. Sign in instead.', code: 'exists' };

  /** Step 1 of signing up: email a code. No account is made until it comes back to /signup. */
  app.post('/v1/auth/email/signup/code', async (c) => {
    const body = await c.req.json<{ email?: string; password?: string }>();
    const email = normaliseEmail(body.email ?? '');
    if (!validEmail(email)) return c.json({ error: 'Enter a valid email address' }, 400);
    const problem = passwordProblem(body.password);
    if (problem) return c.json({ error: problem }, 400);
    if (users.byEmail(email)) return c.json(EXISTS, 409);
    if (!mailReady()) return c.json({ error: 'We can’t email codes right now. Please try again later, or use Apple or Google.' }, 503);
    if (tooManyCodes(email)) return c.json({ error: TOO_MANY_CODES }, 429);
    if (tooManyFromIp(c.req.header('x-real-ip'))) return c.json({ error: 'Too many sign-ups from here. Please try again in an hour, or use Apple or Google.' }, 429);
    const code = newCode();
    signupCodes.save(email, await hashSecret(code), Date.now() + 15 * 60_000);
    try {
      await mail(email, signupCodeEmail(code));
    } catch (e) {
      log('mail failed', { err: String(e) });
      return c.json({ error: 'We could not send the email. Please try again in a minute.' }, 502);
    }
    return c.json({ ok: true });
  });

  app.post('/v1/auth/email/signup', async (c) => {
    const body = await c.req.json<{ email?: string; password?: string; name?: string | null; installId?: string; code?: string }>();
    const email = normaliseEmail(body.email ?? '');
    if (!validEmail(email)) return c.json({ error: 'Enter a valid email address' }, 400);
    const problem = passwordProblem(body.password);
    if (problem) return c.json({ error: problem }, 400);
    if (users.byEmail(email)) return c.json(EXISTS, 409);
    const passwordHash = await hashSecret(body.password!);
    if (body.code !== undefined) {
      if (tooManyTries(email)) return c.json({ error: 'Too many tries. Wait 15 minutes and ask for a new code.' }, 429);
      const hash = signupCodes.hash(email);
      if (!(await checkSecret(String(body.code).trim(), hash)) || !signupCodes.take(email, hash!)) {
        failed(email);
        return c.json({ error: 'That code is wrong or has expired' }, 401);
      }
      failures.delete(email);
    } else if (config.requireSignupCode) {
      return c.json({ error: 'Please update Tracery to make an account with email.' }, 426);
    }
    // Checked again: scrambling the password takes a moment, and someone else may have signed up meanwhile.
    if (users.byEmail(email)) return c.json(EXISTS, 409);
    const name = body.name?.trim().slice(0, 60) || null;
    const fields = { email, password_hash: passwordHash };
    return session(c, claimWaitlist(openAccount(fields, { email }, body.installId, name), email));
  });

  app.post('/v1/auth/email/login', async (c) => {
    const body = await c.req.json<{ email?: string; password?: string; installId?: string }>();
    const email = normaliseEmail(body.email ?? '');
    if (tooManyTries(email)) return c.json({ error: 'Too many tries. Wait 15 minutes, or reset your password.' }, 429);
    const user = users.byEmail(email);
    if (!user || !(await checkSecret(String(body.password ?? ''), user.password_hash))) {
      failed(email);
      return c.json({ error: 'Wrong email or password' }, 401);
    }
    await adoptGuestStencils(body.installId, user);
    return session(c, user);
  });

  /** Whose password a code sent to this address sets. An Apple/Google account gains email sign-in as well. */
  const resettable = (email: string) => users.byEmail(email) ?? users.byIdentityEmail(email);

  app.post('/v1/auth/email/forgot', async (c) => {
    const email = normaliseEmail((await c.req.json<{ email?: string }>()).email ?? '');
    if (!validEmail(email)) return c.json({ error: 'Enter a valid email address' }, 400);
    if (!mailReady()) return c.json({ error: 'Password reset by email is not switched on yet. Email hello@gettracery.com and we will sort it.' }, 503);
    // Counted for every address, with or without an account, so the limit gives nothing away either.
    if (tooManyCodes(email)) return c.json({ error: TOO_MANY_CODES }, 429);
    if (tooManyFromIp(c.req.header('x-real-ip'))) return c.json({ error: 'Too many emails asked for from here. Please try again in an hour.' }, 429);
    // The app gets the same answer whether or not the account exists, so this can't be used to find out who
    // has one. The email itself says, so nobody waits for a code that never comes.
    const user = resettable(email);
    const code = newCode();
    const hash = await hashSecret(code);
    if (user) users.update(user.id, { reset_code_hash: hash, reset_expires: new Date(Date.now() + 15 * 60_000).toISOString() });
    try {
      await mail(email, !user ? noAccountEmail() : user.email ? resetCodeEmail(code) : setPasswordCodeEmail(code, user.google_sub ? 'Google' : 'Apple'));
    } catch (e) {
      log('mail failed', { err: String(e) });
      return c.json({ error: 'We could not send the email. Please try again in a minute.' }, 502);
    }
    return c.json({ ok: true });
  });

  app.post('/v1/auth/email/reset', async (c) => {
    const body = await c.req.json<{ email?: string; code?: string; password?: string }>();
    const email = normaliseEmail(body.email ?? '');
    if (tooManyTries(email)) return c.json({ error: 'Too many tries. Wait 15 minutes and ask for a new code.' }, 429);
    const problem = passwordProblem(body.password);
    if (problem) return c.json({ error: problem }, 400);
    const user = resettable(email);
    const live = user?.reset_expires && new Date(user.reset_expires).getTime() > Date.now();
    if (!user || !live || !(await checkSecret(String(body.code ?? '').trim(), user.reset_code_hash))) {
      failed(email);
      return c.json({ error: 'That code is wrong or has expired' }, 401);
    }
    const updated = users.update(user.id, { email, password_hash: await hashSecret(body.password!), reset_code_hash: null, reset_expires: null });
    failures.delete(email);
    return session(c, updated);
  });

  /** Keeps the verified Apple/Google email on the account (lets TESTER_EMAILS recognise it). */
  const rememberEmail = (user: User, email: string | null) =>
    email && user.identity_email !== email ? users.update(user.id, { identity_email: email }) : user;

  /**
   * A guest becoming an account keeps whatever free stencils it has left. If this phone's trial, or the
   * stencils made with it, went to someone else, the new account gets its own free stencils instead.
   */
  const ownTrial = (guest: User, who: Identities): Partial<User> =>
    guest.trial_withheld ? { free_left: trials.forNewAccount(who), trial_withheld: 0 } : {};

  /** A new account: the guest on this phone is upgraded, or a fresh one is made. */
  function openAccount(fields: Partial<User>, who: Identities, installId: string | undefined, name: string | null): User {
    const onPhone = installId ? users.byInstall(installId) : undefined;
    if (onPhone && !hasIdentity(onPhone)) {
      return users.update(onPhone.id, { ...fields, ...ownTrial(onPhone, who), artist_name: onPhone.artist_name ?? name });
    }
    // No guest here yet (say the app was offline when first opened): this account is the phone's trial.
    const user = users.create({ artist_name: name, install_id: onPhone ? null : installId });
    return users.update(user.id, { ...fields, free_left: trials.forNewAccount(who) });
  }

  /** Existing account for this identity wins; otherwise the guest account on this phone is upgraded. */
  async function linkIdentity(identity: { apple_sub?: string; google_sub?: string }, email: string | null, installId: string | undefined, name: string | null): Promise<User> {
    const existing = identity.apple_sub ? users.byApple(identity.apple_sub) : users.byGoogle(identity.google_sub!);
    if (existing) {
      await adoptGuestStencils(installId, existing);
      return existing;
    }
    return openAccount(identity, { ...identity, identity_email: email }, installId, name);
  }

  /**
   * Signing in to an account that already exists: previews made as a guest on this phone go with the
   * artist, so they can still be unlocked there.
   */
  async function adoptGuestStencils(installId: string | undefined, user: User) {
    const guest = installId ? users.byInstall(installId) : undefined;
    if (!guest || guest.id === user.id || hasIdentity(guest)) return;
    const made = stencils.forUser(guest.id);
    if (made.length) users.update(guest.id, { trial_withheld: 1 });
    for (const { id } of made) {
      try {
        await storage.move(guest.id, user.id, id);
        stencils.setUser(id, user.id);
      } catch (e) {
        log('could not move guest stencil', { id, err: String(e) });
      }
    }
  }

  // ---------- everything below needs a session ----------
  app.use('/v1/*', async (c, next) => {
    if (c.req.path.startsWith('/v1/auth/') || c.req.path.startsWith('/v1/webhooks/')) return next();
    const token = c.req.header('Authorization')?.replace(/^Bearer /, '');
    const id = token ? await verifyToken(token) : null;
    const user = id ? users.get(id) : undefined;
    if (!user) return c.json({ error: 'Please sign in again', code: 'auth' }, 401);
    c.set('user', user);
    return next();
  });

  // Called at every launch. The new token keeps anyone who uses the app signed in for good.
  app.get('/v1/me', (c) => session(c, c.get('user')));

  app.patch('/v1/me', async (c) => {
    const body = await c.req.json<{ artistName?: string; studio?: string }>();
    const user = users.update(c.get('user').id, {
      ...(body.artistName !== undefined ? { artist_name: body.artistName.slice(0, 60) } : {}),
      ...(body.studio !== undefined ? { studio: body.studio.slice(0, 60) } : {}),
    });
    return c.json({ account: publicAccount(user) });
  });

  /** Changing a password from Settings. Needs the current one, so a borrowed phone isn't enough. */
  app.post('/v1/me/password', async (c) => {
    const user = c.get('user');
    if (!user.email || !user.password_hash) return c.json({ error: 'This account has no password. You sign in with Apple or Google.', code: 'no_password' }, 409);
    const body = await c.req.json<{ current?: string; password?: string }>();
    // Shares the sign-in limit, so this is no second way to guess.
    if (tooManyTries(user.email)) return c.json({ error: 'Too many tries. Wait 15 minutes, or reset your password.' }, 429);
    const problem = passwordProblem(body.password);
    if (problem) return c.json({ error: problem }, 400);
    if (!(await checkSecret(String(body.current ?? ''), user.password_hash))) {
      failed(user.email);
      // Not 401: the session is fine.
      return c.json({ error: 'That isn’t your current password', code: 'wrong_password' }, 403);
    }
    // A reset code asked for earlier stops working too.
    const updated = users.update(user.id, { password_hash: await hashSecret(body.password!), reset_code_hash: null, reset_expires: null });
    failures.delete(user.email);
    return c.json({ account: publicAccount(updated) });
  });

  app.delete('/v1/me', async (c) => {
    const user = c.get('user');
    await storage.deleteUser(user.id);
    users.delete(user.id);
    return c.json({ ok: true });
  });

  // ---------- library backup (signed-in artists only) ----------
  const LIBRARY_MAX = 5000;
  const libFiles = bodyLimit({ maxSize: 25 * 1024 * 1024, onError: (c) => c.json({ error: 'That file is too big to back up' }, 413) });
  const signedIn = (c: Context<Env>) =>
    hasIdentity(c.get('user')) ? null : c.json({ error: 'Sign in to back up your library', code: 'guest' }, 403);

  app.get('/v1/library', (c) => {
    const denied = signedIn(c);
    if (denied) return denied;
    const userId = c.get('user').id;
    const cols = library.collections(userId);
    return c.json({
      stencils: library.list(userId).map((r) => ({
        id: r.id,
        deleted: r.deleted === 1,
        updatedAt: r.updated_at,
        files: JSON.parse(r.files) as string[],
        meta: r.deleted ? null : JSON.parse(r.meta),
      })),
      collections: cols ? { list: JSON.parse(cols.data), updatedAt: cols.updated_at } : null,
    });
  });

  app.put('/v1/library/stencils/:id', async (c) => {
    const denied = signedIn(c);
    if (denied) return denied;
    const id = c.req.param('id');
    if (!validLibraryId(id)) return c.json({ error: 'Bad stencil id' }, 400);
    const { meta } = await c.req.json<{ meta?: unknown }>();
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return c.json({ error: 'meta required' }, 400);
    const json = JSON.stringify(meta);
    if (json.length > 64 * 1024) return c.json({ error: 'Stencil details too big' }, 413);
    const userId = c.get('user').id;
    const existing = library.get(userId, id);
    if ((!existing || existing.deleted) && library.count(userId) >= LIBRARY_MAX) return c.json({ error: 'Your backup is full', code: 'full' }, 507);
    return c.json({ updatedAt: library.put(userId, id, json), files: existing && !existing.deleted ? JSON.parse(existing.files) : [] });
  });

  app.put('/v1/library/stencils/:id/files/:name', libFiles, async (c) => {
    const denied = signedIn(c);
    if (denied) return denied;
    const { id, name } = c.req.param();
    if (!validLibraryId(id) || !validLibraryName(name)) return c.json({ error: 'Bad file name' }, 400);
    const userId = c.get('user').id;
    const row = library.get(userId, id);
    if (!row || row.deleted) return c.json({ error: 'Back up the stencil first' }, 404);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    if (!bytes.length) return c.json({ error: 'Empty file' }, 400);
    await storage.putLibraryFile(userId, id, name, bytes);
    const files = [...new Set([...(JSON.parse(row.files) as string[]), name])];
    return c.json({ updatedAt: library.setFiles(userId, id, files), files });
  });

  app.get('/v1/library/stencils/:id/files/:name', async (c) => {
    const denied = signedIn(c);
    if (denied) return denied;
    const { id, name } = c.req.param();
    if (!validLibraryId(id) || !validLibraryName(name)) return c.json({ error: 'Bad file name' }, 400);
    const bytes = await storage.getLibraryFile(c.get('user').id, id, name);
    if (!bytes) return c.json({ error: 'File not found' }, 404);
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': name.endsWith('.png') ? 'image/png' : 'image/jpeg' });
  });

  app.delete('/v1/library/stencils/:id', async (c) => {
    const denied = signedIn(c);
    if (denied) return denied;
    const id = c.req.param('id');
    if (!validLibraryId(id)) return c.json({ error: 'Bad stencil id' }, 400);
    const userId = c.get('user').id;
    await storage.deleteLibraryStencil(userId, id);
    return c.json({ updatedAt: library.remove(userId, id) });
  });

  app.put('/v1/library/collections', async (c) => {
    const denied = signedIn(c);
    if (denied) return denied;
    const { list } = await c.req.json<{ list?: unknown }>();
    if (!Array.isArray(list) || list.length > 500) return c.json({ error: 'list required' }, 400);
    const clean = list
      .filter((x): x is { id: string; name: string } => typeof x?.id === 'string' && typeof x?.name === 'string')
      .map((x) => ({ id: x.id.slice(0, 64), name: x.name.slice(0, 80) }));
    return c.json({ updatedAt: library.putCollections(c.get('user').id, JSON.stringify(clean)) });
  });

  const upload = bodyLimit({ maxSize: config.maxUploadBytes, onError: (c) => c.json({ error: 'That photo is too big (max 15 MB)' }, 413) });

  async function readPhoto(c: Context<Env>): Promise<{ photo: Buffer; form: Record<string, string | File> } | Response> {
    const form = (await c.req.parseBody()) as Record<string, string | File>;
    const file = form.image;
    if (!(file instanceof File)) return c.json({ error: 'Add a photo first' }, 400);
    try {
      return { photo: await normalisePhoto(Buffer.from(await file.arrayBuffer())), form };
    } catch {
      return c.json({ error: 'We could not read that photo. Try a JPEG or PNG.' }, 400);
    }
  }

  app.post('/v1/analyze', upload, async (c) => {
    const read = await readPhoto(c);
    if (read instanceof Response) return read;
    if (!aiConfigured()) return c.json({ subject: null, category: 'Other', portrait: false });
    try {
      return c.json(await analyze(read.photo));
    } catch (e) {
      log('analyze failed', { err: String(e) });
      return c.json({ subject: null, category: 'Other', portrait: false });
    }
  });

  /**
   * Stencil jobs by the app's request id, so a stencil keeps being made when the artist leaves the app
   * mid-way (iOS cuts the connection) and the app can collect it afterwards, without paying twice.
   * Kept in memory for JOB_TTL; a server restart forgets them (the app then says it couldn't finish).
   */
  type JobResult = { status: 200 | 402 | 409 | 429 | 503; body: Record<string, unknown> };
  /** `undo` takes a finished stencil back: deletes it and returns what it cost. */
  type Job = { promise: Promise<JobResult>; result?: JobResult; at: number; cancelled?: boolean; undo?: () => Promise<User> };
  const jobs = new Map<string, Job>();
  const CANCELLED: JobResult = { status: 409, body: { error: 'Cancelled. Nothing was charged.', code: 'cancelled' } };
  const JOB_TTL = 2 * 60 * 60_000;
  const jobKey = (userId: string, requestId: string) => `${userId}:${requestId}`;
  const validRequestId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
  const sweepJobs = () => {
    const now = Date.now();
    for (const [k, j] of jobs) if (now - j.at > JOB_TTL) jobs.delete(k);
  };

  /** A stencil job started earlier with this request id: 200 + the stencil when done, 202 while it runs. */
  app.get('/v1/stencils/jobs/:requestId', async (c) => {
    const job = jobs.get(jobKey(c.get('user').id, c.req.param('requestId')));
    if (!job) return c.json({ error: 'We couldn’t find that stencil. Try again. Nothing was charged.', code: 'job_not_found' }, 404);
    if (!job.result) return c.json({ pending: true }, 202);
    return c.json(job.result.body, job.result.status);
  });

  /**
   * The artist pressed Cancel, so they never saw the stencil: it's thrown away and costs nothing, even if
   * it was finished here and still on its way over slow internet. Works before the upload has arrived too.
   * Taking back finished ones is capped per day, because each has cost us a drawing; past the cap the
   * stencil stays (`cancelled: false`) and the app puts it in the Library.
   */
  const undone = new Map<string, number[]>();
  const UNDO_PER_DAY = 10;
  app.delete('/v1/stencils/jobs/:requestId', async (c) => {
    const requestId = c.req.param('requestId');
    if (!validRequestId(requestId)) return c.json({ error: 'Bad request id' }, 400);
    const key = jobKey(c.get('user').id, requestId);
    const job = jobs.get(key);
    if (job?.result) {
      if (job.result.status !== 200) return c.json({ cancelled: true });
      const user = c.get('user');
      const dayAgo = Date.now() - 24 * 60 * 60_000;
      const today = (undone.get(user.id) ?? []).filter((t) => t > dayAgo);
      const undo = job.undo;
      if (!undo || today.length >= UNDO_PER_DAY) return c.json({ cancelled: false });
      // Before anything waits, so pressing Cancel twice gives one stencil back, not two.
      job.undo = undefined;
      job.result = CANCELLED;
      job.promise = Promise.resolve(CANCELLED);
      undone.set(user.id, [...today, Date.now()]);
      const refunded = await undo();
      log('finished stencil cancelled, given back', { user: user.id });
      return c.json({ cancelled: true, account: publicAccount(refunded) });
    }
    if (job) job.cancelled = true;
    else {
      sweepJobs();
      jobs.set(key, { promise: Promise.resolve(CANCELLED), result: CANCELLED, at: Date.now() });
    }
    return c.json({ cancelled: true });
  });

  // Runs before the photo is read, so the log can tell a slow upload from a slow drawing.
  const startClock = createMiddleware<Env>(async (c, next) => {
    c.set('startedAt', Date.now());
    await next();
  });

  app.post('/v1/stencils', startClock, upload, async (c) => {
    const read = await readPhoto(c);
    if (read instanceof Response) return read;
    const requestId = validRequestId(read.form.requestId) ? read.form.requestId : null;
    const key = requestId ? jobKey(c.get('user').id, requestId) : null;
    // The same request sent again (the app retrying after a dropped connection): same job, charged once.
    const existing = key ? jobs.get(key) : undefined;
    if (existing) {
      const r = await existing.promise;
      return c.json(r.body, r.status);
    }
    sweepJobs();
    const job = { at: Date.now() } as Job;
    const uploadMs = job.at - (c.get('startedAt') ?? job.at);
    // The result is stored in the same step as the charge, so a cancel never lands between the two.
    job.promise = runStencilJob(c.get('user'), read, () => job.cancelled === true, (r, undo) => { job.result = r; job.undo = undo; });
    if (key) {
      jobs.set(key, job);
      void job.promise.then((r) => { job.result ??= r; }, () => { jobs.delete(key); });
    }
    const r = await job.promise;
    log('stencil timing', { user: c.get('user').id, status: r.status, uploadMs, photoKb: Math.round(read.photo.length / 1024), drawMs: Date.now() - job.at });
    return c.json(r.body, r.status);
  });

  async function runStencilJob(startUser: User, read: { photo: Buffer; form: Record<string, string | File> }, cancelled: () => boolean, onCharged: (r: JobResult, undo: () => Promise<User>) => void): Promise<JobResult> {
    let user = await checkOverdue(startUser);
    const now = Date.now();
    const hits = (recent.get(user.id) ?? []).filter((t) => now - t < 60_000);
    if (hits.length >= config.rateLimitPerMinute) return { status: 429, body: { error: 'Slow down a little and try again in a minute' } };
    recent.set(user.id, [...hits, now]);

    const style: StencilStyle = read.form.style === 'shaded' ? 'shaded' : 'outline';
    const weight: LineWeight = read.form.weight === 'Fine' || read.form.weight === 'Bold' ? read.form.weight : 'Medium';
    const portrait = read.form.portrait === 'true';
    const detail: Detail = read.form.detail === 'simple' ? 'simple' : 'detailed';

    // Only AI drawings are shown to artists. The old tracer fallback looked bad on busy photos,
    // so when the AI can't be used we say so plainly instead of selling a worse stencil.
    if (!canUseAi(user)) {
      return {
        status: 402,
        body: {
          error: isSubscribed(user)
            ? 'You have used this month’s AI stencils. Top up to keep going.'
            : 'You have used your free AI stencils. Pick a plan to keep going.',
          code: 'no_credits',
        },
      };
    }
    const opts = { style, weight, portrait, detail };
    let result = await makeStencilImage(read.photo, opts, true, draw);
    if (cancelled()) return CANCELLED;
    if (result.engine !== 'ai') {
      log('ai failed, retrying', { user: user.id, reason: result.fallbackReason });
      result = await makeStencilImage(read.photo, opts, true, draw);
    }
    if (result.engine !== 'ai') {
      log('ai failed twice', { user: user.id, reason: result.fallbackReason });
      return {
        status: 503,
        body: { error: 'Our AI couldn’t draw this photo just now. Nothing was charged. Try again, or use a photo with a plainer background.', code: 'ai_failed' },
      };
    }
    const id = newId('stn');
    await storage.put(user.id, id, result.png);
    const marked = await watermark(result.png);
    if (cancelled()) {
      await storage.remove(user.id, id);
      return CANCELLED;
    }
    // From here to `onCharged` nothing waits, so a cancel is either in time (above) or too late.
    // Re-read the account: credits may have changed while the AI was drawing.
    const charge = chargeAi(users.get(user.id) ?? user);
    user = charge.user;
    if (result.drawings) log('ai stencil', { user: user.id, drawings: result.drawings });
    stencils.insert({ id, user_id: user.id, engine: result.engine, style, weight, portrait: portrait ? 1 : 0, width: result.width, height: result.height });

    const clean = isSubscribed(user) || charge.paid;
    const done: JobResult = {
      status: 200,
      body: {
        id,
        engine: result.engine,
        watermarked: !clean,
        previewPng: (clean ? result.png : marked).toString('base64'),
        cleanPng: clean ? result.png.toString('base64') : null,
        width: result.width,
        height: result.height,
        account: publicAccount(user),
      },
    };
    onCharged(done, async () => {
      // The account may have moved on (or merged into another) since, so work from today's row.
      const owner = users.get(stencils.get(id)?.user_id ?? user.id) ?? user;
      const refunded = refundAi(owner, charge.from);
      stencils.remove(id);
      await storage.remove(owner.id, id);
      return refunded;
    });
    return done;
  }

  /** Clean file for a stencil made while on the free trial, once the artist subscribes. */
  app.post('/v1/stencils/:id/unlock', async (c) => {
    const user = c.get('user');
    const row = stencils.get(c.req.param('id'));
    if (!row || row.user_id !== user.id) return c.json({ error: 'Stencil not found' }, 404);
    if (!isSubscribed(user)) return c.json({ error: 'Subscribe to unlock clean files', code: 'paywall' }, 402);
    const png = await storage.get(user.id, row.id);
    if (!png) return c.json({ error: 'Stencil not found' }, 404);
    return c.json({ cleanPng: png.toString('base64') });
  });

  app.post('/v1/purchases/sync', async (c) => {
    try {
      return c.json({ account: publicAccount(await syncFromRevenueCat(c.get('user'))) });
    } catch (e) {
      log('purchase check failed', { user: c.get('user').id, err: String(e) });
      return c.json({ error: 'We couldn’t check your plan with the store just now. Wait a minute, then tap Restore purchases. You won’t be charged again.', code: 'store_check_failed' }, 503);
    }
  });

  /** Simulated purchases for testing before store accounts exist. Off unless DEV_PURCHASES=true. */
  app.post('/v1/dev/grant', async (c) => {
    if (!config.devPurchases) return c.json({ error: 'Not found' }, 404);
    const body = await c.req.json<{ plan?: PlanId; topUp?: boolean }>();
    let user = c.get('user');
    if (body.plan && PLANS[body.plan]) {
      const end = new Date();
      end.setMonth(end.getMonth() + 1);
      user = startPeriod(user, { plan: body.plan, end: end.toISOString() });
    }
    if (body.topUp) user = addTopUp(user, TOP_UP.stencils);
    return c.json({ account: publicAccount(user) });
  });

  // ---------- webhooks ----------
  app.post('/v1/webhooks/revenuecat', async (c) => {
    if (!config.revenueCat.webhookAuth || c.req.header('Authorization') !== config.revenueCat.webhookAuth) {
      return c.json({ error: 'unauthorised' }, 401);
    }
    const { event } = await c.req.json<{ event: Parameters<typeof handleRevenueCatEvent>[0] }>();
    const result = await handleRevenueCatEvent(event);
    log('revenuecat', { type: event.type, result });
    return c.json({ ok: true, result });
  });

  return app;
}
