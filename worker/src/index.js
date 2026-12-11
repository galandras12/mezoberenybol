import { HttpError, CATS, STATUSES, BOUNDS, now, json, readJson, str, checkPassword, cats as parseCats, corsHeaders, allowedOrigins,
  ipHash, rlCount, rlHit, audit, createSession, loadSession, requireAuth, revokeUserSessions, userView } from "./lib.js";
import { hashPassword, safeEqual, randomB64u, encryptSecret, decryptSecret } from "./crypto.js";
import { generateSecret, totpUri, verifyTotp } from "./totp.js";

const iterations = env => Math.min(Math.max(parseInt(env.PBKDF2_ITERATIONS) || 100000, 1000), 100000); // Workers-limit: 100 000
const DUMMY_SALT = "AAAAAAAAAAAAAAAAAAAAAA"; // időzítés-kiegyenlítéshez, ha nincs ilyen felhasználó
const LOCK = "Túl sok sikertelen próbálkozás. Próbáld újra 15 perc múlva.";

export default {
  async fetch(req, env, ctx) {
    const cors = corsHeaders(req, env), origin = req.headers.get("Origin");
    try {
      if (!env.PEPPER || !env.TOTP_KEY) throw new Error("Hiányzó titkok (PEPPER, TOTP_KEY)");
      if (origin && !allowedOrigins(env).includes(origin)) throw new HttpError(403, "Nem engedélyezett origin");
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      const url = new URL(req.url), p = url.pathname.replace(/\/+$/, "") || "/";
      const route = await dispatch(req, env, url, p, cors);
      if (route) return route;
      throw new HttpError(404, "Nem található");
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.code ? { code: e.code } : {}) }, e.status, cors);
      console.error("hiba:", e && e.message); // belső részlet nem kerül a válaszba
      return json({ error: "Szerverhiba" }, 500, cors);
    }
  },
  async scheduled(_ev, env, ctx) { ctx.waitUntil(Promise.all([syncNews(env), cleanup(env)])); }
};

const m = (method, path, re) => (req, p) => req.method === method && (re ? p.match(re) : p === path);

