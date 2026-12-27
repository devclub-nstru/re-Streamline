import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config/env.js';
import { logger } from './monitoring.js';

let transport: Transporter | null = null;

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends email over SMTP (Mailpit in development, any SMTP provider in production).
 * Without SMTP_URL the message is logged instead, so flows still work locally.
 */
/** In tests (NODE_ENV=test), sent mail is collected here instead of being delivered. */
export const testOutbox: Mail[] = [];

export async function sendMail(mail: Mail): Promise<void> {
  if (process.env.NODE_ENV === 'test') {
    testOutbox.push(mail);
    return;
  }
  if (!config.mail.smtpUrl) {
    logger.info(`[mail] (SMTP_URL not set) to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
    return;
  }
  transport ??= nodemailer.createTransport(config.mail.smtpUrl);
  await transport.sendMail({ from: config.mail.from, ...mail });
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Simple branded HTML email with one call-to-action button. */
export function actionEmail(o: {
  heading: string;
  body: string;
  action: string;
  url: string;
  footer: string;
}) {
  const text = `${o.heading}\n\n${o.body}\n\n${o.action}: ${o.url}\n\n${o.footer}`;
  // Same look as the app: warm grey canvas, white card, ink button (design-system.css).
  const html = `<!doctype html><html><body style="margin:0;background:#f3f3f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1b1b1a">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 12px">
<table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e9e9e5">
<tr><td style="padding:28px 32px 4px;font-size:17px;font-weight:600;letter-spacing:-0.02em">streamline</td></tr>
<tr><td style="padding:18px 32px 0;font-size:26px;line-height:1.2;font-weight:400;letter-spacing:-0.02em">${escape(o.heading)}</td></tr>
<tr><td style="padding:12px 32px 24px;font-size:15px;line-height:1.6;color:#3a3a38">${escape(o.body)}</td></tr>
<tr><td style="padding:0 32px 28px"><a href="${escape(o.url)}" style="display:inline-block;background:#1b1b1a;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:10px;font-size:15px;font-weight:500">${escape(o.action)}</a></td></tr>
<tr><td style="padding:16px 32px 26px;border-top:1px solid #e9e9e5;font-size:12.5px;line-height:1.55;color:#73736e">${escape(o.footer)}<br/><span style="color:#a3a39d;word-break:break-all">${escape(o.url)}</span></td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}
