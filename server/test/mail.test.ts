import './helpers.js';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { sendMail } from '../src/mail.js';

// A stand-in for Resend, so the real request is tested without sending anything.
let status = 200;
let last: { url?: string; headers: IncomingMessage['headers']; body: any } | null = null;
const resend = createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    last = { url: req.url, headers: req.headers, body: JSON.parse(raw) };
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { id: 'email-1' } : { name: 'validation_error', message: 'The domain is not verified' }));
  });
});

before(async () => {
  await new Promise<void>((done) => resend.listen(0, '127.0.0.1', done));
  config.mail.apiUrl = `http://127.0.0.1:${(resend.address() as AddressInfo).port}`;
});
after(() => resend.close());

const app = createApp();
const post = (path: string, body: unknown) =>
  app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

test('without a key, reset by email is reported as off', async () => {
  config.mail.resendApiKey = '';
  assert.equal(((await (await app.request('/health')).json()) as any).mail, false);
  assert.equal((await post('/v1/auth/email/forgot', { email: 'a@example.com' })).status, 503);
});

test('with a key, the code goes out through Resend and resets the password', async () => {
  config.mail.resendApiKey = 're_test';
  assert.equal(((await (await app.request('/health')).json()) as any).mail, true);
  await post('/v1/auth/email/signup', { email: 'mail@example.com', password: 'first-password' });
  assert.equal((await post('/v1/auth/email/forgot', { email: 'mail@example.com' })).status, 200);
  assert.equal(last!.url, '/emails');
  assert.equal(last!.headers.authorization, 'Bearer re_test');
  assert.deepEqual(last!.body.to, ['mail@example.com']);
  assert.equal(last!.body.from, 'Tracery <hello@gettracery.com>');
  const code = /(\d{6})/.exec(last!.body.text)![1]!;
  assert.ok(last!.body.html.includes(`>${code}<`), 'the designed version shows the same code');
  assert.equal((await post('/v1/auth/email/reset', { email: 'mail@example.com', code, password: 'second-password' })).status, 200);
});

test('a refusal from Resend is an error, not a silent success', async () => {
  status = 403;
  await assert.rejects(sendMail('x@example.com', { subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' }), /Resend 403.*not verified/);
  assert.equal((await post('/v1/auth/email/forgot', { email: 'mail@example.com' })).status, 502);
});
