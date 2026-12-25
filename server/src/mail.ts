import { config } from './config.js';
import type { Email } from './emails.js';

export const mailConfigured = () => Boolean(config.mail.resendApiKey);

export type Mailer = (to: string, email: Email) => Promise<void>;

/** Sends one email through Resend. Throws if Resend does not accept it. */
export const sendMail: Mailer = async (to, { subject, text, html }) => {
  const res = await fetch(`${config.mail.apiUrl}/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.mail.resendApiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'tracery-server',
    },
    body: JSON.stringify({ from: config.mail.from, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
};
