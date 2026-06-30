/**
 * Centralized environment configuration.
 *
 * All process.env reads happen here so the rest of the server consumes a typed,
 * validated config object. Missing or invalid required values fail fast with a
 * clear, aggregated error instead of surfacing as undefined deep in the app.
 */

/** Recognized runtime environments. */
export type NodeEnv = 'development' | 'test' | 'production';

export interface AppConfig {
  nodeEnv: NodeEnv;
  /** HTTP port the server listens on. */
  port: number;
  /** PostgreSQL connection string (test env resolves to TEST_DATABASE_URL). */
  databaseUrl: string;
  /** Redis connection string. */
  redisUrl: string;
  /** Secret for signing JWT access tokens. */
  jwtSecret: string;
  /** Secret for signing/refresh-token operations. */
  refreshTokenSecret: string;
  /** Salt mixed in when hashing Agent API keys before storage. */
  apiKeySalt: string;
  /**
   * 32-byte key (hex or base64) for AES-256-GCM encryption of secrets at rest
   * (e.g. per-tenant payment credentials). Empty when not configured — features
   * that require it fail with a clear error rather than storing plaintext.
   */
  appEncryptionKey: string;
  /** Access token lifetime in seconds (default 900 = 15 min). */
  accessTokenTtlSeconds: number;
  /** Refresh token lifetime in seconds (default 2592000 = 30 days). */
  refreshTokenTtlSeconds: number;
  /**
   * Frontend-user verification / password-reset token lifetime in seconds
   * (default 86400 = 24h).
   */
  verificationTtlSeconds: number;
  /** Local media storage directory (default "./var/media"). */
  mediaStorageDir: string;
  /** URL prefix the app serves stored media under (default "/media"). */
  mediaPublicPrefix: string;
  /**
   * Allowed CORS origins. Comma-separated list, or "*" for any (default).
   * Production should set an explicit allow-list.
   */
  corsOrigins: string[];
  /**
   * Max login/credential-endpoint requests per IP per minute (brute-force cap).
   * Defaults to 10; raise via AUTH_RATE_LIMIT_MAX only for trusted environments
   * like an E2E test backend. Keep it low in production.
   */
  authRateLimitMax: number;
  /** R2/S3 bucket name. Empty when R2 is not configured (falls back to disk). */
  r2Bucket: string;
  /** R2/S3 endpoint URL (e.g. https://<account>.r2.cloudflarestorage.com). */
  r2Endpoint: string;
  /** R2/S3 access key id. */
  r2AccessKeyId: string;
  /** R2/S3 secret access key. */
  r2SecretAccessKey: string;
  /** Public base URL objects are served from (bucket's public domain/CDN). */
  r2PublicBaseUrl: string;
  /**
   * Public base URL of THIS backend, used to build payment provider webhook
   * (server-to-server callback) URLs. Must be reachable by the payment gateway.
   * Falls back to the first CORS origin when unset, but that is the frontend
   * origin and is usually wrong for webhooks — set it explicitly in production.
   */
  paymentBaseUrl: string;
}

/** Raw environment source; defaults to process.env but injectable for tests. */
export type EnvSource = Record<string, string | undefined>;