async function dispatch(req, env, url, p, cors) {
  const ok = (d, s = 200, x) => json(d, s, cors, x);
  let g;

  // ---------- Hitelesítés ----------
  if (m("POST", "/api/auth/login")(req, p)) {
    const b = await readJson(req);
    if (typeof b.username !== "string" || typeof b.password !== "string" || b.username.length > 64 || b.password.length > 256) throw new HttpError(400, "Érvénytelen adatok");
    const uname = b.username.trim().toLowerCase(), ih = await ipHash(req, env);
    const kPair = `lf:p:${uname}:${ih}`, kUser = `lf:u:${uname}`, kIp = `lf:i:${ih}`;
    if (await rlCount(env, kPair, 900) >= 5 || await rlCount(env, kUser, 900) >= 20 || await rlCount(env, kIp, 900) >= 30) throw new HttpError(429, LOCK);
    const u = await env.DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").bind(uname).first();
    const h = await hashPassword(b.password, u ? u.pw_salt : DUMMY_SALT, env.PEPPER, u ? u.pw_iter : iterations(env));
    if (!u || !u.active || !safeEqual(h, u.pw_hash)) {
      await rlHit(env, kPair, kUser, kIp); await audit(env, u?.id, "login_fail", uname, ih);
      throw new HttpError(401, "Hibás felhasználónév vagy jelszó");
    }
    await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND stage='pwd'").bind(u.id).run();
    const token = await createSession(env, u.id, "pwd");
    if (u.totp_secret_enc) return ok({ step: "totp", token });
    const secret = generateSecret();
    await env.DB.prepare("UPDATE users SET totp_pending_enc=? WHERE id=?").bind(await encryptSecret(secret, env.TOTP_KEY, u.id), u.id).run();
    return ok({ step: "enroll", token, secret, uri: totpUri(secret, u.username) });
  }

  if (m("POST", "/api/auth/totp")(req, p)) {
    const s = await loadSession(req, env);
    if (!s || s.stage !== "pwd") throw new HttpError(401, "Lejárt munkamenet, jelentkezz be újra");
    const code = String((await readJson(req)).code ?? "").replace(/\s/g, ""), ih = await ipHash(req, env);
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, "A kód 6 számjegy");
    const kUser = `lf:u:${s.username.toLowerCase()}`;
    if (await rlCount(env, kUser, 900) >= 20) throw new HttpError(429, LOCK);
    const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(s.uid).first();
    const stored = u.totp_secret_enc || u.totp_pending_enc; if (!stored) throw new HttpError(400, "Nincs beállított TOTP");
    const step = await verifyTotp(await decryptSecret(stored, env.TOTP_KEY, u.id), code);
    if (step === null || step <= u.totp_last_step) {
      await rlHit(env, kUser, `lf:i:${ih}`); await audit(env, u.id, "totp_fail", null, ih);
      if (s.totp_fails + 1 >= 5) await env.DB.prepare("DELETE FROM sessions WHERE id_hash=?").bind(s.id_hash).run();
      else await env.DB.prepare("UPDATE sessions SET totp_fails=totp_fails+1 WHERE id_hash=?").bind(s.id_hash).run();
      throw new HttpError(401, "Érvénytelen kód");
    }
    await env.DB.prepare("UPDATE users SET totp_secret_enc=?, totp_pending_enc=NULL, totp_last_step=? WHERE id=?").bind(stored, step, u.id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND stage='pwd'").bind(u.id).run();
    const token = await createSession(env, u.id, "full"); // új token: session-fixation ellen
    await audit(env, u.id, "login_ok", null, ih);
    return ok({ token, user: await userView(env, { ...u, totp_secret_enc: stored }) });
  }

  if (m("GET", "/api/auth/me")(req, p)) { const s = await requireAuth(req, env, { allowMustChange: true }); return ok({ user: await userView(env, s) }); }

  if (m("POST", "/api/auth/logout")(req, p)) {
    const s = await loadSession(req, env);
    if (s) await env.DB.prepare("DELETE FROM sessions WHERE id_hash=?").bind(s.id_hash).run();
    return ok({ ok: true });
  }

  if (m("POST", "/api/auth/password")(req, p)) {
    const s = await requireAuth(req, env, { allowMustChange: true }), b = await readJson(req), ih = await ipHash(req, env);
    const kUser = `lf:u:${s.username.toLowerCase()}`;
    if (await rlCount(env, kUser, 900) >= 20) throw new HttpError(429, LOCK);
    const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(s.uid).first();
    if (typeof b.current !== "string" || b.current.length > 256 || !safeEqual(await hashPassword(b.current, u.pw_salt, env.PEPPER, u.pw_iter), u.pw_hash)) {
      await rlHit(env, kUser, `lf:i:${ih}`); await audit(env, u.id, "pwchange_fail", null, ih); throw new HttpError(401, "A jelenlegi jelszó hibás");
    }
    checkPassword(b.next, u.username);
    if (b.next === b.current) throw new HttpError(400, "Az új jelszó különbözzön a réginél");
    await setPassword(env, u.id, b.next);
    await revokeUserSessions(env, u.id, s.id_hash); await audit(env, u.id, "pwchange", null, ih);
    return ok({ ok: true });
  }

  // ---------- Hírek ----------
  if (m("GET", "/api/news")(req, p)) {
    const r = (await env.DB.prepare("SELECT url,image,text,posted_at date FROM news ORDER BY posted_at DESC LIMIT 12").all()).results;
    return ok(r, 200, { "Cache-Control": "public, max-age=300" });
  }

  // ---------- Események ----------
  if (m("GET", "/api/events")(req, p)) {
    const since = new Date(Date.now() - 864e5).toISOString();
    const r = (await env.DB.prepare("SELECT id,title,starts_at date,place,descr AS \"desc\" FROM events WHERE starts_at>=? ORDER BY starts_at LIMIT 100").bind(since).all()).results;
    return ok(r, 200, { "Cache-Control": "public, max-age=60" });
  }
  if (m("POST", "/api/events")(req, p)) {
    const s = await requireAuth(req, env, { admin: true }), b = await readJson(req);
    const d = new Date(b.date); if (isNaN(d)) throw new HttpError(400, "Érvénytelen időpont");
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO events(id,title,starts_at,place,descr,created_by,created_at) VALUES(?,?,?,?,?,?,?)")
      .bind(id, str(b.title, { min: 1, max: 150, name: "cím" }), d.toISOString(), str(b.place, { max: 150, name: "helyszín" }), str(b.desc, { max: 500, name: "leírás", multiline: true }), s.uid, now()).run();
    await audit(env, s.uid, "event_add", id); return ok({ id }, 201);
  }
  if ((g = m("DELETE", null, /^\/api\/events\/([0-9a-f-]{36})$/)(req, p))) {
    const s = await requireAuth(req, env, { admin: true });
    await env.DB.prepare("DELETE FROM events WHERE id=?").bind(g[1]).run(); await audit(env, s.uid, "event_del", g[1]); return ok({ ok: true });
  }

  // ---------- Bejelentések ----------
  if (m("GET", "/api/reports")(req, p)) {
    if (url.searchParams.get("scope") === "mine") {
      const s = await requireAuth(req, env);
      const q = s.role === "admin"
        ? env.DB.prepare("SELECT id,category,description,lat,lng,contact,status,created_at FROM reports ORDER BY created_at DESC LIMIT 1000")
        : env.DB.prepare("SELECT r.id,r.category,r.description,r.lat,r.lng,r.contact,r.status,r.created_at FROM reports r JOIN user_cats c ON c.category=r.category AND c.user_id=? ORDER BY r.created_at DESC LIMIT 1000").bind(s.uid);
      return ok((await q.all()).results);
    }
    // Nyilvános nézet: az elérhetőség (személyes adat) soha nem kerül ki.
    return ok((await env.DB.prepare("SELECT id,category,description,lat,lng,status,created_at FROM reports ORDER BY created_at DESC LIMIT 1000").all()).results, 200, { "Cache-Control": "public, max-age=30" });
  }
  if (m("POST", "/api/reports")(req, p)) {
    const ih = await ipHash(req, env), kH = `rp:h:${ih}`, kD = `rp:d:${ih}`;
    if (await rlCount(env, kH, 3600) >= 5 || await rlCount(env, kD, 86400) >= 20) throw new HttpError(429, "Túl sok bejelentés ettől a címről. Próbáld később.");
    const b = await readJson(req);
    if (!CATS.includes(b.category)) throw new HttpError(400, "Érvénytelen problématípus");
    const lat = Number(b.lat), lng = Number(b.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < BOUNDS.latMin || lat > BOUNDS.latMax || lng < BOUNDS.lngMin || lng > BOUNDS.lngMax) throw new HttpError(400, "A hely Mezőberényen kívül esik");
    const description = str(b.description, { min: 5, max: 2000, name: "leírás", multiline: true }), contact = str(b.contact, { max: 120, name: "elérhetőség" }) || null;
    const id = crypto.randomUUID(), t = new Date().toISOString();
    await env.DB.prepare("INSERT INTO reports(id,category,description,lat,lng,contact,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(id, b.category, description, +lat.toFixed(6), +lng.toFixed(6), contact, "uj", t, t).run();
    await rlHit(env, kH, kD); return ok({ id }, 201);
  }
  if ((g = m("PUT", null, /^\/api\/reports\/([0-9a-f-]{36})$/)(req, p))) {
    const s = await requireAuth(req, env), b = await readJson(req);
    if (!STATUSES.includes(b.status)) throw new HttpError(400, "Érvénytelen állapot");
    const r = await env.DB.prepare("SELECT category FROM reports WHERE id=?").bind(g[1]).first();
    // Nem létező és nem jogosult eset azonos válasz (nem szivárogtatunk létezést).
    let allowed = !!r && s.role === "admin";
    if (r && !allowed) allowed = !!(await env.DB.prepare("SELECT 1 x FROM user_cats WHERE user_id=? AND category=?").bind(s.uid, r.category).first());
    if (!allowed) throw new HttpError(403, "Nincs jogosultság");
    await env.DB.prepare("UPDATE reports SET status=?, updated_at=?, updated_by=? WHERE id=?").bind(b.status, new Date().toISOString(), s.uid, g[1]).run();
    await audit(env, s.uid, "report_status", `${g[1]}:${b.status}`); return ok({ ok: true });
  }

  // ---------- Felhasználók (csak admin) ----------
  if (m("GET", "/api/users")(req, p)) {
    await requireAuth(req, env, { admin: true });
    const us = (await env.DB.prepare("SELECT id,username,name,role,must_change,totp_secret_enc FROM users ORDER BY name").all()).results;
    const cs = (await env.DB.prepare("SELECT user_id,category FROM user_cats").all()).results;
    return ok(us.map(u => ({ id: u.id, username: u.username, name: u.name, role: u.role, cats: cs.filter(c => c.user_id === u.id).map(c => c.category), totp: !!u.totp_secret_enc, mustChange: !!u.must_change })));
  }
  if (m("POST", "/api/users")(req, p)) {
    const s = await requireAuth(req, env, { admin: true }), b = await readJson(req);
    const username = str(b.username, { min: 3, max: 32, name: "felhasználónév" }).toLowerCase();
    if (!/^[a-z0-9._-]+$/.test(username)) throw new HttpError(400, "A felhasználónév csak betű, szám, pont, kötőjel, aláhúzás lehet");
    if (!["admin", "kezelo"].includes(b.role)) throw new HttpError(400, "Érvénytelen szerepkör");
    checkPassword(b.password, username);
    const cs = b.role === "admin" ? [] : parseCats(b.cats ?? []), id = crypto.randomUUID(), salt = randomB64u(16), it = iterations(env);
    if (await env.DB.prepare("SELECT 1 x FROM users WHERE username=? COLLATE NOCASE").bind(username).first()) throw new HttpError(409, "A felhasználónév foglalt");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users(id,username,name,role,pw_hash,pw_salt,pw_iter,must_change,created_at) VALUES(?,?,?,?,?,?,?,1,?)")
        .bind(id, username, str(b.name, { min: 1, max: 80, name: "név" }), b.role, await hashPassword(b.password, salt, env.PEPPER, it), salt, it, now()),
      ...cs.map(c => env.DB.prepare("INSERT INTO user_cats(user_id,category) VALUES(?,?)").bind(id, c))]);
    await audit(env, s.uid, "user_add", `${username}:${b.role}`); return ok({ id }, 201);
  }
  if ((g = m("PUT", null, /^\/api\/users\/([0-9a-f-]{36})$/)(req, p))) {
    const s = await requireAuth(req, env, { admin: true }), b = await readJson(req), id = g[1];
    const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(id).first(); if (!u) throw new HttpError(404, "Nincs ilyen felhasználó");
    let revoke = false;
    if (b.role !== undefined) {
      if (!["admin", "kezelo"].includes(b.role)) throw new HttpError(400, "Érvénytelen szerepkör");
      if (u.role === "admin" && b.role !== "admin") await assertNotLastAdmin(env, id);
      await env.DB.prepare("UPDATE users SET role=? WHERE id=?").bind(b.role, id).run(); revoke = true;
    }
    if (b.cats !== undefined) { const cs = parseCats(b.cats);
      await env.DB.batch([env.DB.prepare("DELETE FROM user_cats WHERE user_id=?").bind(id), ...cs.map(c => env.DB.prepare("INSERT INTO user_cats(user_id,category) VALUES(?,?)").bind(id, c))]); }
    if (b.resetTotp === true) { await env.DB.prepare("UPDATE users SET totp_secret_enc=NULL, totp_pending_enc=NULL, totp_last_step=0 WHERE id=?").bind(id).run(); revoke = true; }
    if (b.password !== undefined) { checkPassword(b.password, u.username); await setPassword(env, id, b.password, 1); revoke = true; } // admin által adott jelszó → kötelező csere
    if (revoke) await revokeUserSessions(env, id, id === s.uid ? s.id_hash : null);
    await audit(env, s.uid, "user_edit", `${u.username}:${Object.keys(b).join(",")}`); return ok({ ok: true });
  }
  if ((g = m("DELETE", null, /^\/api\/users\/([0-9a-f-]{36})$/)(req, p))) {
    const s = await requireAuth(req, env, { admin: true }), id = g[1];
    if (id === s.uid) throw new HttpError(400, "Saját fiók nem törölhető");
    const u = await env.DB.prepare("SELECT role,username FROM users WHERE id=?").bind(id).first(); if (!u) throw new HttpError(404, "Nincs ilyen felhasználó");
    if (u.role === "admin") await assertNotLastAdmin(env, id);
    await env.DB.prepare("DELETE FROM users WHERE id=?").bind(id).run(); await audit(env, s.uid, "user_del", u.username); return ok({ ok: true });
  }
  return null;
}

