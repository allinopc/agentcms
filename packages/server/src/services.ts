/**
 * Server services container.
 *
 * Bundles the shared, request-independent collaborators (database, config, and
 * auth token services) so route factories receive a single typed dependency
 * object instead of reaching for globals. This keeps handlers testable: tests
 * build a container against the test database and inject deterministic clocks.
 */

import type { AppConfig } from './config/index.js';
import type { Database } from './db/client.js';
import {
  createAccessTokenService,
  type AccessTokenService,
} from './auth/access-token.js';
import {
  createRefreshTokenService,
  type RefreshTokenService,
} from './auth/refresh-token.js';
import {
  createConsoleNotifier,
  type Notifier,
} from './notifications/notifier.js';
import { createSmtpNotifier } from './notifications/smtp-notifier.js';
import {
  createSmtpConfigService,
  type SmtpConfigService,
} from './notifications/smtp-config-service.js';
import {
  createVerificationService,
  type VerificationService,
} from './frontend-auth/verification-service.js';
import {
  createMembershipService,
  type MembershipService,
} from './membership/membership-service.js';
import {
  createOrderService,
  type OrderService,
} from './order/order-service.js';
import {
  createPaymentService,
  type PaymentService,
} from './payment/payment-service.js';
import {
  createProviderRegistry,
  type ProviderRegistry,
} from './payment/payment-provider.js';
import { createStripeProvider } from './payment/stripe-provider.js';
import { createAlipayProvider } from './payment/alipay-provider.js';
import { createAllinpayProvider } from './payment/allinpay-provider.js';
import {
  createAllinpayConfigService,
  type AllinpayConfigService,
} from './payment/allinpay-config-service.js';
import {
  createStripeConfigService,
  type StripeConfigService,
} from './payment/stripe-config-service.js';
import {
  createAlipayConfigService,
  type AlipayConfigService,
} from './payment/alipay-config-service.js';
import { parseEncryptionKey } from './security/secret-crypto.js';
import { PaymentPlatform } from '@agentcms/shared';
import {
  createMediaService,
  type MediaService,
} from './media/media-service.js';
import {
  createContentEntryService,
  type ContentEntryService,
} from './content-entries/content-entry-service.js';
import {
  createLocalStorageProvider,
  type StorageProvider,
} from './storage/storage-provider.js';
import { createR2StorageProvider } from './storage/r2-storage-provider.js';
import {
  createInMemoryRevocation,
  type SessionRevocation,
} from './auth/session-revocation.js';
import { frontendUserRefreshTokens } from './db/schema/index.js';

export interface Services {
  config: AppConfig;
  db: Database;
  accessTokens: AccessTokenService;
  refreshTokens: RefreshTokenService;
  /** Refresh-token rotation for frontend (site) users. */
  frontendRefreshTokens: RefreshTokenService;
  /** Email/SMS delivery fallback (console) when a tenant has no per-site SMTP. */
  notifier: Notifier;
  /**
   * Resolves the notifier for a tenant: per-site SMTP when configured + enabled,
   * else the process-level `notifier` fallback. Email send sites use this so
   * each site can send from its own mailbox.
   */
  resolveNotifier: (tenantId: string) => Promise<Notifier>;
  /** Per-tenant SMTP credentials (encrypted at rest). */
  smtpConfig: SmtpConfigService;
  /** Email/phone verification + password-reset tokens for frontend users. */
  verifications: VerificationService;
  /** Membership grant/cancel + status derivation (Phase 3). */
  memberships: MembershipService;
  /** Order lifecycle + state machine (Phase 4). */
  orders: OrderService;
  /** Payment initiation/confirmation/callback + entitlement grant (Phase 4). */
  payments: PaymentService;
  /** Payment provider registry (manual real; others stubbed). */
  paymentProviders: ProviderRegistry;
  /** Per-tenant Allinpay (SYB) credential config (encrypted at rest). */
  allinpayConfig: AllinpayConfigService;
  /** Per-tenant Stripe credentials (encrypted at rest). */
  stripeConfig: StripeConfigService;
  /** Per-tenant Alipay credentials (encrypted at rest). */
  alipayConfig: AlipayConfigService;
  /** Media upload/list/delete (Phase 5). */
  media: MediaService;
  /** Content draft/review/publish lifecycle + scheduled-publish poller. */
  contentEntries: ContentEntryService;
  /** Instant access-token revocation (logout/ban). */
  sessionRevocation: SessionRevocation;
}

