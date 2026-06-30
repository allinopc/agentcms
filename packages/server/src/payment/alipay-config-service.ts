/**
 * Per-tenant Alipay configuration service.
 *
 * Owns reading/writing a tenant's Alipay credentials. The private key and
 * platform public key are encrypted at rest via secret-crypto; this service is
 * the only place that decrypts them. `appId`/`gatewayUrl` are identifiers and
 * stored as-is for display. Two read shapes:
 *  - `getPublicView`: safe for the admin UI — identifiers + enabled + whether
 *    each secret is set (masked), NEVER the secret values.
 *  - `getProviderConfig`: decrypts everything to build a live provider / verify
 *    a notify; used only server-side.
 *
 * Mirrors the Allinpay config service (the per-tenant credential template).
 */

import { eq } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  tenantAlipayConfigs,
  type TenantAlipayConfig,
} from '../db/schema/index.js';
import { encryptSecret, decryptSecret } from '../security/secret-crypto.js';
import { ValidationError } from '../errors/app-error.js';

/** Admin-facing view: no secret values, only whether they are configured. */
export interface AlipayConfigPublicView {
  configured: boolean;
  enabled: boolean;
  appId: string;
  gatewayUrl: string;
  hasPrivateKey: boolean;
  hasPublicKey: boolean;
}

/** Inputs to create/update a tenant's Alipay config. */
export interface UpsertAlipayInput {
  appId: string;
  gatewayUrl: string;
  /** New private key (plaintext). Omit to keep the existing stored key. */
  privateKey?: string;
  /** New platform public key (plaintext). Omit to keep the existing one. */
  publicKey?: string;
  enabled?: boolean;
}

/** Decrypted config (server-side only). */
export interface AlipayProviderConfig {
  appId: string;
  gatewayUrl: string;
  privateKey: string;
  publicKey: string;
  enabled: boolean;
}

export interface AlipayConfigService {
  getPublicView(tenantId: string): Promise<AlipayConfigPublicView | null>;
  upsert(
    tenantId: string,
    input: UpsertAlipayInput,
  ): Promise<AlipayConfigPublicView>;
  /** Returns decrypted config, or null if absent/disabled. Server-side only. */
  getProviderConfig(tenantId: string): Promise<AlipayProviderConfig | null>;
}

function toPublicView(row: TenantAlipayConfig): AlipayConfigPublicView {
  return {
    configured: true,
    enabled: row.enabled,
    appId: row.appId,
    gatewayUrl: row.gatewayUrl,
    hasPrivateKey: row.privateKeyEnc !== '',
    hasPublicKey: row.publicKeyEnc !== '',
  };
}

export function createAlipayConfigService(
  db: Database,
  encryptionKey: Buffer | null,
): AlipayConfigService {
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
  ): Promise<TenantAlipayConfig | undefined> {
    const [row] = await db
      .select()
      .from(tenantAlipayConfigs)
      .where(eq(tenantAlipayConfigs.tenantId, tenantId))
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
      const appId = input.appId?.trim() ?? '';
      const gatewayUrl = input.gatewayUrl?.trim() ?? '';
      const fieldErrors: Record<string, string[]> = {};
      if (!appId) fieldErrors.appId = ['required'];
      if (!gatewayUrl) fieldErrors.gatewayUrl = ['required'];
      if (Object.keys(fieldErrors).length > 0) {
        throw new ValidationError('Invalid Alipay config', fieldErrors);
      }

      const existing = await load(tenantId);
      let privateKeyEnc = existing?.privateKeyEnc ?? '';
      let publicKeyEnc = existing?.publicKeyEnc ?? '';
      if (input.privateKey && input.privateKey.trim()) {
        privateKeyEnc = encryptSecret(input.privateKey.trim(), key);
      }
      if (input.publicKey && input.publicKey.trim()) {
        publicKeyEnc = encryptSecret(input.publicKey.trim(), key);
      }
      if (!privateKeyEnc || !publicKeyEnc) {
        throw new ValidationError('Invalid Alipay config', {
          ...(!privateKeyEnc ? { privateKey: ['required'] } : {}),
          ...(!publicKeyEnc ? { publicKey: ['required'] } : {}),
        });
      }

      const values = {
        tenantId,
        appId,
        gatewayUrl,
        privateKeyEnc,
        publicKeyEnc,
        enabled: input.enabled ?? existing?.enabled ?? false,
        updatedAt: new Date(),
      };

      const [row] = await db
        .insert(tenantAlipayConfigs)
        .values(values)
        .onConflictDoUpdate({
          target: tenantAlipayConfigs.tenantId,
          set: {
            appId: values.appId,
            gatewayUrl: values.gatewayUrl,
            privateKeyEnc: values.privateKeyEnc,
            publicKeyEnc: values.publicKeyEnc,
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
        appId: row.appId,
        gatewayUrl: row.gatewayUrl,
        privateKey: decryptSecret(row.privateKeyEnc, key),
        publicKey: decryptSecret(row.publicKeyEnc, key),
        enabled: row.enabled,
      };
    },
  };
}
