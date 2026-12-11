# mezoberenybol

GitHub Pages (`docs/`) + Cloudflare Worker API (`worker/`) + Cloudflare D1 (SQLite).

## Első üzembe helyezés (egyszeri)
1. `cd worker && npm i -g wrangler && wrangler login`
2. `wrangler d1 create mezoberenybol` → a kiírt `database_id`-t másold a `wrangler.toml`-ba.
3. `wrangler d1 execute mezoberenybol --remote --file=schema.sql`
4. `wrangler secret put ADMIN_TOKEN` (hosszú véletlen string; szerkesztéshez/törléshez)
5. `wrangler deploy` → kapott URL-t írd be a `docs/index.html` `API` konstansába.
6. GitHub → Settings → Pages → Source: branch `main`, mappa `/docs`.
7. GitHub repo secrets: `CLOUDFLARE_API_TOKEN` (D1:Edit + Workers Scripts:Edit jogosultsággal), `CLOUDFLARE_ACCOUNT_ID`.
8. `wrangler.toml`-ban az `ALLOWED_ORIGIN` legyen a Pages origin (`https://<user>.github.io`).

## API
- `GET /api/entries?limit=&offset=` – nyilvános
- `POST /api/entries` `{title, body}` – nyilvános, validált
- `PUT|DELETE /api/entries/:id` – `Authorization: Bearer <ADMIN_TOKEN>`

Az Android kliens ugyanezt az API-t hívja (Origin fejléc nélkül, a CORS-ellenőrzés nem érinti).
