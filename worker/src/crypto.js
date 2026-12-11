// Kriptográfiai segédek (WebCrypto). Semmilyen titok nem kerül naplóba vagy válaszba.
const enc = new TextEncoder(), dec = new TextDecoder();

export const b64u = {
  enc(buf) { const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ""; for (const x of b) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
  dec(str) { const s = str.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(s + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)); }
};
export const randomB64u = n => b64u.enc(crypto.getRandomValues(new Uint8Array(n)));

export async function sha256Hex(s) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
}

// Állandó idejű összehasonlítás (különböző hossznál is végigfut).
export function safeEqual(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b)); let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

// Jelszóhash: a jelszót előbb a szerveroldali "pepper"-rel HMAC-oljuk (adatbázis-szivárgás ellen),
// majd PBKDF2-SHA256. (A scripts/create-admin.mjs ugyanezt számolja Node-ban.)
export async function hashPassword(pw, saltB64u, pepper, iterations) {
  const mac = await crypto.subtle.importKey("raw", enc.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const pre = await crypto.subtle.sign("HMAC", mac, enc.encode(pw));
  const key = await crypto.subtle.importKey("raw", pre, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64u.dec(saltB64u), iterations }, key, 256);
  return b64u.enc(bits);
}

// TOTP-kulcs titkosítása nyugalmi állapotban: AES-256-GCM, a felhasználó azonosítója hitelesített kiegészítő adat (AAD).
const aesKey = (k, use) => crypto.subtle.importKey("raw", b64u.dec(k), "AES-GCM", false, [use]);
export async function encryptSecret(plain, keyB64u, userId) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(userId) }, await aesKey(keyB64u, "encrypt"), enc.encode(plain));
  return b64u.enc(iv) + "." + b64u.enc(ct);
}
export async function decryptSecret(stored, keyB64u, userId) {
  const [iv, ct] = stored.split(".");
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64u.dec(iv), additionalData: enc.encode(userId) }, await aesKey(keyB64u, "decrypt"), b64u.dec(ct)));
}
