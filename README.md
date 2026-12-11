# Mezőberényből – frontend

Statikus PWA (vanilla JS, Leaflet/OSM, a város címerének színei), GitHub Pages-en (`docs/`).
Hírek, események, problémabejelentő térképpel, szerepkörös kezelőfelület, TOTP-s belépés.

A kiszolgáló oldal (API + adatbázis) **külön, privát repóban** van; ez a repó csak a publikus frontendet tartalmazza.
**Ebbe a repóba soha ne kerüljön titok** (jelszó, token, kulcs) – a repó publikus.

## Üzembe helyezés

1. **GitHub Pages:** Settings → Pages → *Deploy from a branch* → `main` / `/docs`.
   Az oldal címe: `https://galandras12.github.io/mezoberenybol/` (a Worker `ALLOWED_ORIGINS` értéke ennek az **origin**-je: `https://galandras12.github.io`, útvonal nélkül).
2. **Backend összekötése:** `docs/js/config.js` → `API_BASE` = a Worker URL-je (pl. `https://<név>.<fiók>.workers.dev`, záró `/` nélkül).
   Üresen hagyva az oldal **demó módban** fut (az adatok csak a böngésző `localStorage`-ában vannak).
   Opcionálisan `FB_PAGE_URL` = a város Facebook-oldala a beágyazott hírfolyamhoz.
3. **CSP szigorítása:** a `docs/index.html` Content-Security-Policy `connect-src` direktívájában a
   `https://*.workers.dev` helyére a konkrét Worker-host kerüljön (pl. `connect-src 'self' https://<név>.<fiók>.workers.dev`).
   A `sw.js` gyorsítótár-verzióját érdemes növelni, ha a frontend fájljai változtak.

## Megjegyzések
- A munkamenet-token a böngésző `sessionStorage`-ában él; a CSP és a `textContent`-alapú megjelenítés védi az XSS ellen.
- A térképcsempék az OpenStreetMap-től jönnek (`img-src https:`); a Leaflet helyben, a `docs/vendor/` alatt van.
