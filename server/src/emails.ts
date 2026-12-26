/**
 * Every email Tracery sends, in one shared design. To add one, call codeEmail() (or layout() for an email
 * without a code) and give it the words. Pictures live in web/email and are served by gettracery.com.
 *
 * Email apps ignore most modern CSS, so this is tables and inline styles on purpose. Every email also has a
 * plain-text version, and reads fine with pictures blocked.
 */
export type Email = { subject: string; text: string; html: string };

const SITE = 'https://gettracery.com';
const TAGLINE = 'Less tracing, more tattooing';

const ink = '#0F0E0D';
const bone = '#F2ECE3';
const muted = '#B5AEA4';
const border = '#2C2925';
const accent = '#B9ABFF';
const paper = '#F4EFE6';
const stencil = '#4B3FA8';
const serif = "Georgia, 'Times New Roman', serif";
const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const paragraph = (text: string, style = '') =>
  `<p style="margin:0;font-family:${sans};font-size:16px;line-height:25px;color:${bone};${style}">${escape(text)}</p>`;

/** The Tracery frame: logo, snake and rose, a heading, then `content` (already HTML) and the footer. */
function layout({ title, preview, content }: { title: string; preview: string; content: string }) {
  const link = (href: string, label: string) => `<a href="${href}" style="color:${muted};text-decoration:underline;">${label}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<title>${escape(title)}</title>
<style>:root { color-scheme: dark; } body { margin: 0; padding: 0; }</style>
</head>
<body style="margin:0;padding:0;background-color:${ink};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preview)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${ink}" style="background-color:${ink};">
<tr><td align="center" style="padding:36px 24px 40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding-bottom:24px;">
<a href="${SITE}" style="text-decoration:none;"><img src="${SITE}/email/logo.png" width="125" height="32" alt="Tracery" style="display:block;border:0;font-family:${sans};font-size:24px;font-weight:bold;color:${bone};"></a>
</td></tr>
<tr><td align="center" style="padding-bottom:28px;">
<img src="${SITE}/email/snake-rose.png" width="480" alt="" style="display:block;border:0;width:100%;max-width:480px;height:auto;">
</td></tr>
<tr><td align="center" style="padding-bottom:12px;">
<h1 style="margin:0;font-family:${serif};font-size:32px;line-height:40px;font-weight:normal;letter-spacing:-0.4px;color:${bone};">${escape(title)}</h1>
</td></tr>
<tr><td align="center">
${content}
</td></tr>
<tr><td align="center" style="padding-top:36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="border-top:1px solid ${border};padding-top:24px;font-family:${sans};font-size:13px;line-height:22px;color:${muted};">
<span style="font-family:${serif};font-size:16px;color:${bone};">${TAGLINE}</span><br>
${link(SITE, 'gettracery.com')} &nbsp;&middot;&nbsp; ${link(`${SITE}/support/`, 'Support')} &nbsp;&middot;&nbsp; ${link(`${SITE}/privacy/`, 'Privacy')}
</td></tr></table>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** An email whose job is to hand over a 6-digit code. */
export function codeEmail(e: { subject: string; title: string; intro: string; code: string; expires: string; ignore: string }): Email {
  const content = `${paragraph(e.intro, 'padding-bottom:24px;')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="${paper}" style="background-color:${paper};border-radius:18px;padding:24px 8px;">
<span style="font-family:${sans};font-size:42px;line-height:48px;font-weight:bold;letter-spacing:8px;padding-left:8px;color:${stencil};">${escape(e.code)}</span>
</td></tr></table>
${paragraph(e.expires, `padding-top:16px;font-size:14px;line-height:22px;color:${accent};`)}
${paragraph(e.ignore, `padding-top:20px;font-size:14px;line-height:22px;color:${muted};`)}`;
  return {
    subject: e.subject,
    text: `${e.title}\n\n${e.intro}\n\n${e.code}\n\n${e.expires}\n\n${e.ignore}\n\nTracery: ${TAGLINE}\n${SITE}`,
    html: layout({ title: e.title, preview: `${e.code}. ${e.expires}`, content }),
  };
}

export const signupCodeEmail = (code: string) =>
  codeEmail({
    subject: 'Your Tracery sign-up code',
    title: 'Confirm your email',
    intro: 'Enter this code in the Tracery app.',
    code,
    expires: 'It works for 15 minutes.',
    ignore: 'Not making a Tracery account? You can ignore this email. No account is made without the code.',
  });

export const resetCodeEmail = (code: string) =>
  codeEmail({
    subject: 'Your Tracery reset code',
    title: 'Reset your password',
    intro: 'Enter this code in the Tracery app.',
    code,
    expires: 'It works for 15 minutes.',
    ignore: 'Didn’t ask for this? You can ignore this email. Your password stays the same.',
  });

/** For an account made with Apple or Google, which has no password to reset yet. */
export const setPasswordCodeEmail = (code: string, provider: 'Apple' | 'Google') =>
  codeEmail({
    subject: 'Your Tracery password code',
    title: 'Set a password',
    intro: `Your Tracery account signs in with ${provider}, so it has no password yet. Enter this code in the app to set one, or just tap Continue with ${provider}.`,
    code,
    expires: 'It works for 15 minutes.',
    ignore: 'Didn’t ask for this? You can ignore this email. Nothing changes without the code.',
  });

/** Someone asked for a reset code, but no account uses this address. */
export function noAccountEmail(): Email {
  const title = 'No account with this email';
  const intro = 'You asked to reset a Tracery password, but we couldn’t find an account that uses this email address.';
  const next = 'You may have signed up with Apple, Google or a different email. Try those in the app, or create a new account.';
  const ignore = 'Didn’t ask for this? You can ignore this email.';
  return {
    subject: 'Your Tracery password request',
    text: `${title}\n\n${intro}\n\n${next}\n\n${ignore}\n\nTracery: ${TAGLINE}\n${SITE}`,
    html: layout({
      title,
      preview: intro,
      content: `${paragraph(intro)}
${paragraph(next, 'padding-top:16px;')}
${paragraph(ignore, `padding-top:20px;font-size:14px;line-height:22px;color:${muted};`)}`,
    }),
  };
}
