/**
 * SMTP notifier tests — injected transport, no real network.
 *
 * Email maps to a nodemailer sendMail call; SMS delegates to the fallback.
 */

import { describe, it, expect, vi } from 'vitest';
import { createSmtpNotifier } from './smtp-notifier.js';
import type { Notifier } from './notifier.js';

describe('createSmtpNotifier', () => {
  it('sends email via transport with from/to/subject/text', async () => {
    const sendMail = vi.fn().mockResolvedValue(undefined);
    const fallback: Notifier = { sendEmail: vi.fn(), sendSms: vi.fn() };
    const notifier = createSmtpNotifier({
      host: 'smtp.example.com',
      port: 587,
      user: 'u',
      password: 'p',
      from: 'AgentCMS <no-reply@example.com>',
      smsFallback: fallback,
      transport: { sendMail } as never,
    });

    await notifier.sendEmail({ to: 'a@b.com', subject: 'Hi', body: 'code 123' });

    expect(sendMail).toHaveBeenCalledWith({
      from: 'AgentCMS <no-reply@example.com>',
      to: 'a@b.com',
      subject: 'Hi',
      text: 'code 123',
    });
  });

  it('delegates SMS to the fallback notifier', async () => {
    const sendSms = vi.fn().mockResolvedValue(undefined);
    const fallback: Notifier = { sendEmail: vi.fn(), sendSms };
    const notifier = createSmtpNotifier({
      host: 'h',
      port: 587,
      user: 'u',
      password: 'p',
      from: 'f',
      smsFallback: fallback,
      transport: { sendMail: vi.fn() } as never,
    });

    await notifier.sendSms({ to: '+100', body: 'sms code' });

    expect(sendSms).toHaveBeenCalledWith({ to: '+100', body: 'sms code' });
  });
});