/** Thrown when required configuration is missing or invalid. */
export class ConfigError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`Invalid environment configuration:\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

const DEFAULT_PORT = 3000;
const DEFAULT_ACCESS_TOKEN_TTL = 900; // 15 minutes
const DEFAULT_REFRESH_TOKEN_TTL = 2592000; // 30 days
const DEFAULT_VERIFICATION_TTL = 86400; // 24 hours
/** Minimum length for cryptographic secrets in production. */
const MIN_PROD_SECRET_LENGTH = 32;

function parseNodeEnv(value: string | undefined): NodeEnv {
  if (value === 'test' || value === 'production') return value;
  // Anything else (including undefined) is treated as development.
  return 'development';
}

function parsePositiveInt(
  value: string | undefined,
  fallback: number,
  key: string,
  issues: string[],
): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    issues.push(`${key} must be a positive integer, got "${value}"`);
    return fallback;
  }
  return parsed;
}

function parsePort(value: string | undefined, issues: string[]): number {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    issues.push(
      `SERVER_PORT must be an integer between 1 and 65535, got "${value}"`,
    );
    return DEFAULT_PORT;
  }
  return port;
}

function requireValue(env: EnvSource, key: string, issues: string[]): string {
  const value = env[key];
  if (value === undefined || value.trim() === '') {
    issues.push(`${key} is required but missing or empty`);
    return '';
  }
  return value;
}

/**
 * Builds and validates the application config from an env source.
 *
 * Test-environment guard: when NODE_ENV=test, the resolved database URL is read
 * from TEST_DATABASE_URL and must contain "test" so the suite can never connect
 * to a development or production database.
 */
export function loadConfig(env: EnvSource = process.env): AppConfig {
  const issues: string[] = [];
  const nodeEnv = parseNodeEnv(env.NODE_ENV);
  const port = parsePort(env.SERVER_PORT, issues);

  // Database: test env uses an isolated TEST_DATABASE_URL.
  let databaseUrl: string;
  if (nodeEnv === 'test') {
    databaseUrl = requireValue(env, 'TEST_DATABASE_URL', issues);
    if (databaseUrl !== '' && !databaseUrl.includes('test')) {
      issues.push(
        'TEST_DATABASE_URL must contain "test" to avoid using a development or production database',
      );
    }
  } else {
    databaseUrl = requireValue(env, 'DATABASE_URL', issues);
  }

  const redisUrl = requireValue(env, 'REDIS_URL', issues);
  const jwtSecret = requireValue(env, 'JWT_SECRET', issues);
  const refreshTokenSecret = requireValue(env, 'REFRESH_TOKEN_SECRET', issues);
  const apiKeySalt = requireValue(env, 'API_KEY_SALT', issues);
  // Optional: only required by features that encrypt secrets at rest (payment
  // credentials). Validated at point of use, not here, so the server still
  // starts for deployments that don't use those features.
  const appEncryptionKey = env.APP_ENCRYPTION_KEY?.trim() ?? '';
  const accessTokenTtlSeconds = parsePositiveInt(
    env.ACCESS_TOKEN_TTL_SECONDS,
    DEFAULT_ACCESS_TOKEN_TTL,
    'ACCESS_TOKEN_TTL_SECONDS',
    issues,
  );
  const refreshTokenTtlSeconds = parsePositiveInt(
    env.REFRESH_TOKEN_TTL_SECONDS,
    DEFAULT_REFRESH_TOKEN_TTL,
    'REFRESH_TOKEN_TTL_SECONDS',
    issues,
  );
  const verificationTtlSeconds = parsePositiveInt(
    env.VERIFICATION_TTL_SECONDS,
    DEFAULT_VERIFICATION_TTL,
    'VERIFICATION_TTL_SECONDS',
    issues,
  );
  const mediaStorageDir =
    env.MEDIA_STORAGE_DIR && env.MEDIA_STORAGE_DIR.trim() !== ''
      ? env.MEDIA_STORAGE_DIR
      : './var/media';
  const mediaPublicPrefix =
    env.MEDIA_PUBLIC_PREFIX && env.MEDIA_PUBLIC_PREFIX.trim() !== ''
      ? env.MEDIA_PUBLIC_PREFIX
      : '/media';
  const corsOrigins =
    env.CORS_ORIGINS && env.CORS_ORIGINS.trim() !== ''
      ? env.CORS_ORIGINS.split(',')
          .map((o) => o.trim())
          .filter((o) => o !== '')
      : ['*'];

  const authRateLimitMax = parsePositiveInt(
    env.AUTH_RATE_LIMIT_MAX,
    10,
    'AUTH_RATE_LIMIT_MAX',
    issues,
  );

  const r2Bucket = env.R2_BUCKET?.trim() ?? '';
  const r2Endpoint = env.R2_ENDPOINT?.trim() ?? '';
  const r2AccessKeyId = env.R2_ACCESS_KEY_ID?.trim() ?? '';
  const r2SecretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim() ?? '';
  const r2PublicBaseUrl = (env.R2_PUBLIC_BASE_URL?.trim() ?? '').replace(
    /\/+$/,
    '',
  );
  const paymentBaseUrl = (env.PAYMENT_BASE_URL?.trim() ?? '').replace(
    /\/+$/,
    '',
  );

  // Production hardening: cryptographic secrets must be long enough to resist
  // brute force. Dev/test keep short, readable fixtures.
  if (nodeEnv === 'production') {
    const secretChecks: Array<[string, string]> = [
      ['JWT_SECRET', jwtSecret],
      ['REFRESH_TOKEN_SECRET', refreshTokenSecret],
      ['API_KEY_SALT', apiKeySalt],
    ];
    for (const [key, value] of secretChecks) {
      if (value !== '' && value.length < MIN_PROD_SECRET_LENGTH) {
        issues.push(
          `${key} must be at least ${MIN_PROD_SECRET_LENGTH} characters in production`,
        );
      }
    }
  }

  if (issues.length > 0) {
    throw new ConfigError(issues);
  }

  return {
    nodeEnv,
    port,
    databaseUrl,
    redisUrl,
    jwtSecret,
    refreshTokenSecret,
    apiKeySalt,
    appEncryptionKey,
    accessTokenTtlSeconds,
    refreshTokenTtlSeconds,
    verificationTtlSeconds,
    mediaStorageDir,
    mediaPublicPrefix,
    corsOrigins,
    authRateLimitMax,
    r2Bucket,
    r2Endpoint,
    r2AccessKeyId,
    r2SecretAccessKey,
    r2PublicBaseUrl,
    paymentBaseUrl,
  };
}
