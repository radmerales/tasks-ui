const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

function validUrl(value: string): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.pathname !== '/' || url.search || url.hash) return false;
    if (url.protocol === 'https:') return true;
    if (
      import.meta.env.DEV &&
      url.protocol === 'http:' &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function validKey(value: string): boolean {
  return /^sb_publishable_[A-Za-z0-9_-]+$/.test(value);
}

export const syncConfigured = validUrl(rawUrl) && validKey(rawKey);
export const supabaseUrl = rawUrl.replace(/\/$/, '');
export const supabasePublishableKey = rawKey;
