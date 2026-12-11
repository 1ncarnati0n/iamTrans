// AES-GCM + PBKDF2 key vault helpers shared by background.js and test.js.
(function (g) {
  const ITERATIONS = 310000;
  const SALT_BYTES = 16;
  const IV_BYTES = 12;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function maskKey(key) {
    if (!key) return '';
    return key.length <= 4 ? '••••' : '••••' + key.slice(-4);
  }

  function toB64(u8) {
    let bin = '';
    for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    return btoa(bin);
  }

  function fromB64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(passphrase, saltBytes, iterations = ITERATIONS) {
    const baseKey = await g.crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return g.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptPayload(obj, passphrase) {
    if (typeof passphrase !== 'string' || !passphrase) {
      throw new Error('마스터 비밀번호가 필요합니다');
    }
    const salt = g.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = g.crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const key = await deriveKey(passphrase, salt, ITERATIONS);
    const pt = enc.encode(JSON.stringify(obj));
    const ct = await g.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pt);
    return {
      v: 1,
      iter: ITERATIONS,
      salt: toB64(salt),
      iv: toB64(iv),
      ct: toB64(new Uint8Array(ct)),
    };
  }

  async function decryptPayload(blob, passphrase) {
    if (!blob || blob.v !== 1 || typeof blob.salt !== 'string' || typeof blob.iv !== 'string' || typeof blob.ct !== 'string') {
      throw new Error('암호화된 키 금고 형식이 올바르지 않습니다');
    }
    if (typeof passphrase !== 'string' || !passphrase) {
      throw new Error('마스터 비밀번호가 올바르지 않습니다');
    }
    try {
      const salt = fromB64(blob.salt);
      const iv = fromB64(blob.iv);
      const ct = fromB64(blob.ct);
      const iter = Number.isInteger(blob.iter) && blob.iter > 0 ? blob.iter : ITERATIONS;
      const key = await deriveKey(passphrase, salt, iter);
      const pt = await g.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
      return JSON.parse(dec.decode(pt));
    } catch {
      throw new Error('마스터 비밀번호가 올바르지 않습니다');
    }
  }

  g.IATVault = { ITERATIONS, SALT_BYTES, IV_BYTES, maskKey, toB64, fromB64, deriveKey, encryptPayload, decryptPayload };
  if (typeof module !== 'undefined') module.exports = g.IATVault;
})(globalThis);
