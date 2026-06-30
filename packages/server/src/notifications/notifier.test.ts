/**
 * deliverBestEffort tests.
 *
 * The verification/reset token is persisted before delivery, so a notifier
 * throw must be swallowed (logged via onError) and never propagate — otherwise
 * a committed row (half-created account, email flipped to pending_verification)
 * would surface to the caller as a 500.
 */

import { describe, it, expect, vi } from 'vitest';
import { deliverBestEffort } from './notifier.js';

describe('deliverBestEffort', () => {
  it('returns true and does not call onError when send succeeds', async () => {
    const onError = vi.fn();
    const ok = await deliverBestEffort(async () => {}, onError);
    expect(ok).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('swallows a throw, returns false, and reports via onError', async () => {
    const boom = new Error('SMTP connection refused');
    const onError = vi.fn();
    const ok = await deliverBestEffort(async () => {
      throw boom;
    }, onError);
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledWith(boom);
  });

  it('never rejects even without an onError handler', async () => {
    await expect(
      deliverBestEffort(async () => {
        throw new Error('boom');
      }),
    ).resolves.toBe(false);
  });
});
