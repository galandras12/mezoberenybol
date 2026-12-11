// RFC 6238 TOTP (SHA-1, 6 jegy, 30 mp) – WebCrypto-val. A demó mód használja; éles módban a szerver ellenőriz.
window.TOTP = (() => {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const b32enc = bytes => { let bits = "", out = ""; for (const b of bytes) bits += b.toString(2).padStart(8, "0");
    for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
  const b32dec = s => { let bits = ""; for (const c of s.replace(/=+$/, "").toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, "0");
    const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return new Uint8Array(out); };
  const generateSecret = () => b32enc(crypto.getRandomValues(new Uint8Array(20)));
  async function code(secret, counter) {
    const key = await crypto.subtle.importKey("raw", b32dec(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const msg = new ArrayBuffer(8), dv = new DataView(msg);
    dv.setUint32(0, Math.floor(counter / 2 ** 32)); dv.setUint32(4, counter >>> 0);
    const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
    const o = h[19] & 15;
    const n = ((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6;
    return String(n).padStart(6, "0");
  }
  async function verify(secret, input, window = 1) {
    const c = Math.floor(Date.now() / 30000); input = String(input).replace(/\s/g, "");
    for (let i = -window; i <= window; i++) if (await code(secret, c + i) === input) return true;
    return false;
  }
  const uri = (secret, user) => `otpauth://totp/${encodeURIComponent("Mezőberényből:" + user)}?secret=${secret}&issuer=${encodeURIComponent("Mezőberényből")}&algorithm=SHA1&digits=6&period=30`;
  return { generateSecret, verify, uri };
})();
