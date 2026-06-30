/**
 * Seed CLI entrypoint (`pnpm db:seed`).
 *
 * Loads config, connects to the configured database, and seeds baseline data.
 * Refuses to duplicate the default site if it already exists.
 */

import { loadConfig, loadDotEnv } from '../../config/index.js';
import { createDbClient } from '../client.js';
import { seedDatabase, defaultSiteExists } from './seed.js';

async function run(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();

  // In production the seeded super admin must NOT use the built-in dev password.
  // Require an explicit, sufficiently strong password via env.
  let seedOptions: Parameters<typeof seedDatabase>[1] = {};
  if (config.nodeEnv === 'production') {
    const password = process.env.SEED_SUPER_ADMIN_PASSWORD?.trim();
    const email = process.env.SEED_SUPER_ADMIN_EMAIL?.trim();
    if (!password || password.length < 12) {
      console.error(
        'Refusing to seed in production without SEED_SUPER_ADMIN_PASSWORD (min 12 chars). ' +
          'Set it (and optionally SEED_SUPER_ADMIN_EMAIL) to a strong secret.',
      );
      process.exit(1);
    }
    seedOptions = {
      superAdminPassword: password,
      ...(email ? { superAdminEmail: email } : {}),
    };
  }

  const client = createDbClient(config.databaseUrl, { max: 1 });
  try {
    if (await defaultSiteExists(client.db)) {
      console.log('default site already exists; skipping seed');
      return;
    }
    const result = await seedDatabase(client.db, seedOptions);
    console.log('seed complete:', {
      tenantId: result.tenantId,
      superAdminId: result.superAdminId,
      articleModelId: result.articleModelId,
    });
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error('seed failed:', err);
  process.exit(1);
});
