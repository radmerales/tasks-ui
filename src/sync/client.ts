import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabasePublishableKey, supabaseUrl, syncConfigured } from './config';

const STORAGE_PREFIX = 'tasks-ui-auth:';

function redactProviderTokens(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const value = parsed as Record<string, unknown>;
      delete value.provider_token;
      delete value.provider_refresh_token;
      if (value.user && typeof value.user === 'object') {
        delete (value.user as Record<string, unknown>).provider_token;
      }
      return JSON.stringify(value);
    }
  } catch {
    // PKCE verifier and non-JSON values are stored as-is.
  }
  return raw;
}

const sessionStorageAdapter = {
  getItem(key: string): string | null {
    try {
      return window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, redactProviderTokens(value));
    } catch {
      throw new Error('Browser session storage is unavailable.');
    }
  },
  removeItem(key: string): void {
    try {
      window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    } catch {
      // Ignore removal failures.
    }
  },
};

const AUTH_STORAGE_KEY = 'tasks-ui-auth';

let authBroadcastShimInstalled = false;

/**
 * auth-js broadcasts full session objects over a BroadcastChannel named after the
 * storage key. This app keeps sessions per-tab in sessionStorage and must never
 * broadcast tokens to sibling tabs, so that exact channel is made inert.
 */
function installAuthBroadcastShim(): void {
  if (authBroadcastShimInstalled || typeof window === 'undefined' || !('BroadcastChannel' in window)) {
    return;
  }
  const NativeBroadcastChannel = window.BroadcastChannel;

  class FilteredBroadcastChannel {
    readonly name: string;
    private readonly native: BroadcastChannel | null;

    constructor(name: string) {
      this.name = name;
      this.native = name === AUTH_STORAGE_KEY ? null : new NativeBroadcastChannel(name);
    }

    get onmessage(): ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null {
      return this.native?.onmessage ?? null;
    }

    set onmessage(handler: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null) {
      if (this.native) this.native.onmessage = handler as BroadcastChannel['onmessage'];
    }

    get onmessageerror(): ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null {
      return this.native?.onmessageerror ?? null;
    }

    set onmessageerror(handler: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null) {
      if (this.native) this.native.onmessageerror = handler as BroadcastChannel['onmessageerror'];
    }

    postMessage(message: unknown): void {
      this.native?.postMessage(message);
    }

    close(): void {
      this.native?.close();
    }

    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ): void {
      this.native?.addEventListener(type, listener, options);
    }

    removeEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | EventListenerOptions,
    ): void {
      this.native?.removeEventListener(type, listener, options);
    }

    dispatchEvent(event: Event): boolean {
      return this.native?.dispatchEvent(event) ?? false;
    }
  }

  window.BroadcastChannel = FilteredBroadcastChannel as unknown as typeof BroadcastChannel;
  authBroadcastShimInstalled = true;
}

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!syncConfigured) return null;
  if (!client) {
    installAuthBroadcastShim();
    client = createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        storageKey: AUTH_STORAGE_KEY,
        flowType: 'pkce',
        storage: sessionStorageAdapter,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        debug: false,
      },
    });
  }
  return client;
}

export function clearAuthSessionStorage(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // Storage unavailable.
  }
}
