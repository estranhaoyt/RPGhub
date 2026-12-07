// src/directory/handler.ts
var ROOM_TTL_SECONDS = 6 * 3600;
var MAX_LISTED = 100;
var ID = /^[a-z0-9][a-z0-9-]{2,31}$/;
var json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "no-store" } });
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function cleanTunnelUrl(input) {
  if (typeof input !== "string" || input.length > 200) return null;
  let u;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) || /^\d+(\.\d+){3}$/.test(host) || host === "localhost" || host.endsWith(".local")) return null;
  return `https://${host}`;
}
var cleanName = (v) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 40) : "";
async function readBody(request) {
  const text = await request.text();
  if (text.length > 2e3) return null;
  try {
    const v = JSON.parse(text);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
async function handle(request, env) {
  const url = new URL(request.url);
  const method = request.method;
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,DELETE,OPTIONS", "access-control-allow-headers": "content-type" } });
  if (url.pathname === "/" || url.pathname === "/health") return json(200, { app: "rpg-gestor-directory", ok: true });
  if (url.pathname === "/rooms" && method === "GET") {
    const { keys } = await env.ROOMS.list({ prefix: "live:", limit: MAX_LISTED * 3 });
    const rooms = keys.map((k) => ({ id: k.name.slice(5), meta: k.metadata })).filter((r) => r.meta?.visible === true).slice(0, MAX_LISTED).map((r) => ({ id: r.id, name: r.meta?.name ?? r.id }));
    return json(200, { rooms });
  }
  const id = /^\/rooms\/([^/]+)$/.exec(url.pathname)?.[1];
  if (!id || !ID.test(id)) return json(404, { error: "not-found" });
  if (method === "GET") {
    const raw = await env.ROOMS.get(`live:${id}`);
    if (!raw) return json(404, { error: "offline" });
    const room = JSON.parse(raw);
    return json(200, { id, name: room.name, url: room.url });
  }
  if (method === "PUT" || method === "DELETE") {
    const body = await readBody(request);
    const secret = body && typeof body.secret === "string" ? body.secret : "";
    if (secret.length < 16 || secret.length > 128) return json(400, { error: "bad-secret" });
    const hash = await sha256(secret);
    const owner = await env.ROOMS.get(`own:${id}`);
    if (owner && owner !== hash) return json(403, { error: "taken" });
    if (method === "DELETE") {
      if (owner) await env.ROOMS.delete(`live:${id}`);
      return json(200, { ok: true });
    }
    const tunnel = cleanTunnelUrl(body?.url);
    if (!tunnel) return json(400, { error: "bad-url" });
    const name = cleanName(body?.name) || id;
    const visible = body?.visible === true;
    if (!owner) await env.ROOMS.put(`own:${id}`, hash, { expirationTtl: 90 * 86400 });
    await env.ROOMS.put(`live:${id}`, JSON.stringify({ url: tunnel, name }), { expirationTtl: ROOM_TTL_SECONDS, metadata: { name, visible } });
    return json(200, { ok: true, id, ttl: ROOM_TTL_SECONDS });
  }
  return json(405, { error: "method" });
}

// src/directory/worker.ts
var worker_default = { fetch: (request, env) => handle(request, env) };
export {
  worker_default as default
};
