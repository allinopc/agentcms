/**
 * Notification delivery (Phase 2).
 *
 * Email/SMS delivery is abstracted behind a small `Notifier` interface so the
 * verification + password-reset flows depend on an interface, not a concrete
 * provider. Phase-2 ships only the development-tier console notifier: it logs
 * the message instead of sending it, so the full verify/reset logic is testable
 * without a real mail/SMS account. Real providers (SMTP/Resend, an SMS gateway)
 * plug in later by implementing this interface.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
}

export interface SmsMessage {
  to: string;
  body: string;
}

export interface Notifier {
  sendEmail(message: EmailMessage): Promise<void>;
  sendSms(message: SmsMessage): Promise<void>;
}

/**
 * Fire a notifier send as best-effort: the verification/reset token is already
 * persisted before we try to deliver it, so a delivery failure (misconfigured
 * SMTP, gateway down) must NOT roll back or 500 the request — that would leave a
 * committed row (a half-created account, or an email already flipped to
 * pending_verification) with the caller told it failed. We log and move on; the
 * user can re-request delivery. Returns whether delivery succeeded so callers
 * may surface a soft "couldn't send right now" hint if they want.
 */
export async function deliverBestEffort(
  send: () => Promise<void>,
  onError?: (err: unknown) => void,
): Promise<boolean> {
  try {
    await send();
    return true;
  } catch (err) {
    onError?.(err);
    return false;
  }
}

/**
 * Development-tier notifier: writes the message to the sink instead of sending.
 * Never transmits anything off-box — safe for local + test environments.
 */
export function createConsoleNotifier(
  sink: (line: string) => void = (line) => console.info(line),
): Notifier {
  return {
    async sendEmail(message) {
      sink(
        `[notifier:email] to=${message.to} subject=${JSON.stringify(
          message.subject,
        )} body=${JSON.stringify(message.body)}`,
      );
    },
    async sendSms(message) {
      sink(
        `[notifier:sms] to=${message.to} body=${JSON.stringify(message.body)}`,
      );
    },
  };
}
