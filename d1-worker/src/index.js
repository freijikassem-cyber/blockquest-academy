// BlockQuest database gateway: lets the BlockQuest server (on Render) run SQL on the D1 database.
// POST /query  { sql, params }        -> { rows }
// POST /exec   { sql }                -> { ok }   (several statements, used for the schema)
// Every request needs the header  Authorization: Bearer <API_KEY>  (a Worker secret).
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ ok: true });
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    const auth = request.headers.get("authorization") || "";
    if (!env.API_KEY || !safeEqual(auth, `Bearer ${env.API_KEY}`)) return json({ error: "Unauthorized" }, 401);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Bad JSON" }, 400); }
    try {
      if (url.pathname === "/query") {
        const r = await env.DB.prepare(String(body.sql)).bind(...(Array.isArray(body.params) ? body.params : [])).all();
        return json({ rows: r.results || [] });
      }
      if (url.pathname === "/exec") {
        await env.DB.exec(String(body.sql));
        return json({ ok: true });
      }
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 400);
    }
    return json({ error: "Not found" }, 404);
  },
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

// constant-time comparison so the key can't be guessed from response timing
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
