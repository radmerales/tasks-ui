import zxcvbn from 'zxcvbn';

export const ENVELOPE_FORMAT = 'tasks-ui-e2e-v1' as const;
export const KDF_ALG = 'PBKDF2-HMAC-SHA-256' as const;
export const CIPHER_ALG = 'AES-256-GCM' as const;
export const KDF_ITERATIONS = 600_000;
const MAX_PLAINTEXT_BYTES = 2 * 1024 * 1024;

export interface VaultMeta {
  vaultId: string;
  kdf: { alg: typeof KDF_ALG; iterations: number; salt: string };
}

export interface Envelope extends VaultMeta {
  format: typeof ENVELOPE_FORMAT;
  schema: 1;
  cipher: { alg: typeof CIPHER_ALG; iv: string; ciphertext: string };
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });
const B64URL = /^[A-Za-z0-9_-]+$/;

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(value: string): Uint8Array {
  if (!B64URL.test(value)) throw new Error('Invalid encoding');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  // Reject non-canonical encodings (non-zero pad bits / whitespace).
  if (bytesToBase64Url(bytes) !== value) throw new Error('Non-canonical encoding');
  return bytes;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function uint32be(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, false);
  return bytes;
}

function uuidBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw new Error('Invalid user id');
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

export function canonicalEnvelopeText(envelope: {
  format: string;
  schema: number;
  vaultId: string;
  kdf: { alg: string; iterations: number; salt: string };
  cipher: { alg: string; iv: string; ciphertext: string };
}): string {
  return [
    envelope.format,
    String(envelope.schema),
    envelope.vaultId,
    envelope.kdf.alg,
    String(envelope.kdf.iterations),
    envelope.kdf.salt,
    envelope.cipher.alg,
    envelope.cipher.iv,
    envelope.cipher.ciphertext,
  ].join('\n');
}

export async function hashEnvelope(envelope: Envelope): Promise<string> {
  return sha256Hex(textEncoder.encode(canonicalEnvelopeText(envelope)));
}

function aadFor(userId: string, envelope: VaultMeta): Uint8Array {
  return concatBytes(
    textEncoder.encode(ENVELOPE_FORMAT),
    new Uint8Array([0]),
    uint32be(1),
    base64UrlToBytes(envelope.vaultId),
    uuidBytes(userId),
    uint32be(envelope.kdf.iterations),
    base64UrlToBytes(envelope.kdf.salt),
    textEncoder.encode(KDF_ALG),
    new Uint8Array([0]),
    textEncoder.encode(CIPHER_ALG),
  );
}

export function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize('NFC');
}

export function checkPassphraseStrength(passphrase: string): string | null {
  const normalized = normalizePassphrase(passphrase);
  const codePoints = [...normalized].length;
  const byteLength = textEncoder.encode(normalized).length;
  if (codePoints < 12) return 'Use at least 12 characters.';
  if (codePoints > 1024 || byteLength > 4096) return 'That passphrase is too long.';
  if (zxcvbn(normalized).score < 4) return 'Use a stronger passphrase (4/4 strength).';
  return null;
}

export async function deriveVaultKey(
  passphrase: string,
  salt: string,
  iterations: number,
): Promise<CryptoKey> {
  if (iterations !== KDF_ITERATIONS) throw new Error('Unsupported KDF parameters');
  const saltBytes = base64UrlToBytes(salt);
  if (saltBytes.length !== 16) throw new Error('Invalid salt');
  const material = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(normalizePassphrase(passphrase)) as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function createVault(): VaultMeta {
  return {
    vaultId: bytesToBase64Url(randomBytes(16)),
    kdf: {
      alg: KDF_ALG,
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64Url(randomBytes(16)),
    },
  };
}

export function validateEnvelope(value: unknown): Envelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid sync envelope');
  const raw = value as Record<string, unknown>;
  const keys = Object.keys(raw).sort();
  if (keys.join(',') !== 'cipher,format,kdf,schema,vaultId') throw new Error('Invalid sync envelope');
  if (raw.format !== ENVELOPE_FORMAT || raw.schema !== 1) throw new Error('Unsupported sync format');
  if (typeof raw.vaultId !== 'string') throw new Error('Invalid vault id');
  const vaultBytes = base64UrlToBytes(raw.vaultId);
  if (vaultBytes.length !== 16) throw new Error('Invalid vault id');
  const kdf = raw.kdf as Record<string, unknown> | null;
  if (!kdf || typeof kdf !== 'object' || Array.isArray(kdf)) throw new Error('Invalid KDF');
  if (Object.keys(kdf).sort().join(',') !== 'alg,iterations,salt') throw new Error('Invalid KDF');
  if (kdf.alg !== KDF_ALG || kdf.iterations !== KDF_ITERATIONS || typeof kdf.salt !== 'string') {
    throw new Error('Unsupported KDF');
  }
  if (base64UrlToBytes(kdf.salt).length !== 16) throw new Error('Invalid salt');
  const cipher = raw.cipher as Record<string, unknown> | null;
  if (!cipher || typeof cipher !== 'object' || Array.isArray(cipher)) throw new Error('Invalid cipher');
  if (Object.keys(cipher).sort().join(',') !== 'alg,ciphertext,iv') throw new Error('Invalid cipher');
  if (cipher.alg !== CIPHER_ALG || typeof cipher.iv !== 'string' || typeof cipher.ciphertext !== 'string') {
    throw new Error('Unsupported cipher');
  }
  if (base64UrlToBytes(cipher.iv).length !== 12) throw new Error('Invalid IV');
  const ciphertext = base64UrlToBytes(cipher.ciphertext);
  if (ciphertext.length < 16 || ciphertext.length > MAX_PLAINTEXT_BYTES + 16) {
    throw new Error('Invalid ciphertext');
  }
  return raw as unknown as Envelope;
}

export async function encryptDocument(
  document: unknown,
  key: CryptoKey,
  vault: VaultMeta,
  userId: string,
): Promise<Envelope> {
  const plaintext = textEncoder.encode(JSON.stringify(document));
  if (plaintext.length > MAX_PLAINTEXT_BYTES) throw new Error('Local data is too large to sync.');
  const iv = randomBytes(12);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: aadFor(userId, vault) as BufferSource,
        tagLength: 128,
      },
      key,
      plaintext as BufferSource,
    ),
  );
  return {
    format: ENVELOPE_FORMAT,
    schema: 1,
    vaultId: vault.vaultId,
    kdf: { ...vault.kdf },
    cipher: {
      alg: CIPHER_ALG,
      iv: bytesToBase64Url(iv),
      ciphertext: bytesToBase64Url(ciphertext),
    },
  };
}

export async function decryptDocument<T>(
  value: unknown,
  key: CryptoKey,
  userId: string,
): Promise<T> {
  const envelope = validateEnvelope(value);
  const iv = base64UrlToBytes(envelope.cipher.iv);
  const ciphertext = base64UrlToBytes(envelope.cipher.ciphertext);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: aadFor(userId, envelope) as BufferSource,
        tagLength: 128,
      },
      key,
      ciphertext as BufferSource,
    );
  } catch {
    throw new Error('Could not unlock. Check the passphrase or recover your data.');
  }
  if (plaintext.byteLength > MAX_PLAINTEXT_BYTES) throw new Error('Remote data is too large.');
  const text = textDecoder.decode(new Uint8Array(plaintext));
  return JSON.parse(text) as T;
}
