import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

/**
 * GitHub Pages cannot set response headers, so the production CSP is injected
 * into the built HTML. Development skips it so Vite's HMR socket keeps working.
 */
function contentSecurityPolicyPlugin(): Plugin {
  return {
    name: 'tasks-ui:csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: CONTENT_SECURITY_POLICY,
          },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig(() => ({
  // Served from https://<user>.github.io/tasks-ui/ — keep dev and preview on the same base.
  base: process.env.BASE_PATH ?? '/tasks-ui/',
  plugins: [react(), tailwindcss(), contentSecurityPolicyPlugin()],
  build: {
    // Single-page offline tool; the app bundle is ~156 kB gzipped including Radix primitives.
    chunkSizeWarningLimit: 650,
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
}));
