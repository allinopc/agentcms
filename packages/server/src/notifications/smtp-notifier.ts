/**
 * SMTP email notifier.
 *
 * Sends real email via nodemailer when SMTP is configured. SMS is not wired to
 * a provider yet (pending a gateway decision), so it delegates to a fallback
 * notifier — the console notifier in practice — keeping SMS flows working in a
 * dev tier without silently dropping messages.
 */

import { createTransport, type Transporter } from 'nodemailer';
import type { EmailMessage, SmsMessage, Notifier } from './notifier.js';

export interface SmtpOptions {
  host: string;
  port: number;
  user: string;
  password: string;
  /** From address for outgoing mail. */
  from: string;
  /** Handles SMS until a real gateway is configured (console tier). */
  smsFallback: Notifier;
  /** Injectable transport for tests. */
  transport?: Transporter;
}

/** Builds a notifier that sends email over SMTP and delegates SMS. */
export function createSmtpNotifier(options: SmtpOptions): Notifier {
  const transport =
    options.transport ??
    createTransport({
      host: options.host,
      port: options.port,
      // 465 is implicit TLS; other ports use STARTTLS.
      secure: options.port === 465,
      auth: { user: options.user, pass: options.password },
    });

  return {
    async sendEmail(message: EmailMessage) {
      await transport.sendMail({
        from: options.from,
        to: message.to,
        subject: message.subject,
        text: message.body,
      });
    },
    async sendSms(message: SmsMessage) {
      await options.smsFallback.sendSms(message);
    },
  };
}
