// Cryptographic helpers for guest order ownership verification (SHA-256 + high-entropy tracking secret)

const TRACKING_SECRET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const MIN_STRONG_TRACKING_SECRET_LENGTH = 26; // 26 * 5 bits = 130 bits >= 128 bits
export const DEFAULT_TRACKING_SECRET_LENGTH = 30; // 30 * 5 bits = 150 bits (6 groups of 5)
export const LEGACY_TRACKING_SECRET_LENGTH = 10;

export function normalizeTrackingSecret(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function formatTrackingSecret(raw: string): string {
  const clean = normalizeTrackingSecret(raw);
  if (!clean) return '';
  return clean.match(/.{1,5}/g)?.join('-') ?? clean;
}

export function getTrackingSecretVersion(raw: string): 'v2' | 'v1' | 'invalid' {
  const clean = normalizeTrackingSecret(raw);
  if (clean.length >= MIN_STRONG_TRACKING_SECRET_LENGTH) return 'v2';
  if (clean.length >= 8) return 'v1';
  return 'invalid';
}

export function hasStrongOrderSecret(raw?: string): boolean {
  if (!raw) return false;
  return normalizeTrackingSecret(raw).length >= MIN_STRONG_TRACKING_SECRET_LENGTH;
}

export function generateOrderTrackingSecret(length = DEFAULT_TRACKING_SECRET_LENGTH): string {
  const effectiveLength = Math.max(MIN_STRONG_TRACKING_SECRET_LENGTH, Math.floor(length));
  const csprng = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!csprng || typeof csprng.getRandomValues !== 'function') {
    throw new Error('CSPRNG (crypto.getRandomValues) is required to generate order tracking secrets.');
  }
  const bytes = new Uint8Array(effectiveLength);
  csprng.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < effectiveLength; i++) {
    // TRACKING_SECRET_ALPHABET length is 32 (2^5), so masking with 0x1f is strictly uniform with zero bias.
    out += TRACKING_SECRET_ALPHABET[bytes[i] & 0x1f];
  }
  return out;
}

// Pure-TS SHA-256 fallback for environments where crypto.subtle is unavailable (e.g. non-HTTPS LAN testing)
function sha256FallbackBytes(data: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackBytes(bytes);
}

export const MAX_ORDER_CUSTOMER_ACTIONS = 10;
export const KEYLESS_TRACKING_SEED = 'TABAKEYLESSV2TOKEN2026';

export async function deriveOrderTrackingKey(
  orderNumber: string,
  customerPhone: string,
  trackingSecret?: string
): Promise<string> {
  const numClean = orderNumber.trim().toUpperCase();
  const phoneClean = customerPhone.replace(/[^0-9]/g, '');
  const secretClean = trackingSecret
    ? normalizeTrackingSecret(trackingSecret)
    : KEYLESS_TRACKING_SEED;
  if (!secretClean) {
    return sha256Hex(`tracking_key_v2:${numClean}:${phoneClean}:${KEYLESS_TRACKING_SEED}`);
  }
  const domain =
    secretClean === KEYLESS_TRACKING_SEED || secretClean.length >= MIN_STRONG_TRACKING_SECRET_LENGTH
      ? 'tracking_key_v2'
      : 'tracking_key_v1';
  return sha256Hex(`${domain}:${numClean}:${phoneClean}:${secretClean}`);
}

export async function deriveKeylessOrderTrackingKey(
  orderNumber: string,
  customerPhone: string
): Promise<string> {
  return deriveOrderTrackingKey(orderNumber, customerPhone, KEYLESS_TRACKING_SEED);
}

async function deriveActionChainAtDepth(
  orderNumber: string,
  customerPhone: string,
  trackingSecret: string | undefined,
  depth: number
): Promise<string> {
  const numClean = orderNumber.trim().toUpperCase();
  const phoneClean = customerPhone.replace(/[^0-9]/g, '');
  const secretClean = trackingSecret
    ? normalizeTrackingSecret(trackingSecret)
    : KEYLESS_TRACKING_SEED;
  const effectiveSecret = secretClean || KEYLESS_TRACKING_SEED;
  const domain =
    effectiveSecret === KEYLESS_TRACKING_SEED ||
    effectiveSecret.length >= MIN_STRONG_TRACKING_SECRET_LENGTH
      ? 'action_chain_v2'
      : 'action_chain_v1';
  let state = await sha256Hex(`${domain}:${numClean}:${phoneClean}:${effectiveSecret}`);
  for (let i = 0; i < depth; i++) {
    state = await sha256Hex(state);
  }
  return state;
}

export async function deriveOrderActionChainTip(
  orderNumber: string,
  customerPhone: string,
  trackingSecret?: string
): Promise<string> {
  return deriveActionChainAtDepth(
    orderNumber,
    customerPhone,
    trackingSecret,
    MAX_ORDER_CUSTOMER_ACTIONS
  );
}

export async function deriveOrderActionProof(
  orderNumber: string,
  customerPhone: string,
  trackingSecret: string | undefined,
  nextActionCount: number
): Promise<string> {
  const depth = Math.max(0, MAX_ORDER_CUSTOMER_ACTIONS - nextActionCount);
  return deriveActionChainAtDepth(orderNumber, customerPhone, trackingSecret, depth);
}


