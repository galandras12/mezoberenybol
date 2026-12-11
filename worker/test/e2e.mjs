// Végponttól végpontig teszt egy helyben futó Workerrel (npm run dev).
// Előfeltétel: `boss` admin létrehozva (scripts/create-admin.mjs), ADMIN_PASSWORD=Tesztelo-Jelszo-2026.
import { generateSecret, _codeFor } from "../src/totp.js";
const BASE = process.env.BASE || "http://localhost:8788", ORIGIN = "https://galandras12.github.io", ADMIN_PW = process.env.ADMIN_PASSWORD || "Tesztelo-Jelszo-2026";
let pass = 0, fail = 0;
const t = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "  ✓ " : "  ✗ ") + name + (cond ? "" : "  " + extra)); };
async function api(method, path, { token, body, origin = ORIGIN, ct = "application/json" } = {}) {
  const r = await fetch(BASE + path, { method, headers: { ...(origin ? { Origin: origin } : {}), ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": ct } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch {} return { s: r.status, d, h: r.headers };
}
const step = () => Math.floor(Date.now() / 30000);
// Teljes belépés; enrollSecret: első belépésnél a szerver adja a kulcsot.
async function fullLogin(username, password, secret, offset = 0) {
  const l = await api("POST", "/api/auth/login", { body: { username, password } });
  if (l.s !== 200) return { fail: l };
  const sec = secret || l.d.secret, code = await _codeFor(sec, step() + offset);
  const v = await api("POST", "/api/auth/totp", { token: l.d.token, body: { code } });
  return { l, v, secret: sec, code, token: v.d?.token };
}
const run = async () => {
  const stamp = Date.now().toString(36);
  console.log("Alap / CORS / fejlécek");
  let r = await api("GET", "/api/events"); t("események publikusak", r.s === 200 && Array.isArray(r.d));
  t("biztonsági fejlécek", r.h.get("x-content-type-options") === "nosniff" && r.h.get("strict-transport-security") && r.h.get("access-control-allow-origin") === ORIGIN);
  r = await api("GET", "/api/events", { origin: "https://evil.example" }); t("idegen origin tiltva (403)", r.s === 403);
  r = await api("GET", "/api/users"); t("névtelen: /api/users → 401", r.s === 401);
  r = await api("POST", "/api/reports", { body: { x: 1 }, ct: "text/plain" }); t("nem JSON content-type → 415", r.s === 415);

  console.log("Belépés, TOTP");
  r = await api("POST", "/api/auth/login", { body: { username: "boss", password: "rossz-jelszo-123" } }); t("rossz jelszó → 401 általános üzenettel", r.s === 401 && r.d.error === "Hibás felhasználónév vagy jelszó");
  r = await api("POST", "/api/auth/login", { body: { username: "nincsilyen", password: "rossz-jelszo-123" } }); t("ismeretlen user → ugyanaz az üzenet", r.s === 401 && r.d.error === "Hibás felhasználónév vagy jelszó");
  let l = await api("POST", "/api/auth/login", { body: { username: "boss", password: ADMIN_PW } });
  t("jelszó OK, első belépés: TOTP-beállítás", l.s === 200 && l.d.step === "enroll" && l.d.secret && l.d.uri.startsWith("otpauth://totp/"));
  r = await api("GET", "/api/auth/me", { token: l.d.token }); t("részleges (jelszó-fázisú) token nem használható API-ra", r.s === 401);
  r = await api("GET", "/api/users", { token: l.d.token }); t("részleges token admin-végponton is 401", r.s === 401);
  r = await api("POST", "/api/auth/totp", { token: l.d.token, body: { code: "000000" } }); t("rossz TOTP → 401", r.s === 401);
  const code = await _codeFor(l.d.secret, step());
  r = await api("POST", "/api/auth/totp", { token: l.d.token, body: { code } }); t("helyes TOTP → teljes munkamenet", r.s === 200 && r.d.token && r.d.user.role === "admin" && r.d.user.totp === true, JSON.stringify(r.d));
  const secret = l.d.secret; let A = r.d.token;
  // visszajátszás: ugyanaz a kód nem használható újra
  let l2 = await api("POST", "/api/auth/login", { body: { username: "boss", password: ADMIN_PW } });
  t("második belépés már TOTP-lépést kér", l2.d.step === "totp");
  r = await api("POST", "/api/auth/totp", { token: l2.d.token, body: { code } }); t("TOTP visszajátszás elutasítva", r.s === 401);
  const next = await _codeFor(secret, step() + 1);
  r = await api("POST", "/api/auth/totp", { token: l2.d.token, body: { code: next } }); t("következő időlépés kódja elfogadva", r.s === 200, JSON.stringify(r.d));
  A = r.d.token || A;
  // 5 rossz kód → a jelszó-fázisú munkamenet megsemmisül
  l2 = await api("POST", "/api/auth/login", { body: { username: "boss", password: ADMIN_PW } });
  for (let i = 0; i < 5; i++) await api("POST", "/api/auth/totp", { token: l2.d.token, body: { code: "111111" } });
  r = await api("POST", "/api/auth/totp", { token: l2.d.token, body: { code: await _codeFor(secret, step() + 1) } }); t("5 hibás kód után a munkamenet törölve", r.s === 401 && r.d.error.includes("Lejárt"));
  // kizárás
  for (let i = 0; i < 5; i++) await api("POST", "/api/auth/login", { body: { username: "nobody" + stamp, password: "x-x-x-x-x-x-x-x" } });
  r = await api("POST", "/api/auth/login", { body: { username: "nobody" + stamp, password: "x-x-x-x-x-x-x-x" } }); t("5 hibás jelszó után kizárás (429)", r.s === 429);

  console.log("Bejelentések");
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "Kátyú a fő úton", lat: 46.8236, lng: 21.0239, contact: "teszt@example.com" } }); t("bejelentés létrehozva", r.s === 201); const rUtak = r.d.id;
  r = await api("POST", "/api/reports", { body: { category: "jarda", description: "Törött járdalap", lat: 46.825, lng: 21.025 } }); t("második bejelentés (jarda)", r.s === 201); const rJarda = r.d.id;
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "Budapest", lat: 47.5, lng: 19.04 } }); t("Mezőberényen kívüli hely → 400", r.s === 400);
  r = await api("POST", "/api/reports", { body: { category: "hacker", description: "valami", lat: 46.82, lng: 21.02 } }); t("érvénytelen kategória → 400", r.s === 400);
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "rövid", lat: "x", lng: 21 } }); t("érvénytelen koordináta → 400", r.s === 400);
  r = await api("GET", "/api/reports"); t("publikus lista nem tartalmaz elérhetőséget", r.s === 200 && r.d.length >= 2 && !JSON.stringify(r.d).includes("teszt@example.com") && r.d.every(x => !("contact" in x)));
  r = await api("GET", "/api/reports?scope=mine"); t("scope=mine belépés nélkül → 401", r.s === 401);
  r = await api("GET", "/api/reports?scope=mine", { token: A }); t("admin látja az elérhetőséget", r.s === 200 && r.d.some(x => x.contact === "teszt@example.com"));
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "XSS <img src=x onerror=alert(1)>", lat: 46.82, lng: 21.02 } }); t("harmadik bejelentés (HTML szövegként tárolva)", r.s === 201);
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "negyedik", lat: 46.82, lng: 21.02 } });
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "ötödik", lat: 46.82, lng: 21.02 } });
  r = await api("POST", "/api/reports", { body: { category: "utak", description: "hatodik", lat: 46.82, lng: 21.02 } }); t("óránkénti rate limit (429)", r.s === 429);

  console.log("Felhasználók és jogosultságok");
  const kn = "kezelo" + stamp, kpw = "Kezdo-Jelszo-" + stamp;
  r = await api("POST", "/api/users", { token: A, body: { username: kn, name: "Teszt Kezelő", password: "rovid", role: "kezelo", cats: ["jarda"] } }); t("gyenge jelszó elutasítva", r.s === 400);
  r = await api("POST", "/api/users", { token: A, body: { username: kn, name: "Teszt Kezelő", password: kpw, role: "kezelo", cats: ["jarda", "nincs"] } }); t("érvénytelen kör elutasítva", r.s === 400);
  r = await api("POST", "/api/users", { token: A, body: { username: kn, name: "Teszt Kezelő", password: kpw, role: "kezelo", cats: ["jarda"] } }); t("kezelő létrehozva", r.s === 201); const kid = r.d.id;
  r = await api("POST", "/api/users", { token: A, body: { username: kn.toUpperCase(), name: "Dup", password: kpw, role: "kezelo", cats: [] } }); t("duplikált felhasználónév (kis/nagybetű) → 409", r.s === 409);
  let K = await fullLogin(kn, kpw); t("kezelő belépett TOTP-vel", !!K.token, JSON.stringify(K.v?.d));
  r = await api("GET", "/api/auth/me", { token: K.token }); t("első belépés: mustChange jelzett", r.d?.user?.mustChange === true);
  r = await api("GET", "/api/reports?scope=mine", { token: K.token }); t("jelszócsere előtt az adat-API tiltva", r.s === 403 && r.d.code === "password_change_required");
  r = await api("POST", "/api/auth/password", { token: K.token, body: { current: "rossz", next: "Uj-Jelszo-Hosszu-1" } }); t("jelszócsere rossz jelenlegi jelszóval → 401", r.s === 401);
  r = await api("POST", "/api/auth/password", { token: K.token, body: { current: kpw, next: "rovid" } }); t("jelszócsere gyenge jelszóval → 400", r.s === 400);
  r = await api("POST", "/api/auth/password", { token: K.token, body: { current: kpw, next: "Uj-Jelszo-Hosszu-" + stamp } }); t("jelszócsere sikeres", r.s === 200);
  r = await api("GET", "/api/reports?scope=mine", { token: K.token }); t("csere után a kezelő csak a saját körét látja", r.s === 200 && r.d.length >= 1 && r.d.every(x => x.category === "jarda"), JSON.stringify(r.d));
  r = await api("PUT", `/api/reports/${rUtak}`, { token: K.token, body: { status: "megoldva" } }); t("nem hozzá rendelt kör módosítása → 403", r.s === 403);
  r = await api("PUT", `/api/reports/${rJarda}`, { token: K.token, body: { status: "folyamatban" } }); t("hozzá rendelt kör módosítása → 200", r.s === 200);
  r = await api("PUT", `/api/reports/${rJarda}`, { token: K.token, body: { status: "törölve" } }); t("érvénytelen állapot → 400", r.s === 400);
  r = await api("GET", "/api/users", { token: K.token }); t("kezelő nem éri el a felhasználólistát (403)", r.s === 403);
  r = await api("POST", "/api/events", { token: K.token, body: { title: "x", date: new Date().toISOString() } }); t("kezelő nem hozhat létre eseményt (403)", r.s === 403);
  r = await api("PUT", `/api/users/${kid}`, { token: K.token, body: { role: "admin" } }); t("jogosultság-emelés kezelőként → 403", r.s === 403);
  // admin: kör módosítás, TOTP reset, jelszó reset → munkamenet-visszavonás
  r = await api("PUT", `/api/users/${kid}`, { token: A, body: { cats: ["utak"] } }); t("admin módosítja a köröket", r.s === 200);
  r = await api("GET", "/api/reports?scope=mine", { token: K.token }); t("új körök azonnal érvényesek", r.s === 200 && r.d.every(x => x.category === "utak"));
  r = await api("PUT", `/api/users/${kid}`, { token: A, body: { resetTotp: true } }); t("admin TOTP-resetet kér", r.s === 200);
  r = await api("GET", "/api/auth/me", { token: K.token }); t("reset után a régi munkamenet érvénytelen", r.s === 401);
  r = await api("POST", "/api/events", { token: A, body: { title: "Teszt <b>esemény</b>", date: new Date(Date.now() + 864e5).toISOString(), place: "Piac", desc: "d" } }); t("admin eseményt hoz létre", r.s === 201); const eid = r.d.id;
  r = await api("DELETE", `/api/events/${eid}`, { token: A }); t("admin eseményt töröl", r.s === 200);
  r = await api("GET", "/api/users", { token: A }); const me = r.d.find(u => u.username === "boss");
  r = await api("DELETE", `/api/users/${me.id}`, { token: A }); t("saját fiók nem törölhető", r.s === 400);
  r = await api("PUT", `/api/users/${me.id}`, { token: A, body: { role: "kezelo" } }); t("utolsó admin nem fokozható le", r.s === 400);
  r = await api("DELETE", `/api/users/${kid}`, { token: A }); t("felhasználó törölhető", r.s === 200);
  r = await api("POST", "/api/auth/logout", { token: A }); r = await api("GET", "/api/users", { token: A }); t("kijelentkezés után a token érvénytelen", r.s === 401);
  console.log(`\n${pass} sikeres, ${fail} sikertelen`); process.exit(fail ? 1 : 0);
};
run().catch(e => { console.error(e); process.exit(1); });
