import { defineConfig, type Plugin } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function supabaseOrigin(raw: string | undefined, mode: string): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('VITE_SUPABASE_URL is not a valid URL.');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('VITE_SUPABASE_URL must be an origin without path/query/hash.');
  }
  const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (url.protocol !== 'https:' && !(mode !== 'production' && local)) {
    throw new Error('VITE_SUPABASE_URL must use HTTPS.');
  }
  return url.origin;
}

function contentSecurityPolicy(origin: string | null): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    origin ? `connect-src 'self' ${origin}` : "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
}

/** Meta CSP for local/static builds; the header-capable Edge host sends the same policy as a real header. */
function contentSecurityPolicyPlugin(policy: string): Plugin {
  return {
    name: 'tasks-ui:csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: policy,
          },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const origin = supabaseOrigin(env.VITE_SUPABASE_URL, mode);
  const policy = contentSecurityPolicy(origin);
  return {
    base: process.env.BASE_PATH ?? '/tasks-ui/',
    plugins: [react(), tailwindcss(), contentSecurityPolicyPlugin(policy)],
    build: {
      // Single-page offline-first tool; sync adds Supabase client + local strength estimator.
      chunkSizeWarningLimit: 1700,
      sourcemap: false,
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      css: true,
      include: ['src/**/*.test.{ts,tsx}'],
      restoreMocks: true,
    },
  };
});
