/**
 * Per-tenant Allinpay (SYB) configuration service.
 *
 * Owns reading/writing a tenant's payment credentials. Secrets (private key,
 * platform public key) are encrypted at rest via secret-crypto; this service is
 * the only place that decrypts them. Two read shapes:
 *  - `getPublicView`: safe for the admin UI — identifiers + enabled + whether
 *    each secret is set (masked), NEVER the secret values.
 *  - `getProviderConfig`: decrypts everything to build a live PaymentProvider;
 *    used only server-side at checkout/webhook time.
 *
 * Credential boundary (skill governance): secrets never leave this module in
 * plaintext except as a fully-assembled provider config, and are never logged.
 */

import { eq } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  tenantAllinpayConfigs,
  type TenantAllinpayConfig,
} from '../db/schema/index.js';
import { encryptSecret, decryptSecret } from '../security/secret-crypto.js';
import { ValidationError } from '../errors/app-error.js';
import type { AllinpaySignType } from './allinpay-sign.js';

/** Admin-facing view: no secret values, only whether they are configured. */
export interface AllinpayConfigPublicView {
  configured: boolean;
  enabled: boolean;
  cusId: string;
  appId: string;
  signType: string;
  gatewayUrl: string;
  /** True when an encrypted private key is stored. */
  hasPrivateKey: boolean;
  /** True when an encrypted platform public key is stored. */
  hasPublicKey: boolean;
}

/** Inputs to create/update a tenant's Allinpay config. */
export interface UpsertAllinpayInput {
  cusId: string;
  appId: string;
  signType?: string;
  gatewayUrl: string;
  /** New private key (plaintext). Omit to keep the existing stored key. */
  privateKey?: string;
  /** New platform public key (plaintext). Omit to keep the existing one. */
  publicKey?: string;
  enabled?: boolean;
}

/** Decrypted config ready to build a live provider (server-side only). */
export interface AllinpayProviderConfig {
  cusId: string;
  appId: string;
  signType: AllinpaySignType;
  gatewayUrl: string;
  privateKey: string;
  publicKey: string;
  enabled: boolean;
}

export interface AllinpayConfigService {
  getPublicView(tenantId: string): Promise<AllinpayConfigPublicView | null>;
  upsert(
    tenantId: string,
    input: UpsertAllinpayInput,
  ): Promise<AllinpayConfigPublicView>;
  /** Returns decrypted config, or null if absent/disabled. Server-side only. */
  getProviderConfig(tenantId: string): Promise<AllinpayProviderConfig | null>;
}

const VALID_SIGN_TYPES = new Set(['RSA', 'RSA2']);

function toPublicView(row: TenantAllinpayConfig): AllinpayConfigPublicView {
  return {
    configured: true,
    enabled: row.enabled,
    cusId: row.cusId,
    appId: row.appId,
    signType: row.signType,
    gatewayUrl: row.gatewayUrl,
    hasPrivateKey: row.privateKeyEnc !== '',
    hasPublicKey: row.publicKeyEnc !== '',
  };
}

/**
 * Builds the service. `encryptionKey` is the 32-byte AES key (from config);
 * pass null when unconfigured — any write/decrypt then fails with a clear error
 * instead of silently storing plaintext.
 */
export function createAllinpayConfigService(
  db: Database,
  encryptionKey: Buffer | null,
): AllinpayConfigService {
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
  ): Promise<TenantAllinpayConfig | undefined> {
    const [row] = await db
      .select()
      .from(tenantAllinpayConfigs)
      .where(eq(tenantAllinpayConfigs.tenantId, tenantId))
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
      const cusId = input.cusId?.trim() ?? '';
      const appId = input.appId?.trim() ?? '';
      const gatewayUrl = input.gatewayUrl?.trim() ?? '';
      const signType = (input.signType ?? 'RSA2').trim();
      const fieldErrors: Record<string, string[]> = {};
      if (!cusId) fieldErrors.cusId = ['required'];
      if (!appId) fieldErrors.appId = ['required'];
      if (!gatewayUrl) fieldErrors.gatewayUrl = ['required'];
      if (!VALID_SIGN_TYPES.has(signType)) fieldErrors.signType = ['invalid'];
      if (Object.keys(fieldErrors).length > 0) {
        throw new ValidationError('Invalid Allinpay config', fieldErrors);
      }

      const existing = await load(tenantId);
      // Secrets: encrypt new values; keep existing when omitted. Require both on
      // first creation.
      let privateKeyEnc = existing?.privateKeyEnc ?? '';
      let publicKeyEnc = existing?.publicKeyEnc ?? '';
      if (input.privateKey && input.privateKey.trim()) {
        privateKeyEnc = encryptSecret(input.privateKey.trim(), key);
      }
      if (input.publicKey && input.publicKey.trim()) {
        publicKeyEnc = encryptSecret(input.publicKey.trim(), key);
      }
      if (!privateKeyEnc || !publicKeyEnc) {
        throw new ValidationError('Invalid Allinpay config', {
          ...(!privateKeyEnc ? { privateKey: ['required'] } : {}),
          ...(!publicKeyEnc ? { publicKey: ['required'] } : {}),
        });
      }

      const values = {
        tenantId,
        cusId,
        appId,
        signType,
        gatewayUrl,
        privateKeyEnc,
        publicKeyEnc,
        enabled: input.enabled ?? existing?.enabled ?? false,
        updatedAt: new Date(),
      };

      const [row] = await db
        .insert(tenantAllinpayConfigs)
        .values(values)
        .onConflictDoUpdate({
          target: tenantAllinpayConfigs.tenantId,
          set: {
            cusId: values.cusId,
            appId: values.appId,
            signType: values.signType,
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
        cusId: row.cusId,
        appId: row.appId,
        signType: (row.signType === 'RSA' ? 'RSA' : 'RSA2') as AllinpaySignType,
        gatewayUrl: row.gatewayUrl,
        privateKey: decryptSecret(row.privateKeyEnc, key),
        publicKey: decryptSecret(row.publicKeyEnc, key),
        enabled: row.enabled,
      };
    },
  };
}
