import nodemailer from 'nodemailer';

import { config } from './config.js';

export const mailConfigured = () => Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);

export type Mailer = (to: string, subject: string, text: string) => Promise<void>;

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;

export const sendMail: Mailer = async (to, subject, text) => {
  transport ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  await transport.sendMail({ from: config.smtp.from, to, subject, text });
};
