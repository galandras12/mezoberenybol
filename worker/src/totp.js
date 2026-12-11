// RFC 6238 TOTP (SHA-1, 6 jegy, 30 mp) – kompatibilis a Google/Microsoft Authenticator, Aegis stb. appokkal.
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32enc = bytes => { let bits = "", out = ""; for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
const b32dec = s => { let bits = ""; for (const c of s) bits += A.indexOf(c).toString(2).padStart(5, "0");
  const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return new Uint8Array(out); };

export const generateSecret = () => b32enc(crypto.getRandomValues(new Uint8Array(20)));
export const totpUri = (secret, user) => `otpauth://totp/${encodeURIComponent("Mezőberényből:" + user)}?secret=${secret}&issuer=${encodeURIComponent("Mezőberényből")}&algorithm=SHA1&digits=6&period=30`;

async function codeFor(secret, step) {
  const key = await crypto.subtle.importKey("raw", b32dec(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new ArrayBuffer(8), dv = new DataView(msg);
  dv.setUint32(0, Math.floor(step / 2 ** 32)); dv.setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg)), o = h[19] & 15;
  return String(((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6).padStart(6, "0");
}

// Visszaadja az egyező időlépést (±1 ablak), vagy null-t. A hívó felelős a visszajátszás elleni (step > last_step) ellenőrzésért.
export async function verifyTotp(secret, input, now = Date.now()) {
  const cur = Math.floor(now / 30000); let hit = null;
  for (let i = -1; i <= 1; i++) if (await codeFor(secret, cur + i) === input && hit === null) hit = cur + i; // nincs korai kilépés
  return hit;
}
export const _codeFor = codeFor;
