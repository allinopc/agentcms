/**
 * Per-tenant SMTP configuration service.
 *
 * Owns reading/writing a tenant's outbound email settings. The SMTP password is
 * encrypted at rest via secret-crypto; this service is the only place that
 * decrypts it. Two read shapes:
 *  - `getPublicView`: safe for the admin UI — connection settings + enabled +
 *    whether a password is set (masked), NEVER the password value.
 *  - `getDeliveryConfig`: decrypts the password to build a live SMTP notifier;
 *    used only server-side. Returns null when absent or disabled.
 *
 * Mirrors the Allinpay config service (the per-tenant credential template).
 */

import { eq } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  tenantSmtpConfigs,
  type TenantSmtpConfig,
} from '../db/schema/index.js';
import { encryptSecret, decryptSecret } from '../security/secret-crypto.js';
import { ValidationError } from '../errors/app-error.js';

/** Admin-facing view: no password value, only whether one is configured. */
export interface SmtpConfigPublicView {
  configured: boolean;
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  fromAddress: string;
  hasPassword: boolean;
}

/** Inputs to create/update a tenant's SMTP config. */
export interface UpsertSmtpInput {
  host: string;
  port?: number;
  username?: string;
  fromAddress: string;
  /** New password (plaintext). Omit to keep the existing stored password. */
  password?: string;
  enabled?: boolean;
}

/** Decrypted config ready to build a notifier (server-side only). */
export interface SmtpDeliveryConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  fromAddress: string;
  enabled: boolean;
}

export interface SmtpConfigService {
  getPublicView(tenantId: string): Promise<SmtpConfigPublicView | null>;
  upsert(
    tenantId: string,
    input: UpsertSmtpInput,
  ): Promise<SmtpConfigPublicView>;
  /** Returns decrypted config, or null if absent/disabled. Server-side only. */
  getDeliveryConfig(tenantId: string): Promise<SmtpDeliveryConfig | null>;
}

const DEFAULT_PORT = 587;

function toPublicView(row: TenantSmtpConfig): SmtpConfigPublicView {
  return {
    configured: true,
    enabled: row.enabled,
    host: row.host,
    port: row.port,
    username: row.username,
    fromAddress: row.fromAddress,
    hasPassword: row.passwordEnc !== '',
  };
}

export function createSmtpConfigService(
  db: Database,
  encryptionKey: Buffer | null,
): SmtpConfigService {
  function requireKey(): Buffer {
    if (!encryptionKey) {
      throw new ValidationError(
        'Server is missing APP_ENCRYPTION_KEY; cannot store SMTP credentials securely',
        { server: ['encryption_key_missing'] },
      );
    }
    return encryptionKey;
  }

  async function load(
    tenantId: string,
  ): Promise<TenantSmtpConfig | undefined> {
    const [row] = await db
      .select()
      .from(tenantSmtpConfigs)
      .where(eq(tenantSmtpConfigs.tenantId, tenantId))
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
      const host = input.host?.trim() ?? '';
      const fromAddress = input.fromAddress?.trim() ?? '';
      const username = input.username?.trim() ?? '';
      const port = input.port ?? DEFAULT_PORT;
      const fieldErrors: Record<string, string[]> = {};
      if (!host) fieldErrors.host = ['required'];
      if (!fromAddress) fieldErrors.fromAddress = ['required'];
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        fieldErrors.port = ['invalid'];
      if (Object.keys(fieldErrors).length > 0) {
        throw new ValidationError('Invalid SMTP config', fieldErrors);
      }

      const existing = await load(tenantId);
      // Password: encrypt a new value; keep existing when omitted. Empty is
      // allowed (unauthenticated relay), so this is not required on creation.
      let passwordEnc = existing?.passwordEnc ?? '';
      if (input.password && input.password.trim()) {
        passwordEnc = encryptSecret(input.password.trim(), key);
      }

      const values = {
        tenantId,
        host,
        port,
        username,
        passwordEnc,
        fromAddress,
        enabled: input.enabled ?? existing?.enabled ?? false,
        updatedAt: new Date(),
      };

      const [row] = await db
        .insert(tenantSmtpConfigs)
        .values(values)
        .onConflictDoUpdate({
          target: tenantSmtpConfigs.tenantId,
          set: {
            host: values.host,
            port: values.port,
            username: values.username,
            passwordEnc: values.passwordEnc,
            fromAddress: values.fromAddress,
            enabled: values.enabled,
            updatedAt: values.updatedAt,
          },
        })
        .returning();
      return toPublicView(row!);
    },

    async getDeliveryConfig(tenantId) {
      const row = await load(tenantId);
      if (!row || !row.enabled) return null;
      const key = requireKey();
      return {
        host: row.host,
        port: row.port,
        username: row.username,
        password: row.passwordEnc ? decryptSecret(row.passwordEnc, key) : '',
        fromAddress: row.fromAddress,
        enabled: row.enabled,
      };
    },
  };
}
