// Hashing, signatures and canonical encoding. Uses only WebCrypto, so the same
// file runs in the browser, on the server and in the standalone verifier.

const subtle = globalThis.crypto.subtle;
const encoder = new TextEncoder();
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

export const utf8 = (text) => encoder.encode(text);

export const toHex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function fromHex(hex) {
  if (typeof hex !== 'string' || hex.length % 2 || /[^0-9a-f]/.test(hex)) {
    throw new Error('invalid hex');
  }
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

export const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

export const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

export const randomHex = (length = 32) =>
  toHex(globalThis.crypto.getRandomValues(new Uint8Array(length)));

export const sha256 = async (bytes) =>
  toHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));

export async function hmac(keyHex, message) {
  const key = await subtle.importKey(
    'raw', fromHex(keyHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await subtle.sign('HMAC', key, utf8(message))));
}

/** JSON with sorted keys: equal data always gives equal bytes. */
export function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('cannot encode a non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    const fields = Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`);
    return `{${fields.join(',')}}`;
  }
  throw new Error(`cannot encode ${typeof value}`);
}

/** Hash of public data. Not hiding: use `seal` for anything secret. */
export const fingerprint = (kind, data) =>
  sha256(utf8(canonical(['ADIL1', kind, data])));

/**
 * Hiding and binding commitment. The 32-byte nonce is essential: scores have
 * few possible values, so without it a seal could be opened by guessing.
 */
export function seal(kind, contest, data, nonce) {
  if (!/^[0-9a-f]{64}$/.test(nonce ?? '')) throw new Error('nonce must be 32 bytes of hex');
  return sha256(utf8(canonical(['ADIL1', kind, contest, data, nonce])));
}

export async function createSigner() {
  const pair = await subtle.generateKey(EC, true, ['sign', 'verify']);
  const publicKey = toBase64Url(new Uint8Array(await subtle.exportKey('raw', pair.publicKey)));
  return { publicKey, privateKey: await subtle.exportKey('jwk', pair.privateKey) };
}

export async function sign(privateJwk, text) {
  const key = await subtle.importKey('jwk', privateJwk, EC, false, ['sign']);
  return toBase64Url(new Uint8Array(await subtle.sign(SIGN, key, utf8(text))));
}

export async function verifySignature(publicKey, text, signature) {
  try {
    const key = await subtle.importKey('raw', fromBase64Url(publicKey), EC, false, ['verify']);
    return await subtle.verify(SIGN, key, fromBase64Url(signature), utf8(text));
  } catch {
    return false;
  }
}

/** The contest id is derived from its key, so nobody else can sign for it. */
export const contestIdFor = async (publicKey) =>
  (await fingerprint('contest', publicKey)).slice(0, 16);
