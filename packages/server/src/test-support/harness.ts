/**
 * Integration test harness.
 *
 * Builds a Services container + Hono app bound to the isolated test database,
 * using the real config (forced to NODE_ENV=test). Returns helpers tests use to
 * drive the app via in-memory `app.request()` and to clean up.
 */

import { loadConfig, loadDotEnv } from '../config/index.js';
import { createDbClient, type DbClient } from '../db/client.js';
import { createServices, type Services } from '../services.js';
import { createApp } from '../app.js';
import type { Hono } from 'hono';
import type { AppBindings } from '../http/context.js';
import type { Notifier } from '../notifications/notifier.js';
import type { ProviderRegistry } from '../payment/payment-provider.js';

export interface TestHarness {
  app: Hono<AppBindings>;
  services: Services;
  client: DbClient;
  close: () => Promise<void>;
}

/** Builds an app + services bound to the test database. */
export function createTestHarness(overrides?: {
  nowDate?: () => Date;
  nowSeconds?: () => number;
  notifier?: Notifier;
  paymentProviders?: Partial<ProviderRegistry>;
}): TestHarness {
  loadDotEnv();
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
  const client = createDbClient(config.databaseUrl, { max: 3 });
  const services = createServices({
    config,
    db: client.db,
    nowDate: overrides?.nowDate,
    nowSeconds: overrides?.nowSeconds,
    notifier: overrides?.notifier,
    paymentProviders: overrides?.paymentProviders,
  });
  const app = createApp({ environment: 'test', services });
  return {
    app,
    services,
    client,
    close: () => client.close(),
  };
}
