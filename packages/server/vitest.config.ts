import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Force the test environment so any config loaded without an explicit env
    // source resolves TEST_DATABASE_URL and never touches the dev database.
    env: {
      NODE_ENV: 'test',
    },
    // Integration tests share one test database and truncate between cases.
    // Run test files serially in a single fork so their truncation does not
    // race across files.
    fileParallelism: false,
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
  },
});
