import { describe, it, expect } from 'vitest';
import { loadConfig, ConfigError, type EnvSource } from './config.js';

/** A complete, valid development environment. */
function devEnv(overrides: EnvSource = {}): EnvSource {
  return {
    NODE_ENV: 'development',
    SERVER_PORT: '3000',
    DATABASE_URL: 'postgres://agentcms:agentcms@localhost:5432/agentcms',
    REDIS_URL: 'redis://localhost:6379',
    JWT_SECRET: 'dev-access-secret',
    REFRESH_TOKEN_SECRET: 'dev-refresh-secret',
    API_KEY_SALT: 'dev-api-key-salt',
    ...overrides,
  };
}

/** A complete, valid test environment. */
function testEnv(overrides: EnvSource = {}): EnvSource {
  return {
    NODE_ENV: 'test',
    TEST_DATABASE_URL:
      'postgres://agentcms:agentcms@localhost:5432/agentcms_test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_SECRET: 'test-access-secret',
    REFRESH_TOKEN_SECRET: 'test-refresh-secret',
    API_KEY_SALT: 'test-api-key-salt',
    ...overrides,
  };
}

describe('loadConfig', () => {
  it('loads a complete development configuration', () => {
    const config = loadConfig(devEnv());
    expect(config.nodeEnv).toBe('development');
    expect(config.port).toBe(3000);
    expect(config.databaseUrl).toContain('agentcms');
    expect(config.redisUrl).toBe('redis://localhost:6379');
    expect(config.jwtSecret).toBe('dev-access-secret');
    expect(config.refreshTokenSecret).toBe('dev-refresh-secret');
    expect(config.apiKeySalt).toBe('dev-api-key-salt');
  });

  it('defaults the port to 3000 when SERVER_PORT is absent', () => {
    const config = loadConfig(devEnv({ SERVER_PORT: undefined }));
    expect(config.port).toBe(3000);
  });

  it('rejects an out-of-range port', () => {
    expect(() => loadConfig(devEnv({ SERVER_PORT: '70000' }))).toThrow(
      ConfigError,
    );
  });

  it('fails when DATABASE_URL is missing', () => {
    expect(() => loadConfig(devEnv({ DATABASE_URL: undefined }))).toThrow(
      ConfigError,
    );
    try {
      loadConfig(devEnv({ DATABASE_URL: undefined }));
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).issues.join(' ')).toContain('DATABASE_URL');
    }
  });

  it('fails when JWT_SECRET is missing', () => {
    expect(() => loadConfig(devEnv({ JWT_SECRET: undefined }))).toThrow(
      ConfigError,
    );
    try {
      loadConfig(devEnv({ JWT_SECRET: '' }));
    } catch (err) {
      expect((err as ConfigError).issues.join(' ')).toContain('JWT_SECRET');
    }
  });

  it('fails when REFRESH_TOKEN_SECRET or API_KEY_SALT is missing', () => {
    expect(() =>
      loadConfig(devEnv({ REFRESH_TOKEN_SECRET: undefined })),
    ).toThrow(ConfigError);
    expect(() => loadConfig(devEnv({ API_KEY_SALT: undefined }))).toThrow(
      ConfigError,
    );
  });

  it('aggregates multiple missing fields into one error', () => {
    try {
      loadConfig(devEnv({ DATABASE_URL: undefined, JWT_SECRET: undefined }));
      throw new Error('expected ConfigError');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).issues.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('loadConfig test-environment isolation', () => {
  it('uses TEST_DATABASE_URL and asserts it contains "test"', () => {
    const config = loadConfig(testEnv());
    expect(config.nodeEnv).toBe('test');
    expect(config.databaseUrl).toContain('test');
  });

  it('rejects a test database URL that does not contain "test"', () => {
    expect(() =>
      loadConfig(
        testEnv({
          TEST_DATABASE_URL:
            'postgres://agentcms:agentcms@localhost:5432/agentcms',
        }),
      ),
    ).toThrow(ConfigError);
  });

  it('fails when TEST_DATABASE_URL is missing in test env', () => {
    expect(() => loadConfig(testEnv({ TEST_DATABASE_URL: undefined }))).toThrow(
      ConfigError,
    );
  });
});

describe('loadConfig production hardening', () => {
  /** A complete, valid production environment with strong secrets. */
  function prodEnv(overrides: EnvSource = {}): EnvSource {
    return {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://agentcms:agentcms@db:5432/agentcms',
      REDIS_URL: 'redis://:pw@redis:6379',
      JWT_SECRET: 'x'.repeat(32),
      REFRESH_TOKEN_SECRET: 'y'.repeat(32),
      API_KEY_SALT: 'z'.repeat(32),
      ...overrides,
    };
  }

  it('accepts production secrets of sufficient length', () => {
    const config = loadConfig(prodEnv());
    expect(config.nodeEnv).toBe('production');
  });

  it('rejects a short JWT_SECRET in production', () => {
    expect(() => loadConfig(prodEnv({ JWT_SECRET: 'tooshort' }))).toThrow(
      ConfigError,
    );
  });

  it('rejects a short API_KEY_SALT in production', () => {
    let thrown: unknown;
    try {
      loadConfig(prodEnv({ API_KEY_SALT: 'short' }));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(ConfigError);
    expect((thrown as ConfigError).issues.join(' ')).toContain('API_KEY_SALT');
  });

  it('does not enforce secret length outside production', () => {
    // Dev fixtures use short, readable secrets — must remain valid.
    expect(() => loadConfig(devEnv({ JWT_SECRET: 'short' }))).not.toThrow();
  });

  it('parses and trims PAYMENT_BASE_URL', () => {
    const config = loadConfig(
      prodEnv({ PAYMENT_BASE_URL: 'https://api.example.com/' }),
    );
    expect(config.paymentBaseUrl).toBe('https://api.example.com');
  });

  it('defaults PAYMENT_BASE_URL to empty when unset', () => {
    expect(loadConfig(prodEnv()).paymentBaseUrl).toBe('');
  });
});
