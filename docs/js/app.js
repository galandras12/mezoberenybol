(() => {
  const C = window.CONFIG, A = window.API, $ = s => document.querySelector(s);
  // Biztonságos DOM-építő: minden szöveg textContent-tel kerül be (nincs XSS).
  const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ""); else if (v !== false && v != null) e.setAttribute(k, v); }
    for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
  const fmtDate = iso => new Date(iso).toLocaleString("hu-HU", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const fmtDay = iso => new Date(iso).toLocaleDateString("hu-HU", { year: "numeric", month: "long", day: "numeric" });
  let user = null, reports = [], filter = null;

  // ---------- Térképek ----------
  const tiles = () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© <a href='https://www.openstreetmap.org/copyright'>OpenStreetMap</a>-közreműködők" });
  const mk = (map) => { map.setMaxBounds(L.latLngBounds(C.MAP_BOUNDS).pad(.5)); return map; };
  const pin = c => L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -32],
    html: `<div class="pin" style="background:${c.color}"><i>${c.icon}</i></div>` });
  const map = mk(L.map("map", { center: C.MAP_CENTER, zoom: C.MAP_ZOOM })); tiles().addTo(map);
  const map2 = mk(L.map("map2", { center: C.MAP_CENTER, zoom: C.MAP_ZOOM })); tiles().addTo(map2);
  const layer = L.layerGroup().addTo(map2), layer1 = L.layerGroup().addTo(map);
  let picked = null, pickMarker = null;
  function setPick(ll) {
    picked = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) };
    const c = A.cat($("#repCat").value || "egyeb");
    if (pickMarker) pickMarker.setLatLng(ll).setIcon(pin(c)); else pickMarker = L.marker(ll, { icon: pin(c), draggable: true }).addTo(map).on("dragend", e => setPick(e.target.getLatLng()));
    const el = $("#repLoc"); el.className = "loc ok"; el.textContent = `📍 Kiválasztott hely: ${picked.lat}, ${picked.lng}`;
  }
  map.on("click", e => setPick(e.latlng));
  $("#geoBtn").onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { const ll = L.latLng(p.coords.latitude, p.coords.longitude); setPick(ll); map.setView(ll, 17); }, () => err("A helyzet nem érhető el – kattints a térképre.")) : err("A böngésző nem támogatja a helymeghatározást.");
  const err = m => $("#repErr").textContent = m || "";
  const invalidate = () => { map.invalidateSize(); map2.invalidateSize(); };

  // ---------- Bejelentő űrlap ----------
  const sel = $("#repCat");
  sel.append(h("option", { value: "" }, "Válassz típust…"), ...A.CATS.map(c => h("option", { value: c.id }, `${c.icon}  ${c.name}`)));
  sel.onchange = () => picked && pickMarker && pickMarker.setIcon(pin(A.cat(sel.value)));
  $("#repForm").addEventListener("submit", async ev => {
    ev.preventDefault(); err();
    const category = sel.value, description = $("#repDesc").value.trim();
    if (!category) return err("Válaszd ki a probléma típusát.");
    if (description.length < 5) return err("Írj egy rövid leírást (min. 5 karakter).");
    if (!picked) return err("Jelöld meg a helyet a térképen.");
    const btn = ev.submitter; btn.disabled = true;
    try { await A.addReport({ category, description, contact: $("#repContact").value.trim() || undefined, ...picked });
      ev.target.reset(); picked = null; if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
      const el = $("#repLoc"); el.className = "loc"; el.textContent = "✅ Köszönjük! A bejelentés beérkezett, ellenőrzés után jelenik meg a térképen."; await loadReports(); toast();
    } catch (e) { err(e.message); } finally { btn.disabled = false; }
  });
  function toast() { $("#terkep").scrollIntoView(); }

  // ---------- Bejelentések a térképen ----------
  function drawReports() {
    layer.clearLayers(); layer1.clearLayers();
    for (const r of reports) {
      if (filter && r.category !== filter) continue;
      const c = A.cat(r.category);
      const pop = h("div", {}, h("b", {}, c.icon + " " + c.name), h("br"), h("span", { class: "st " + r.status }, A.STATUS[r.status]), h("p", { style: "margin:.4rem 0 0" }, r.description), h("small", {}, fmtDate(r.created_at)));
      L.marker([r.lat, r.lng], { icon: pin(c) }).bindPopup(pop).addTo(layer);
      L.circleMarker([r.lat, r.lng], { radius: 6, color: "#fff", weight: 2, fillColor: c.color, fillOpacity: 1 }).addTo(layer1);
    }
  }
  function drawChips() {
    const box = $("#mapChips"); box.replaceChildren(h("button", { class: "chip" + (!filter ? " on" : ""), onclick: () => { filter = null; drawChips(); drawReports(); } }, "Mind"),
      ...A.CATS.map(c => h("button", { class: "chip" + (filter === c.id ? " on" : ""), onclick: () => { filter = c.id; drawChips(); drawReports(); } }, c.icon + " " + c.name)));
  }
  async function loadReports() {
    reports = await A.reports(); drawReports();
    $("#statOpen").textContent = reports.filter(r => r.status !== "megoldva").length;
    $("#statDone").textContent = reports.filter(r => r.status === "megoldva").length;
  }

  // ---------- Események ----------
  async function loadEvents() {
    const ev = await A.events(), box = $("#evList"); $("#statEv").textContent = ev.length;
    box.replaceChildren(...(ev.length ? ev.map(e => { const d = new Date(e.date);
      return h("article", { class: "card ev" }, h("div", { class: "date" }, h("b", {}, d.getDate()), h("span", {}, d.toLocaleDateString("hu-HU", { month: "short" }))),
        h("div", {}, h("h3", {}, e.title), h("small", {}, "🕕 " + fmtDate(e.date)), e.place && h("small", {}, "📍 " + e.place), e.desc && h("p", { style: "margin:.4rem 0 0" }, e.desc))); })
      : [h("div", { class: "card empty" }, "Jelenleg nincs közelgő esemény.")]));
  }

  // ---------- Hírek ----------
  async function loadNews() {
    const fb = $("#fbBox");
    if (C.FB_PAGE_URL) {
      const u = "https://www.facebook.com/plugins/page.php?" + new URLSearchParams({ href: C.FB_PAGE_URL, tabs: "timeline", width: 500, height: 640, small_header: "true", adapt_container_width: "true", hide_cover: "false", show_facepile: "false", locale: "hu_HU" });
      fb.replaceChildren(h("iframe", { src: u, title: "Facebook oldal hírfolyama", loading: "lazy", allow: "encrypted-media", referrerpolicy: "no-referrer-when-downgrade" }));
    } else fb.replaceChildren(h("div", { class: "empty" }, h("b", {}, "Facebook hírfolyam"), h("p", {}, "Add meg a város nyilvános Facebook-oldalának URL-jét a ", h("code", {}, "js/config.js"), " fájl ", h("code", {}, "FB_PAGE_URL"), " mezőjében.")));
    let posts = []; try { posts = (await A.news()).filter(x => /^https:\/\//.test(x.url || "")); } catch {}
    $("#newsList").replaceChildren(...(posts.length ? posts.map(p => h("a", { class: "card post", href: p.url, target: "_blank", rel: "noopener noreferrer", style: "text-decoration:none;color:inherit" },
      /^https:\/\//.test(p.image || "") ? h("img", { src: p.image, alt: "", loading: "lazy" }) : h("div"), h("div", {}, h("time", {}, fmtDate(p.date)), h("h3", {}, (p.text || "").slice(0, 90)), h("small", {}, "Tovább a Facebookon →")))) :
      [h("div", { class: "card empty" }, h("b", {}, "A hírek összegyűjtése hamarosan"), h("p", {}, "A szerveroldali hírgyűjtő (Facebook Graph API) bekötése után a legfrissebb bejegyzések itt jelennek meg kártyákon. Addig a jobb oldali beágyazott hírfolyam használható."))]));
  }

  // ---------- Belépés (felhasználónév + jelszó + kötelező TOTP) ----------
  const dlg = $("#loginDlg"), lb = $("#loginBody");
  function openLogin() { $("#loginTitle").textContent = "Belépés"; stepCreds(); dlg.showModal(); }
  function stepCreds() {
    const e = h("div", { class: "err", role: "alert" });
    lb.replaceChildren(h("form", { class: "f", onsubmit: async ev => { ev.preventDefault(); e.textContent = "";
        try { const r = await A.login($("#lu").value, $("#lp").value); r.step === "enroll" ? stepEnroll(r) : stepCode(); } catch (x) { e.textContent = x.message; } } },
      h("p", { class: "notice info", style: "margin:0" }, "1. lépés a 2-ből: felhasználónév és jelszó. A belépéshez kötelező a hitelesítő alkalmazás kódja is."),
      h("label", { class: "l" }, "Felhasználónév", h("input", { class: "in", id: "lu", autocomplete: "username", required: true, autocapitalize: "none" })),
      h("label", { class: "l" }, "Jelszó", h("input", { class: "in", id: "lp", type: "password", autocomplete: "current-password", required: true })),
      e, h("button", { class: "btn btn-blue" }, "Tovább")));
    A.demo && lb.append(h("p", { class: "notice", style: "margin-top:1rem;font-size:.82rem" }, "Demó mód – fiók: ", h("b", {}, "admin"), " / ", h("b", {}, "Demo-2026!"), ". Az első belépéskor a TOTP-t be kell állítani (QR-kód)."));
    setTimeout(() => $("#lu").focus(), 50);
  }
  function codeForm(label, onOk) {
    const e = h("div", { class: "err", role: "alert" });
    return h("form", { class: "f", onsubmit: async ev => { ev.preventDefault(); e.textContent = ""; try { await onOk($("#lc").value); } catch (x) { e.textContent = x.message; } } },
      h("label", { class: "l" }, label, h("input", { class: "in otp", id: "lc", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 7, pattern: "[0-9 ]{6,7}", required: true, placeholder: "000000" })), e, h("button", { class: "btn btn-blue" }, "Belépés"));
  }
  const finish = async r => { user = r.user; if (user.mustChange) return stepPassword(true); dlg.close(); await refreshUser(); location.hash = "#kezelo"; };
  function stepCode() { lb.replaceChildren(h("p", { class: "notice info", style: "margin-top:0" }, "2. lépés a 2-ből: add meg a hitelesítő alkalmazásban látható 6 jegyű kódot."), codeForm("Hitelesítő kód (TOTP)", async c => finish(await A.totp(c)))); setTimeout(() => $("#lc").focus(), 50); }
  function stepEnroll(r) {
    const qr = qrcode(0, "M"); qr.addData(r.uri); qr.make();
    const box = h("div", { class: "qr" }); box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    lb.replaceChildren(h("p", { class: "notice", style: "margin-top:0" }, "Első belépés: állítsd be a kétlépcsős hitelesítést. Olvasd be a QR-kódot egy hitelesítő alkalmazással (pl. Google Authenticator, Microsoft Authenticator, Aegis), majd add meg a megjelenő kódot."),
      box, h("p", { style: "margin:.6rem 0 .2rem;font-size:.82rem" }, "Vagy add meg kézzel a kulcsot:"), h("code", { class: "sec" }, r.secret),
      codeForm("Kód a megerősítéshez", async c => finish(await A.totp(c))));
  }
  function stepPassword(forced) {
    $("#loginTitle").textContent = "Jelszó módosítása";
    const e = h("div", { class: "err", role: "alert" });
    lb.replaceChildren(h("form", { class: "f", onsubmit: async ev => { ev.preventDefault(); e.textContent = "";
        if ($("#pn").value !== $("#pn2").value) return e.textContent = "A két új jelszó nem egyezik.";
        try { await A.changePassword($("#pc").value, $("#pn").value); $("#loginTitle").textContent = "Belépés"; dlg.close(); await refreshUser(); if (forced) location.hash = "#kezelo"; } catch (x) { e.textContent = x.message; } } },
      forced && h("p", { class: "notice", style: "margin:0" }, "Biztonsági okból az első belépéskor (vagy adminisztrátori jelszóváltás után) új jelszót kell megadnod."),
      h("label", { class: "l" }, "Jelenlegi jelszó", h("input", { class: "in", id: "pc", type: "password", autocomplete: "current-password", required: true })),
      h("label", { class: "l" }, "Új jelszó (min. 12 karakter)", h("input", { class: "in", id: "pn", type: "password", autocomplete: "new-password", minlength: 12, required: true })),
      h("label", { class: "l" }, "Új jelszó újra", h("input", { class: "in", id: "pn2", type: "password", autocomplete: "new-password", minlength: 12, required: true })), e, h("button", { class: "btn btn-blue" }, "Mentés")));
    if (!dlg.open) dlg.showModal();
  }
  $("#loginClose").onclick = () => dlg.close();
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

  async function refreshUser() {
    user = await A.me();
    const b = $("#loginBtn"), t = $("#tabLogin");
    b.textContent = user ? "Kilépés" : "Belépés"; t.lastChild.textContent = user ? "Kilépés" : "Belépés";
    $("#menuAdmin").hidden = !user; $("#kezelo").hidden = !user;
    if (user?.mustChange) { stepPassword(true); await loadReports(); return; }
    if (user) { $("#whoami").textContent = `${user.name} (${user.role === "admin" ? "adminisztrátor" : "kezelő"})` + (user.role !== "admin" ? " – kezelt körök: " + (user.cats.map(c => A.cat(c).name).join(", ") || "még nincs hozzárendelve") : ""); renderAdmin(); }
    await loadReports();
  }
  const authClick = async e => { e.preventDefault(); if (user) { await A.logout(); location.hash = "#top"; await refreshUser(); } else openLogin(); };
  $("#loginBtn").onclick = authClick; $("#tabLogin").onclick = authClick;

  // ---------- Kezelőfelület ----------
  let tab = "reports";
  function renderAdmin() {
    const tabs = [["reports", "Bejelentések"], ...(user.role === "admin" ? [["users", "Felhasználók"], ["events", "Események"]] : []), ["account", "Fiókom"]];
    if (!tabs.some(t => t[0] === tab)) tab = "reports";
    $("#adminTabs").replaceChildren(...tabs.map(([k, n]) => h("button", { class: tab === k ? "on" : "", onclick: () => { tab = k; renderAdmin(); } }, n)));
    ({ reports: adminReports, users: adminUsers, events: adminEvents, account: adminAccount })[tab]().catch(async e => { if (e.status === 401) { await A.logout(); return refreshUser(); } $("#adminBody").replaceChildren(h("div", { class: "err" }, e.message)); });
  }
  async function adminAccount() {
    const e = h("div", { class: "err", role: "alert" });
    $("#adminBody").replaceChildren(h("form", { class: "f", style: "max-width:420px", onsubmit: async ev => { ev.preventDefault(); e.className = "err"; e.textContent = "";
        const f = ev.target.elements; if (f.n.value !== f.n2.value) return e.textContent = "A két új jelszó nem egyezik.";
        try { await A.changePassword(f.c.value, f.n.value); ev.target.reset(); e.className = "notice info"; e.textContent = "A jelszó módosítva. Más eszközökön kijelentkeztettünk."; } catch (x) { e.textContent = x.message; } } },
      h("h3", {}, "Jelszó módosítása"),
      h("label", { class: "l" }, "Jelenlegi jelszó", h("input", { class: "in", name: "c", type: "password", autocomplete: "current-password", required: true })),
      h("label", { class: "l" }, "Új jelszó (min. 12 karakter)", h("input", { class: "in", name: "n", type: "password", autocomplete: "new-password", minlength: 12, required: true })),
      h("label", { class: "l" }, "Új jelszó újra", h("input", { class: "in", name: "n2", type: "password", autocomplete: "new-password", minlength: 12, required: true })), e, h("button", { class: "btn btn-blue", style: "justify-self:start" }, "Mentés")));
  }
  let modView = null; // admin: "pending" | "approved" | "rejected" | "all"
  async function adminReports() {
    const all = await A.reports({ all: true }), body = $("#adminBody"), isAdmin = user.role === "admin", mod = r => r.moderation || "approved";
    if (!all.length) return body.replaceChildren(h("div", { class: "empty" }, isAdmin ? "Még nincs bejelentés." : "Nincs a hozzád rendelt körökhöz tartozó bejelentés."));
    const cnt = k => all.filter(r => mod(r) === k).length;
    if (isAdmin && !modView) modView = cnt("pending") ? "pending" : "all";
    const list = !isAdmin || modView === "all" ? all : all.filter(r => mod(r) === modView);
    const act = async (id, decision) => { try { await A.moderate(id, decision); await loadReports(); await adminReports(); } catch (x) { alert(x.message); } };
    const chips = isAdmin ? h("div", { class: "chips" }, [["pending", `Jóváhagyásra vár (${cnt("pending")})`], ["approved", `Jóváhagyott (${cnt("approved")})`], ["rejected", `Elutasított / spam (${cnt("rejected")})`], ["all", "Mind"]]
      .map(([k, t]) => h("button", { class: "chip" + (modView === k ? " on" : ""), onclick: () => { modView = k; adminReports(); } }, t))) : null;
    const head = ["Dátum", "Típus", "Leírás", "Hely", "Állapot", ...(isAdmin ? ["Moderáció"] : [])];
    const rows = list.length ? h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, head.map(x => h("th", {}, x)))),
      h("tbody", {}, list.map(r => { const c = A.cat(r.category), m = mod(r);
        const s = h("select", { class: "in", "aria-label": "Állapot", disabled: m !== "approved", onchange: async () => { try { await A.setStatus(r.id, s.value); await loadReports(); } catch (x) { alert(x.message); } } },
          Object.entries(A.STATUS).map(([k, v]) => h("option", { value: k, selected: k === r.status }, v)));
        const btns = m === "pending" ? [h("button", { class: "btn btn-blue btn-sm", onclick: () => act(r.id, "approve") }, "✔ Jóváhagy"), " ", h("button", { class: "btn btn-red btn-sm", onclick: () => act(r.id, "reject") }, "✖ Spam")]
          : m === "approved" ? [h("small", {}, "Nyilvános "), h("button", { class: "btn btn-line btn-sm", onclick: () => act(r.id, "reject") }, "Elrejt")]
          : [h("small", {}, "Elutasítva (30 nap után törlődik) "), h("button", { class: "btn btn-line btn-sm", onclick: () => act(r.id, "approve") }, "Visszaállít")];
        return h("tr", {}, h("td", {}, fmtDate(r.created_at)), h("td", {}, c.icon + " " + c.name), h("td", {}, r.description, r.contact && h("div", {}, h("small", {}, "✉ " + r.contact))),
          h("td", {}, h("a", { href: `https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=18/${r.lat}/${r.lng}`, target: "_blank", rel: "noopener noreferrer" }, "Megnyitás")), h("td", {}, s),
          ...(isAdmin ? [h("td", {}, btns)] : [])); })))) : h("div", { class: "empty" }, "Ebben a nézetben nincs bejelentés.");
    body.replaceChildren(...(chips ? [chips] : []), rows);
  }
  async function adminUsers() {
    const list = await A.users(), body = $("#adminBody");
    const pick = (checked = []) => h("div", { class: "cat-pick" }, A.CATS.map(c => h("label", {}, h("input", { type: "checkbox", value: c.id, checked: checked.includes(c.id) }), h("span", {}, c.icon + " " + c.name))));
    const vals = box => [...box.querySelectorAll("input:checked")].map(i => i.value);
    const np = pick(), form = h("form", { class: "f", style: "margin-bottom:1.5rem;padding-bottom:1.5rem;border-bottom:1px solid #e8edf3", onsubmit: async ev => { ev.preventDefault(); const g = k => form.elements[k].value;
        try { await A.addUser({ username: g("u").trim(), name: g("n").trim(), password: g("p"), role: g("r"), cats: vals(np) }); adminUsers(); } catch (x) { fe.textContent = x.message; } } });
    const fe = h("div", { class: "err" });
    form.append(h("h3", {}, "Új felhasználó"), h("div", { class: "grid2" },
      h("label", { class: "l" }, "Felhasználónév", h("input", { class: "in", name: "u", required: true, autocapitalize: "none" })),
      h("label", { class: "l" }, "Teljes név", h("input", { class: "in", name: "n", required: true })),
      h("label", { class: "l" }, "Kezdő jelszó (min. 12 karakter, első belépéskor cserélni kell)", h("input", { class: "in", name: "p", type: "password", minlength: 12, required: true, autocomplete: "new-password" })),
      h("label", { class: "l" }, "Szerepkör", h("select", { class: "in", name: "r" }, h("option", { value: "kezelo" }, "Kezelő (kijelölt problémakörök)"), h("option", { value: "admin" }, "Adminisztrátor (mindent lát)")))),
      h("label", { class: "l" }, "Kezelt problémakörök (kezelő szerepkörnél)"), np, fe, h("button", { class: "btn btn-blue", style: "justify-self:start" }, "Létrehozás"),
      h("small", {}, "Az új felhasználó az első belépéskor állítja be a TOTP-hitelesítést."));
    body.replaceChildren(form, h("h3", { style: "margin-bottom:.6rem" }, "Felhasználók"), h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["Név", "Szerepkör", "Kezelt körök", "TOTP", ""].map(x => h("th", {}, x)))),
      h("tbody", {}, list.map(u => { const cp = pick(u.cats);
        const save = h("button", { class: "btn btn-line btn-sm", onclick: async () => { try { await A.updateUser(u.id, { cats: vals(cp) }); save.textContent = "Mentve ✓"; } catch (x) { alert(x.message); } } }, "Körök mentése");
        return h("tr", {}, h("td", {}, h("b", {}, u.name), h("br"), h("small", {}, u.username)), h("td", {}, u.role === "admin" ? "Adminisztrátor" : "Kezelő"),
          h("td", {}, u.role === "admin" ? h("small", {}, "Minden kör") : [cp, save]), h("td", {}, u.totp ? "✅ beállítva" : "⏳ függőben"),
          h("td", {}, h("div", { class: "row" }, h("button", { class: "btn btn-line btn-sm", onclick: async () => { if (confirm("Biztosan visszaállítod a TOTP-t? A felhasználónak újra be kell állítania.")) { await A.updateUser(u.id, { resetTotp: true }); adminUsers(); } } }, "TOTP reset"),
            h("button", { class: "btn btn-line btn-sm", onclick: async () => { const pw = prompt("Új ideiglenes jelszó (min. 12 karakter). A felhasználónak belépéskor cserélnie kell:"); if (pw) { try { await A.updateUser(u.id, { password: pw }); alert("Jelszó beállítva."); } catch (x) { alert(x.message); } } } }, "Jelszó reset"),
            h("button", { class: "btn btn-red btn-sm", onclick: async () => { if (confirm(u.username + " törlése?")) { try { await A.delUser(u.id); adminUsers(); } catch (x) { alert(x.message); } } } }, "Törlés")))); })))));
  }
  async function adminEvents() {
    const list = await A.events(), body = $("#adminBody"), fe = h("div", { class: "err" });
    const f = h("form", { class: "f", style: "margin-bottom:1.5rem", onsubmit: async ev => { ev.preventDefault(); const g = k => f.elements[k].value;
        try { await A.addEvent({ title: g("t").trim(), date: new Date(g("d")).toISOString(), place: g("p").trim(), desc: g("x").trim() }); await adminEvents(); await loadEvents(); } catch (x) { fe.textContent = x.message; } } },
      h("h3", {}, "Új esemény"), h("div", { class: "grid2" },
        h("label", { class: "l" }, "Cím", h("input", { class: "in", name: "t", required: true, maxlength: 150 })),
        h("label", { class: "l" }, "Időpont", h("input", { class: "in", name: "d", type: "datetime-local", required: true })),
        h("label", { class: "l" }, "Helyszín", h("input", { class: "in", name: "p", maxlength: 150 })),
        h("label", { class: "l" }, "Leírás", h("input", { class: "in", name: "x", maxlength: 500 }))), fe, h("button", { class: "btn btn-blue", style: "justify-self:start" }, "Hozzáadás"));
    body.replaceChildren(f, ...list.map(e => h("div", { class: "row", style: "justify-content:space-between;align-items:center;padding:.5rem 0;border-top:1px solid #e8edf3" },
      h("span", {}, h("b", {}, e.title), " – ", fmtDate(e.date)), h("button", { class: "btn btn-red btn-sm", onclick: async () => { await A.delEvent(e.id); await adminEvents(); await loadEvents(); } }, "Törlés"))));
  }

  // ---------- Navigáció (aktív menü) ----------
  const links = [...document.querySelectorAll(".menu a,.tabbar a[data-t]")];
  new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#" + en.target.id)); }), { rootMargin: "-40% 0px -55% 0px" })
    .observe && ["hirek", "esemenyek", "bejelentes", "terkep", "kezelo"].forEach(id => { const el = document.getElementById(id); el && new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#" + id)); }), { rootMargin: "-40% 0px -55% 0px" }).observe(el); });

  // ---------- Indítás ----------
  (async () => {
    if (A.demo) { const b = $("#demoBanner"); b.hidden = false; b.firstChild.textContent = "Demó mód: nincs szerver megadva (js/config.js → API_BASE), ezért az adatok csak ebben a böngészőben tárolódnak. A belépés itt nem biztonságos, csak kipróbálásra való."; b.style.marginTop = "1rem"; }
    await A.init(); drawChips();
    await Promise.all([loadEvents(), loadNews(), refreshUser()]);
    setTimeout(invalidate, 300); addEventListener("resize", invalidate);
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  })();
})();
