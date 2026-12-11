// Adatréteg. API_BASE megadva → a Cloudflare Worker REST API-t hívja (Bearer token).
// Üres API_BASE → DEMÓ mód: minden adat a böngésző localStorage-ában él (NEM biztonságos, csak kipróbálásra).
(() => {
  const C = window.CONFIG, demo = !C.API_BASE;
  const CATS = [
    { id: "utak", name: "Utakkal kapcsolatos", icon: "🛣️", color: "#da251c" },
    { id: "kozterulet", name: "Közterülettel kapcsolatos", icon: "🌳", color: "#2e9b51" },
    { id: "szemetel", name: "Szemeteléssel kapcsolatos", icon: "🗑️", color: "#6b4f2a" },
    { id: "jarda", name: "Járdával kapcsolatos", icon: "🚶", color: "#005ca1" },
    { id: "kulterulet", name: "Külterülettel kapcsolatos", icon: "🌾", color: "#c99700" },
    { id: "kozvilagitas", name: "Közvilágítással kapcsolatos", icon: "💡", color: "#f5b800" },
    { id: "egyeb", name: "Egyéb jellegű", icon: "❓", color: "#5d6b7c" }
  ];
  const STATUS = { uj: "Új", folyamatban: "Folyamatban", megoldva: "Megoldva" };

  // ---------- éles mód ----------
  const tok = { get: () => sessionStorage.getItem("mb_token"), set: t => t ? sessionStorage.setItem("mb_token", t) : sessionStorage.removeItem("mb_token") };
  async function call(path, opt = {}) {
    const r = await fetch(C.API_BASE.replace(/\/$/, "") + path, {
      method: opt.method || "GET",
      headers: { "Content-Type": "application/json", ...(tok.get() ? { Authorization: "Bearer " + tok.get() } : {}) },
      body: opt.body ? JSON.stringify(opt.body) : undefined
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || "Hiba (" + r.status + ")"); e.status = r.status; e.code = d.code; throw e; }
    return d;
  }

  // ---------- demó mód ----------
  const LS = { get: (k, f) => { try { return JSON.parse(localStorage.getItem("mb_" + k)) ?? f; } catch { return f; } }, set: (k, v) => localStorage.setItem("mb_" + k, JSON.stringify(v)) };
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  async function hash(pw, salt) {
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256));
  }
  const rid = () => crypto.randomUUID();
  async function seed() {
    if (LS.get("seeded")) return;
    const salt = rid();
    LS.set("users", [{ id: rid(), username: "admin", name: "Demó adminisztrátor", role: "admin", cats: [], salt, hash: await hash("Demo-2026!", salt), totp: null, mustChange: false }]);
    const d = n => { const x = new Date(); x.setDate(x.getDate() + n); x.setHours(18, 0, 0, 0); return x.toISOString(); };
    LS.set("events", [
      { id: rid(), title: "Minta esemény: Városi piac", date: d(3), place: "Belváros", desc: "Demó adat – a kezelőfelületen törölhető." },
      { id: rid(), title: "Minta esemény: Közösségi sétáló", date: d(9), place: "Városliget", desc: "Demó adat." },
      { id: rid(), title: "Minta esemény: Kulturális est", date: d(16), place: "Művelődési ház", desc: "Demó adat." }
    ]);
    LS.set("reports", []); LS.set("seeded", 1);
  }
  const sess = { get: () => LS.get("sess", null), set: s => s ? LS.set("sess", s) : localStorage.removeItem("mb_sess") };
  const pub = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, cats: u.cats, totp: !!u.totp, mustChange: !!u.mustChange });
  const need = role => { const s = sess.get(); if (!s?.ok) throw new Error("Nincs bejelentkezve"); const u = LS.get("users", []).find(x => x.id === s.uid); if (!u) throw new Error("Ismeretlen felhasználó"); if (role === "admin" && u.role !== "admin") throw new Error("Nincs jogosultság"); return u; };
  const D = {
    async init() { await seed(); },
    async login(username, password) {
      const u = LS.get("users", []).find(x => x.username === username.trim());
      if (!u || u.hash !== await hash(password, u.salt)) throw new Error("Hibás felhasználónév vagy jelszó");
      sess.set({ uid: u.id, ok: false });
      if (!u.totp) { const secret = TOTP.generateSecret(); sess.set({ uid: u.id, ok: false, pending: secret }); return { step: "enroll", secret, uri: TOTP.uri(secret, u.username) }; }
      return { step: "totp" };
    },
    async totp(codeIn) {
      const s = sess.get(); if (!s) throw new Error("Lejárt munkamenet");
      const users = LS.get("users", []), u = users.find(x => x.id === s.uid);
      const secret = u.totp || s.pending;
      if (!await TOTP.verify(secret, codeIn)) throw new Error("Érvénytelen kód");
      if (!u.totp) { u.totp = secret; LS.set("users", users); }
      sess.set({ uid: u.id, ok: true }); return { user: pub(u) };
    },
    async me() { const s = sess.get(); if (!s?.ok) return null; const u = LS.get("users", []).find(x => x.id === s.uid); return u ? pub(u) : null; },
    async logout() { sess.set(null); },
    async news() { return []; },
    async events() { return LS.get("events", []).filter(e => new Date(e.date) >= new Date(Date.now() - 864e5)).sort((a, b) => a.date.localeCompare(b.date)); },
    async addEvent(e) { need("admin"); const l = LS.get("events", []); l.push({ id: rid(), ...e }); LS.set("events", l); },
    async delEvent(id) { need("admin"); LS.set("events", LS.get("events", []).filter(e => e.id !== id)); },
    async reports({ all } = {}) {
      const l = LS.get("reports", []).map(r => ({ moderation: "approved", ...r }));
      if (!all) return l.filter(r => r.moderation === "approved").map(({ contact, ...r }) => r);
      const u = need(); return l.filter(r => u.role === "admin" || (r.moderation === "approved" && u.cats.includes(r.category)));
    },
    async addReport(r) { const l = LS.get("reports", []); const n = { id: rid(), status: "uj", moderation: "pending", created_at: new Date().toISOString(), ...r }; l.unshift(n); LS.set("reports", l); return { id: n.id }; },
    async setStatus(id, status) { const u = need(); const l = LS.get("reports", []); const r = l.find(x => x.id === id);
      if (!r || (u.role !== "admin" && (r.moderation === "pending" || r.moderation === "rejected" || !u.cats.includes(r.category)))) throw new Error("Nincs jogosultság"); r.status = status; LS.set("reports", l); },
    async moderate(id, decision) { need("admin"); const l = LS.get("reports", []); const r = l.find(x => x.id === id); if (!r) throw new Error("Nincs ilyen bejelentés");
      r.moderation = { approve: "approved", reject: "rejected", pending: "pending" }[decision]; LS.set("reports", l); },
    async users() { need("admin"); return LS.get("users", []).map(pub); },
    async addUser(x) { need("admin"); const l = LS.get("users", []);
      if (l.some(u => u.username === x.username)) throw new Error("A felhasználónév foglalt");
      const salt = rid(); l.push({ id: rid(), username: x.username, name: x.name, role: x.role, cats: x.role === "admin" ? [] : x.cats, salt, hash: await hash(x.password, salt), totp: null, mustChange: true }); LS.set("users", l); },
    async updateUser(id, patch) { need("admin"); const l = LS.get("users", []); const u = l.find(x => x.id === id); if (!u) throw new Error("Nincs ilyen felhasználó");
      if (patch.cats) u.cats = patch.cats; if (patch.role) u.role = patch.role; if (patch.resetTotp) u.totp = null;
      if (patch.password) { u.salt = rid(); u.hash = await hash(patch.password, u.salt); u.mustChange = true; } LS.set("users", l); },
    async changePassword(cur, next) { const me = need(), l = LS.get("users", []), u = l.find(x => x.id === me.id);
      if (u.hash !== await hash(cur, u.salt)) throw new Error("A jelenlegi jelszó hibás"); if (next.length < 12) throw new Error("A jelszó legalább 12 karakter legyen");
      u.salt = rid(); u.hash = await hash(next, u.salt); u.mustChange = false; LS.set("users", l); },
    async delUser(id) { const me = need("admin"); if (me.id === id) throw new Error("Saját fiók nem törölhető"); LS.set("users", LS.get("users", []).filter(u => u.id !== id)); }
  };

  // ---------- éles mód ----------
  const R = {
    async init() {},
    async login(username, password) { const d = await call("/api/auth/login", { method: "POST", body: { username, password } }); tok.set(d.token); return d; },
    async totp(code) { const d = await call("/api/auth/totp", { method: "POST", body: { code } }); tok.set(d.token); return d; },
    async me() { if (!tok.get()) return null; try { return (await call("/api/auth/me")).user; } catch { tok.set(null); return null; } },
    async logout() { try { await call("/api/auth/logout", { method: "POST" }); } catch {} tok.set(null); },
    news: () => call("/api/news"), events: () => call("/api/events"),
    addEvent: e => call("/api/events", { method: "POST", body: e }), delEvent: id => call("/api/events/" + id, { method: "DELETE" }),
    reports: ({ all } = {}) => call(all ? "/api/reports?scope=mine" : "/api/reports"),
    addReport: r => call("/api/reports", { method: "POST", body: r }),
    setStatus: (id, status) => call("/api/reports/" + id, { method: "PUT", body: { status } }),
    moderate: (id, decision) => call("/api/reports/" + id + "/moderate", { method: "PUT", body: { decision } }),
    changePassword: (current, next) => call("/api/auth/password", { method: "POST", body: { current, next } }),
    users: () => call("/api/users"), addUser: u => call("/api/users", { method: "POST", body: u }),
    updateUser: (id, p) => call("/api/users/" + id, { method: "PUT", body: p }), delUser: id => call("/api/users/" + id, { method: "DELETE" })
  };

  window.API = { demo, CATS, STATUS, cat: id => CATS.find(c => c.id === id) || CATS[6], ...(demo ? D : R) };
})();