export interface CreateServicesOptions {
  config: AppConfig;
  db: Database;
  /** Injectable clock (seconds) for the access-token service. */
  nowSeconds?: () => number;
  /** Injectable clock (Date) for the refresh-token service. */
  nowDate?: () => Date;
  /** Override the notifier (e.g. a capturing sink in tests). */
  notifier?: Notifier;
  /** Override payment providers (e.g. a fake provider in tests). */
  paymentProviders?: Partial<ProviderRegistry>;
  /** Override the storage provider (e.g. an in-memory fake in tests). */
  storage?: StorageProvider;
  /**
   * Session revocation store for instant logout/ban. Defaults to an in-memory
   * store; production injects a Redis-backed one (multi-instance).
   */
  sessionRevocation?: SessionRevocation;
}

/**
 * Picks the storage backend from config: R2 when fully configured (bucket +
 * endpoint + credentials + public base url), else local disk.
 */
function createDefaultStorage(config: AppConfig): StorageProvider {
  const r2Ready =
    config.r2Bucket &&
    config.r2Endpoint &&
    config.r2AccessKeyId &&
    config.r2SecretAccessKey &&
    config.r2PublicBaseUrl;
  if (r2Ready) {
    return createR2StorageProvider({
      bucket: config.r2Bucket,
      endpoint: config.r2Endpoint,
      accessKeyId: config.r2AccessKeyId,
      secretAccessKey: config.r2SecretAccessKey,
      publicBaseUrl: config.r2PublicBaseUrl,
    });
  }
  return createLocalStorageProvider({
    baseDir: config.mediaStorageDir,
    publicPrefix: config.mediaPublicPrefix,
  });
}
/**
 * Builds the fallback notifier used when a tenant has no per-site SMTP yet.
 *
 * SMTP is configured per-site in the admin UI (encrypted at rest), never via
 * env — this product targets non-technical operators who should never touch
 * environment variables. Until a site sets up its mailbox, mail goes to the
 * console notifier (logged, never silently dropped), which also avoids a
 * bootstrap deadlock where the super-admin verification mail would need SMTP
 * that nobody has configured yet.
 */
function createFallbackNotifier(): Notifier {
  return createConsoleNotifier();
}

