/**
 * Sending web push messages (RFC 8030), encrypted for the browser they go to
 * (RFC 8291) and signed with the VAPID key of this installation (RFC 8292).
 * Uses only WebCrypto, so it runs in Deno and can be unit tested in Node.
 */

export interface PushTarget {
  endpoint: string;
  /** The browser's public key and shared secret, base64url. */
  p256dh: string;
  auth: string;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** An address for the push service to reach the sender at: "mailto:..." or "https://...". */
  subject: string;
}

const text = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const fromBase64Url = (value: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));

const join = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};

/** The two halves of an uncompressed P-256 public key, as WebCrypto wants them. */
const jwkOf = (publicKey: Uint8Array, privateKey?: string): JsonWebKey => ({
  kty: 'EC',
  crv: 'P-256',
  x: toBase64Url(publicKey.slice(1, 33)),
  y: toBase64Url(publicKey.slice(33, 65)),
  ...(privateKey ? { d: privateKey } : {}),
});

const hkdf = async (salt: Uint8Array<ArrayBuffer>, secret: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) => {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
};

const RECORD_SIZE = 4096;

/** The body of a push message. `fixed` is for checking against the example in the standard. */
export async function encrypt(
  message: string,
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  fixed?: { salt: Uint8Array<ArrayBuffer>; publicKey: Uint8Array<ArrayBuffer>; privateKey: string },
): Promise<Uint8Array<ArrayBuffer>> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = fromBase64Url(target.p256dh);
  const pair = fixed
    ? { privateKey: await crypto.subtle.importKey('jwk', jwkOf(fixed.publicKey, fixed.privateKey), curve, false, ['deriveBits']) }
    : await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const ours = fixed?.publicKey ?? new Uint8Array(await crypto.subtle.exportKey('raw', (pair as CryptoKeyPair).publicKey));
  const theirKey = await crypto.subtle.importKey('jwk', jwkOf(theirs), curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));

  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const secret = await hkdf(fromBase64Url(target.auth), shared, join(text.encode('WebPush: info\0'), theirs, ours), 32);
  const contentKey = await hkdf(salt, secret, text.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, text.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // The 2 marks the last record: messages always fit in one.
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(text.encode(message), new Uint8Array([2])));

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, RECORD_SIZE);
  return join(salt, recordSize, new Uint8Array([ours.length]), ours, new Uint8Array(sealed));
}

/** The Authorization header that tells the push service who is sending. */
export async function authorization(endpoint: string, keys: VapidKeys, now: Date = new Date()): Promise<string> {
  const part = (value: object) => toBase64Url(text.encode(JSON.stringify(value)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: keys.subject };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('jwk', jwkOf(fromBase64Url(keys.publicKey), keys.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/**
 * The push services of the browsers. The address of a subscription comes from
 * the user's browser, so without this list anyone could make the server send
 * requests to any address they like.
 */
const PUSH_SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export const isPushService = (endpoint: string): boolean => {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && PUSH_SERVICES.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
};

/** What became of a message. "gone" means the browser has unsubscribed: forget the address. */
export type PushResult = 'sent' | 'gone' | 'failed';

export async function sendPush(target: PushTarget, message: string, keys: VapidKeys, ttlSeconds = 12 * 3600): Promise<PushResult> {
  if (!isPushService(target.endpoint)) return 'gone';
  try {
    const response = await fetch(target.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: await authorization(target.endpoint, keys),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        // How long to keep trying while the phone is off or out of reach.
        TTL: String(ttlSeconds),
        Urgency: 'high',
      },
      body: await encrypt(message, target),
    });
    if (response.ok) return 'sent';
    if (response.status === 404 || response.status === 410) return 'gone';
    console.error('Push service answered', response.status, await response.text().catch(() => ''));
    return 'failed';
  } catch (error) {
    console.error('Could not reach the push service:', error);
    return 'failed';
  }
}
