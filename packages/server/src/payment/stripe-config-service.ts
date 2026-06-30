/**
 * Per-tenant Stripe configuration service.
 *
 * Owns reading/writing a tenant's Stripe credentials. Both the secret API key
 * and the webhook signing secret are encrypted at rest via secret-crypto; this
 * service is the only place that decrypts them. Two read shapes:
 *  - `getPublicView`: safe for the admin UI — enabled + whether each secret is
 *    set (masked), NEVER the secret values.
 *  - `getProviderConfig`: decrypts everything to build a live provider / verify
 *    a webhook; used only server-side.
 *
 * Mirrors the Allinpay config service (the per-tenant credential template).
 */

import { eq } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  tenantStripeConfigs,
  type TenantStripeConfig,
} from '../db/schema/index.js';
import { encryptSecret, decryptSecret } from '../security/secret-crypto.js';
import { ValidationError } from '../errors/app-error.js';

/** Admin-facing view: no secret values, only whether they are configured. */
export interface StripeConfigPublicView {
  configured: boolean;
  enabled: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
}

/** Inputs to create/update a tenant's Stripe config. */
export interface UpsertStripeInput {
  /** New secret key (plaintext). Omit to keep the existing stored key. */
  secretKey?: string;
  /** New webhook secret (plaintext). Omit to keep the existing one. */
  webhookSecret?: string;
  enabled?: boolean;
}

/** Decrypted config (server-side only). */
export interface StripeProviderConfig {
  secretKey: string;
  webhookSecret: string;
  enabled: boolean;
}

export interface StripeConfigService {
  getPublicView(tenantId: string): Promise<StripeConfigPublicView | null>;
  upsert(
    tenantId: string,
    input: UpsertStripeInput,
  ): Promise<StripeConfigPublicView>;
  /** Returns decrypted config, or null if absent/disabled. Server-side only. */
  getProviderConfig(tenantId: string): Promise<StripeProviderConfig | null>;
}

function toPublicView(row: TenantStripeConfig): StripeConfigPublicView {
  return {
    configured: true,
    enabled: row.enabled,
    hasSecretKey: row.secretKeyEnc !== '',
    hasWebhookSecret: row.webhookSecretEnc !== '',
  };
}

export function createStripeConfigService(
  db: Database,
  encryptionKey: Buffer | null,
): StripeConfigService {
  function requireKey(): Buffer {
    if (!encryptionKey) {
      throw new ValidationError(
        'Server is missing APP_ENCRYPTION_KEY; cannot store payment credentials securely',
        { server: ['encryption_key_missing'] },
      );
    }
    return encryptionKey;
  }

  async function load(
    tenantId: string,
  ): Promise<TenantStripeConfig | undefined> {
    const [row] = await db
      .select()
      .from(tenantStripeConfigs)
      .where(eq(tenantStripeConfigs.tenantId, tenantId))
      .limit(1);
    return row;
  }

  return {
    async getPublicView(tenantId) {
      const row = await load(tenantId);
      return row ? toPublicView(row) : null;
    },

    async upsert(tenantId, input) {
      const key = requireKey();
      const existing = await load(tenantId);
      // Secrets: encrypt new values; keep existing when omitted. Require both on
      // first creation.
      let secretKeyEnc = existing?.secretKeyEnc ?? '';
      let webhookSecretEnc = existing?.webhookSecretEnc ?? '';
      if (input.secretKey && input.secretKey.trim()) {
        secretKeyEnc = encryptSecret(input.secretKey.trim(), key);
      }
      if (input.webhookSecret && input.webhookSecret.trim()) {
        webhookSecretEnc = encryptSecret(input.webhookSecret.trim(), key);
      }
      if (!secretKeyEnc || !webhookSecretEnc) {
        throw new ValidationError('Invalid Stripe config', {
          ...(!secretKeyEnc ? { secretKey: ['required'] } : {}),
          ...(!webhookSecretEnc ? { webhookSecret: ['required'] } : {}),
        });
      }

      const values = {
        tenantId,
        secretKeyEnc,
        webhookSecretEnc,
        enabled: input.enabled ?? existing?.enabled ?? false,
        updatedAt: new Date(),
      };

      const [row] = await db
        .insert(tenantStripeConfigs)
        .values(values)
        .onConflictDoUpdate({
          target: tenantStripeConfigs.tenantId,
          set: {
            secretKeyEnc: values.secretKeyEnc,
            webhookSecretEnc: values.webhookSecretEnc,
            enabled: values.enabled,
            updatedAt: values.updatedAt,
          },
        })
        .returning();
      return toPublicView(row!);
    },

    async getProviderConfig(tenantId) {
      const row = await load(tenantId);
      if (!row || !row.enabled) return null;
      const key = requireKey();
      return {
        secretKey: decryptSecret(row.secretKeyEnc, key),
        webhookSecret: decryptSecret(row.webhookSecretEnc, key),
        enabled: row.enabled,
      };
    },
  };
}
