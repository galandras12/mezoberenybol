// Cloudflare Worker: REST API a D1 adatbázis előtt.
// GET /api/entries         – nyilvános lista (?limit=, ?offset=)
// POST /api/entries        – nyilvános beküldés (validálva)
// PUT/DELETE /api/entries/:id – csak Bearer ADMIN_TOKEN-nel

const json = (data, status, cors) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
  });

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    // Böngészőből csak a saját Pages oldal; Android/szerver kérésnél nincs Origin.
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (origin && origin !== env.ALLOWED_ORIGIN) return json({ error: "origin not allowed" }, 403, cors);

    const url = new URL(req.url);
    const m = url.pathname.match(/^\/api\/entries(?:\/(\d+))?$/);
    if (!m) return json({ error: "not found" }, 404, cors);
    const id = m[1] ? Number(m[1]) : null;

    try {
      if (req.method === "GET" && !id) {
        const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 100);
        const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);
        const { results } = await env.DB
          .prepare("SELECT id,title,body,created_at FROM entries ORDER BY id DESC LIMIT ? OFFSET ?")
          .bind(limit, offset).all();
        return json(results, 200, cors);
      }

      if (req.method === "POST" && !id) {
        const d = await readBody(req);
        if (!d) return json({ error: "invalid input" }, 400, cors);
        const r = await env.DB.prepare("INSERT INTO entries (title,body) VALUES (?,?)")
          .bind(d.title, d.body).run();
        return json({ id: r.meta.last_row_id }, 201, cors);
      }

      // Innen csak admin
      if (!isAdmin(req, env)) return json({ error: "unauthorized" }, 401, cors);

      if (req.method === "PUT" && id) {
        const d = await readBody(req);
        if (!d) return json({ error: "invalid input" }, 400, cors);
        await env.DB.prepare("UPDATE entries SET title=?, body=? WHERE id=?").bind(d.title, d.body, id).run();
        return json({ ok: true }, 200, cors);
      }
      if (req.method === "DELETE" && id) {
        await env.DB.prepare("DELETE FROM entries WHERE id=?").bind(id).run();
        return json({ ok: true }, 200, cors);
      }
      return json({ error: "method not allowed" }, 405, cors);
    } catch (e) {
      return json({ error: "server error" }, 500, cors);
    }
  },
};

function isAdmin(req, env) {
  const h = req.headers.get("Authorization") || "";
  return !!env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

async function readBody(req) {
  let d;
  try { d = await req.json(); } catch { return null; }
  const title = typeof d.title === "string" ? d.title.trim() : "";
  const body = typeof d.body === "string" ? d.body : "";
  if (title.length < 1 || title.length > 200 || body.length > 5000) return null;
  return { title, body };
}
