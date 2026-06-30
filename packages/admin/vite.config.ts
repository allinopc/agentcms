/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Admin SPA build + test config. The dev server proxies API calls to the
// backend so the app can call `/api/*` without CORS during development.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Trailing slash matters: a bare '/api' also matches SPA routes like
      // '/api-keys' and would proxy them to the backend (404 JSON instead of
      // the app). '/api/' only proxies real API calls. Caddy does the same in
      // prod with `path /api/*`.
      '/api/': {
        // Override with VITE_API_PROXY_TARGET to point the dev/e2e server at a
        // non-default backend (e.g. an isolated docker stack on another port).
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    // Vitest runs unit tests only; Playwright owns e2e/ (its specs call a
    // global test() that throws under Vitest).
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
});