async function setPassword(env, userId, pw, mustChange = 0) {
  const salt = randomB64u(16), it = iterations(env);
  await env.DB.prepare("UPDATE users SET pw_hash=?, pw_salt=?, pw_iter=?, must_change=? WHERE id=?")
    .bind(await hashPassword(pw, salt, env.PEPPER, it), salt, it, mustChange, userId).run();
}
async function assertNotLastAdmin(env, exceptId) {
  const c = (await env.DB.prepare("SELECT COUNT(*) c FROM users WHERE role='admin' AND active=1 AND id<>?").bind(exceptId).first()).c;
  if (c < 1) throw new HttpError(400, "Az utolsó adminisztrátor nem törölhető/fokozható le");
}

// ---------- Ütemezett feladatok ----------
async function cleanup(env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at<?").bind(t),
    env.DB.prepare("DELETE FROM rate_limits WHERE ts<?").bind(t - 2 * 86400),
    env.DB.prepare("DELETE FROM audit_log WHERE ts<?").bind(t - 180 * 86400)]);
}
async function syncNews(env) {
  if (!env.FB_PAGE_ID || !env.FB_ACCESS_TOKEN) return;
  const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(env.FB_PAGE_ID)}/posts?fields=message,full_picture,permalink_url,created_time&limit=12&access_token=${encodeURIComponent(env.FB_ACCESS_TOKEN)}`);
  if (!r.ok) { console.error("FB hiba", r.status); return; }
  const posts = (await r.json()).data || [], https = u => typeof u === "string" && u.startsWith("https://") ? u : null;
  const stmts = posts.filter(x => https(x.permalink_url)).map(x => env.DB.prepare("INSERT INTO news(id,url,image,text,posted_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET text=excluded.text,image=excluded.image")
    .bind(String(x.id), x.permalink_url, https(x.full_picture), String(x.message || "").slice(0, 600), x.created_time));
  if (stmts.length) await env.DB.batch([...stmts, env.DB.prepare("DELETE FROM news WHERE id NOT IN (SELECT id FROM news ORDER BY posted_at DESC LIMIT 30)")]);
}