export function createServices(options: CreateServicesOptions): Services {
  const { config, db } = options;
  const memberships = createMembershipService({ db, now: options.nowDate });
  const orders = createOrderService({ db, now: options.nowDate });
  // successUrl/cancelUrl point at the frontend; they're user-facing redirects so
  // the frontend origin is correct here.
  const frontendBase =
    config.corsOrigins[0] === '*' ? '' : (config.corsOrigins[0] ?? '');
  // Webhooks are server-to-server callbacks from the payment gateway and must
  // hit THIS backend, not the frontend. Prefer the explicit PAYMENT_BASE_URL;
  // fall back to the frontend origin only if it's unset (logged at startup).
  const webhookBase = config.paymentBaseUrl || frontendBase;
  // Payment provider credentials are PER-TENANT (stored encrypted, configured in
  // the admin UI), never process-level env. Tests can still inject providers via
  // options.paymentProviders. The static registry holds only those test
  // overrides + manual; real providers are resolved per-tenant below.
  const paymentProviders = createProviderRegistry({
    ...(options.paymentProviders ?? {}),
  });

  // AES key for decrypting per-tenant payment credentials, from
  // APP_ENCRYPTION_KEY; null when unset, in which case the config services
  // refuse to store/decrypt rather than risk plaintext.
  const encryptionKey =
    config.appEncryptionKey !== ''
      ? parseEncryptionKey(config.appEncryptionKey)
      : null;
  const allinpayConfig = createAllinpayConfigService(db, encryptionKey);
  const stripeConfig = createStripeConfigService(db, encryptionKey);
  const alipayConfig = createAlipayConfigService(db, encryptionKey);
  const smtpConfig = createSmtpConfigService(db, encryptionKey);

  // Fallback notifier for tenants without per-site SMTP yet. Per-site SMTP is
  // configured in the admin UI (encrypted at rest); there is no env SMTP tier.
  // Until a site sets up its mailbox, mail is logged to the console (never
  // silently dropped) — see createFallbackNotifier.
  const fallbackNotifier = options.notifier ?? createFallbackNotifier();

  // Resolves the notifier for a tenant: per-site SMTP when configured + enabled,
  // else the process-level fallback. A test-injected notifier (options.notifier)
  // becomes the fallback, so existing tests keep intercepting mail unchanged.
  const resolveNotifier = async (tenantId: string): Promise<Notifier> => {
    if (options.notifier) return options.notifier;
    const cfg = await smtpConfig.getDeliveryConfig(tenantId);
    if (!cfg) return fallbackNotifier;
    return createSmtpNotifier({
      host: cfg.host,
      port: cfg.port,
      user: cfg.username,
      password: cfg.password,
      from: cfg.fromAddress,
      smsFallback: fallbackNotifier,
    });
  };

  // Resolves a live provider for a (tenant, platform) pair, used by the payment
  // service. All real providers are per-tenant; returns null to fall back to the
  // static registry (test overrides / manual).
  const resolveProvider = async (tenantId: string, platform: string) => {
    if (platform === PaymentPlatform.Allinpay) {
      const cfg = await allinpayConfig.getProviderConfig(tenantId);
      if (!cfg) return null;
      return createAllinpayProvider({
        cusId: cfg.cusId,
        appId: cfg.appId,
        privateKey: cfg.privateKey,
        publicKey: cfg.publicKey,
        signType: cfg.signType,
        gatewayUrl: cfg.gatewayUrl,
        returnUrl: `${frontendBase}/payment/success`,
        notifyUrl: `${webhookBase}/api/payment/webhook/allinpay`,
      });
    }
    if (platform === PaymentPlatform.Stripe) {
      const cfg = await stripeConfig.getProviderConfig(tenantId);
      if (!cfg) return null;
      return createStripeProvider({
        secretKey: cfg.secretKey,
        successUrl: `${frontendBase}/payment/success`,
        cancelUrl: `${frontendBase}/payment/cancel`,
      });
    }
    if (platform === PaymentPlatform.Alipay) {
      const cfg = await alipayConfig.getProviderConfig(tenantId);
      if (!cfg) return null;
      return createAlipayProvider({
        appId: cfg.appId,
        privateKey: cfg.privateKey,
        alipayPublicKey: cfg.publicKey,
        gateway: cfg.gatewayUrl,
        returnUrl: `${frontendBase}/payment/success`,
        notifyUrl: `${webhookBase}/api/payment/webhook/alipay`,
      });
    }
    return null;
  };

  const paymentSvc = createPaymentService({
    db,
    orders,
    memberships,
    providers: paymentProviders,
    resolveProvider,
    now: options.nowDate,
  });
  const storage = options.storage ?? createDefaultStorage(config);
  const sessionRevocation =
    options.sessionRevocation ??
    createInMemoryRevocation({
      ttlSeconds: config.accessTokenTtlSeconds,
      now: options.nowSeconds,
    });
  return {
    config,
    db,
    accessTokens: createAccessTokenService({
      secret: config.jwtSecret,
      ttlSeconds: config.accessTokenTtlSeconds,
      now: options.nowSeconds,
      revocation: sessionRevocation,
    }),
    refreshTokens: createRefreshTokenService({
      db,
      ttlSeconds: config.refreshTokenTtlSeconds,
      now: options.nowDate,
    }),
    frontendRefreshTokens: createRefreshTokenService({
      db,
      ttlSeconds: config.refreshTokenTtlSeconds,
      now: options.nowDate,
      table: frontendUserRefreshTokens,
    }),
    notifier: fallbackNotifier,
    resolveNotifier,
    verifications: createVerificationService({
      db,
      salt: config.apiKeySalt,
      ttlSeconds: config.verificationTtlSeconds,
      now: options.nowDate,
    }),
    memberships,
    orders,
    payments: paymentSvc,
    paymentProviders,
    allinpayConfig,
    stripeConfig,
    alipayConfig,
    smtpConfig,
    media: createMediaService({ db, storage }),
    contentEntries: createContentEntryService(db),
    sessionRevocation,
  };
}
