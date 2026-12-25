import { config } from './config.js';

export const mailConfigured = () => Boolean(config.mail.resendApiKey);

export type Mailer = (to: string, subject: string, text: string) => Promise<void>;

/** Sends one plain-text email through Resend. Throws if Resend does not accept it. */
export const sendMail: Mailer = async (to, subject, text) => {
  const res = await fetch(`${config.mail.apiUrl}/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.mail.resendApiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'tracery-server',
    },
    body: JSON.stringify({ from: config.mail.from, to: [to], subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
};
