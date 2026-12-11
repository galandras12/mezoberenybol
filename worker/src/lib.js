import { randomB64u, sha256Hex } from "./crypto.js";

export const CATS = ["utak", "kozterulet", "szemetel", "jarda", "kulterulet", "kozvilagitas", "egyeb"];
export const STATUSES = ["uj", "folyamatban", "megoldva"];
export const BOUNDS = { latMin: 46.70, latMax: 46.95, lngMin: 20.85, lngMax: 21.20 }; // Mezőberény környéke
export const now = () => Math.floor(Date.now() / 1000);

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

// ---------- HTTP ----------
export const allowedOrigins = env => (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);

export function corsHeaders(req, env) {
  const origin = req.headers.get("Origin");
  const h = { Vary: "Origin" };
  if (origin && allowedOrigins(env).includes(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE,OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    h["Access-Control-Max-Age"] = "600";
  }
  return h;
}
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "cross-origin",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", "Strict-Transport-Security": "max-age=31536000; includeSubDomains" };
export const json = (data, status = 200, cors = {}, extra = {}) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SEC, ...cors, ...extra } });

export async function readJson(req, max = 16384) {
  if (+req.headers.get("content-length") > max) throw new HttpError(413, "Túl nagy kérés");
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "Csak JSON fogadható el");
  const text = await req.text(); if (text.length > max) throw new HttpError(413, "Túl nagy kérés");
  let d; try { d = JSON.parse(text); } catch { throw new HttpError(400, "Érvénytelen JSON"); }
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new HttpError(400, "Érvénytelen JSON");
  return d;
}

// ---------- Validáció ----------
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g; // vezérlő és bidi-karakterek
export function str(v, { min = 0, max, name, multiline = false }) {
  if (typeof v !== "string") { if (min === 0 && v == null) return ""; throw new HttpError(400, `Érvénytelen mező: ${name}`); }
  let s = v.normalize("NFC").replace(CTRL, ""); if (!multiline) s = s.replace(/[\r\n\t]+/g, " "); s = s.trim();
  if (s.length < min || s.length > max) throw new HttpError(400, `Érvénytelen mező: ${name} (${min}–${max} karakter)`);
  return s;
}
export function checkPassword(pw, username) {
  if (typeof pw !== "string" || pw.length < 12 || pw.length > 128) throw new HttpError(400, "A jelszó 12–128 karakter legyen");
  if (username && pw.toLowerCase().includes(username.toLowerCase())) throw new HttpError(400, "A jelszó nem tartalmazhatja a felhasználónevet");
  if (new Set(pw).size < 5) throw new HttpError(400, "A jelszó túl egyszerű");
}
export const cats = v => { if (!Array.isArray(v) || v.some(c => !CATS.includes(c))) throw new HttpError(400, "Érvénytelen problémakör"); return [...new Set(v)]; };

// ---------- Kliens-azonosítás, rate limit, audit ----------
export async function ipHash(req, env) { return (await sha256Hex((env.PEPPER || "") + "|" + (req.headers.get("CF-Connecting-IP") || "unknown"))).slice(0, 32); }
export async function rlCount(env, bucket, windowSec) {
  return (await env.DB.prepare("SELECT COUNT(*) c FROM rate_limits WHERE bucket=? AND ts>?").bind(bucket, now() - windowSec).first()).c;
}
export const rlHit = (env, ...buckets) => env.DB.batch(buckets.map(b => env.DB.prepare("INSERT INTO rate_limits(bucket,ts) VALUES(?,?)").bind(b, now())));
export const audit = (env, userId, action, detail, ih) =>
  env.DB.prepare("INSERT INTO audit_log(ts,user_id,action,detail,ip_hash) VALUES(?,?,?,?,?)").bind(now(), userId ?? null, action, detail ? String(detail).slice(0, 300) : null, ih || null).run();

// ---------- Munkamenetek ----------
const TTL = { pwd: 300, full: 8 * 3600 }, IDLE = 2 * 3600;
export async function createSession(env, userId, stage) {
  const token = randomB64u(32), t = now();
  await env.DB.prepare("INSERT INTO sessions(id_hash,user_id,stage,created_at,expires_at,last_seen) VALUES(?,?,?,?,?,?)").bind(await sha256Hex(token), userId, stage, t, t + TTL[stage], t).run();
  return token;
}
export async function loadSession(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{43})$/); if (!m) return null;
  const idh = await sha256Hex(m[1]);
  const s = await env.DB.prepare(`SELECT s.id_hash,s.stage,s.expires_at,s.last_seen,s.totp_fails,
      u.id uid,u.username,u.name,u.role,u.must_change,u.active,u.totp_secret_enc,u.totp_pending_enc
      FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id_hash=?`).bind(idh).first();
  if (!s) return null;
  const t = now();
  if (s.expires_at <= t || !s.active || (s.stage === "full" && t - s.last_seen > IDLE)) { await env.DB.prepare("DELETE FROM sessions WHERE id_hash=?").bind(idh).run(); return null; }
  if (t - s.last_seen > 60) await env.DB.prepare("UPDATE sessions SET last_seen=? WHERE id_hash=?").bind(t, idh).run();
  return s;
}
// Kötelező, teljesen hitelesített (jelszó + TOTP) munkamenet; opcionálisan admin.
export async function requireAuth(req, env, { admin = false, allowMustChange = false } = {}) {
  const s = await loadSession(req, env);
  if (!s || s.stage !== "full") throw new HttpError(401, "Nincs bejelentkezve");
  if (s.must_change && !allowMustChange) throw new HttpError(403, "Jelszócsere szükséges", "password_change_required");
  if (admin && s.role !== "admin") throw new HttpError(403, "Nincs jogosultság");
  return s;
}
export const revokeUserSessions = (env, userId, exceptHash) =>
  env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND id_hash IS NOT ?").bind(userId, exceptHash ?? null).run();

export async function userView(env, u) {
  const rows = (await env.DB.prepare("SELECT category FROM user_cats WHERE user_id=? ORDER BY category").bind(u.uid ?? u.id).all()).results;
  return { id: u.uid ?? u.id, username: u.username, name: u.name, role: u.role, cats: rows.map(r => r.category), totp: !!u.totp_secret_enc, mustChange: !!u.must_change };
}
