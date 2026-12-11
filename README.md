# Mezőberényből

GitHub Pages frontend (`docs/`) + Cloudflare Worker API (`worker/`) + Cloudflare D1 (SQLite).
Hírek (Facebook), események, problémabejelentő OSM-térképpel, szerepkörös kezelőfelület, **kötelező TOTP** kétlépcsős belépés.

## Üzembe helyezés (egyszeri)

```bash
cd worker && npm install
npx wrangler login
npx wrangler d1 create mezoberenybol            # a kapott database_id → worker/wrangler.toml
npx wrangler d1 migrations apply mezoberenybol --remote

# Titkok (soha ne kerüljenek a repóba):
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put PEPPER
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put TOTP_KEY
# ⚠ A PEPPER és TOTP_KEY elvesztése/cseréje = mindenki jelszava/TOTP-ja érvénytelen. Tárold jelszókezelőben!

npx wrangler deploy                              # kiírja a Worker URL-jét
```

**Első adminisztrátor** (a jelszó nem kerül parancssori argumentumba; ugyanazt a `PEPPER`-t kell megadni):
```bash
PEPPER='<a Worker PEPPER titka>' ADMIN_PASSWORD='<min. 12 karakteres jelszó>' \
  node scripts/create-admin.mjs <felhasznalonev> "Teljes Név"      # SQL-t ír ki
npx wrangler d1 execute mezoberenybol --remote --command "<a kiírt SQL>"
```
Az első belépéskor a rendszer QR-kóddal végigvezet a TOTP-beállításon (Google/Microsoft Authenticator, Aegis…).

**Frontend összekötése:** `docs/js/config.js` → `API_BASE` = a Worker URL-je (+ `FB_PAGE_URL` a beágyazott hírfolyamhoz).
Szigorításhoz a `docs/index.html` CSP-jében a `connect-src https://*.workers.dev` helyére a konkrét Worker-host kerüljön.
A `worker/wrangler.toml` `ALLOWED_ORIGINS` értéke a Pages origin legyen (`https://<user>.github.io`, útvonal nélkül).

**GitHub:** Settings → Pages → `main` / `/docs`. Repo secrets: `CLOUDFLARE_API_TOKEN` (D1 Edit + Workers Scripts Edit), `CLOUDFLARE_ACCOUNT_ID`.
A `worker/` változásakor a workflow lefuttatja a migrációkat és telepít; hetente D1-mentés készül (`d1-backup.yml`).

**Facebook-hírek (opcionális):** `wrangler secret put FB_PAGE_ID` és `FB_ACCESS_TOKEN`. A Graph API-hoz a *saját* oldal hosszú lejáratú oldal-tokenje kell;
idegen oldal olvasásához Meta-jóváhagyás (Page Public Content Access) szükséges. Token nélkül a beágyazott Page Plugin használható.

## Helyi fejlesztés és teszt
```bash
cd worker
printf 'PEPPER=%s\nTOTP_KEY=%s\n' "$(openssl rand -base64 32|tr '+/' '-_'|tr -d =)" "$(openssl rand -base64 32|tr '+/' '-_'|tr -d =)" > .dev.vars
npm run migrate:local && npm run dev          # majd admin létrehozása (lásd fent, --local)
npm test                                      # 54 végponttól végpontig ellenőrzés (jogosultság, TOTP, rate limit…)
```

## Biztonsági megoldások
| Terület | Megoldás |
|---|---|
| Jelszavak | PBKDF2-SHA256 (100 000 iter.), egyedi só, **pepper** (HMAC, Worker-titok); min. 12 karakter; kötelező csere első belépéskor és admin-reset után |
| Kétlépcsős belépés | Kötelező TOTP (RFC 6238); a kulcs **AES-256-GCM-mel titkosítva** tárolódik (AAD = user-id); visszajátszás elleni védelem (időlépés csak növekedhet) |
| Munkamenet | Véletlen 256 bites token, csak SHA-256 lenyomata van az adatbázisban; jelszó-fázisú token csak a TOTP-lépésre jó (5 perc, 5 próba); sikeres TOTP után **új** token; 8 óra abszolút / 2 óra tétlenségi lejárat; szerepkör/jelszó/TOTP-változáskor visszavonás |
| Brute force | Kizárás felhasználó+IP, felhasználó és IP szerint (15 perc); ismeretlen felhasználónál is ugyanaz a válasz és időzítés (dummy hash) |
| Jogosultság | Minden végponton szerveroldali ellenőrzés; kezelő csak a hozzárendelt körök bejelentéseit látja/módosítja; az admin nem törölheti magát/az utolsó admint |
| Adatvédelem | Az elérhetőség sosem kerül a nyilvános API-ba; IP-címek csak sózott lenyomatként tárolódnak; audit napló (180 nap) |
| Bemenet | Szigorú validáció (típus, hossz, kategória-lista, Mezőberény-határolókeret), vezérlő/bidi karakterek szűrése, paraméterezett SQL, JSON-only + méretkorlát, `textContent`-alapú megjelenítés (XSS), CSP |
| Hálózat | Szigorú CORS (csak a Pages origin), HSTS, `nosniff`, `no-store`; bejelentés-rate limit IP-nként (5/óra, 20/nap) |

### Ismert korlátok / tervezett bővítés
- **Cloudflare ingyenes csomag CPU-limitje (10 ms):** a PBKDF2 100k iteráció ezt meghaladhatja (1102-es hiba). Ilyenkor vagy *Workers Paid* (5 USD/hó), vagy `PBKDF2_ITERATIONS` csökkentése (a már mentett hash-ek a saját iterációszámukkal ellenőrződnek). Élesítés előtt próbáld ki.
- A nyilvános bejelentő spamelhető, ha az IP-t váltogatják: ajánlott Cloudflare Turnstile és/vagy WAF rate-limit szabály.
- Bejelentés-leírások moderálása és adatmegőrzési idő (GDPR) még nincs; a bejelentők elérhetősége az adatbázisban van.
- Az API token a böngésző `sessionStorage`-ában él (a GitHub Pages nem tud HttpOnly sütit adni másik domainre). Ezt a CSP és az XSS-mentes renderelés védi; saját domain (pl. `api.<domain>`) esetén áttérhető HttpOnly sütire.
- Passkey/WebAuthn mint további hitelesítő a szerepkör-modellbe később illeszthető.
