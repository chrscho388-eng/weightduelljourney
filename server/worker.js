// Weightplan-Server (Cloudflare Worker): lets invited people use Claude in the app without their own API key.
// The app sends an invite code, this server adds the Anthropic key and counts requests per person and day.
// It stores only these counters: no texts, no photos, no answers.
//
// Settings in Cloudflare (see ANLEITUNG.md):
//   ANTHROPIC_API_KEY  secret  key of a Console workspace with its own monthly limit
//   INVITES            secret  "Anna=code1, Ben=code2" (each code 12 to 64 letters, digits, - or _)
//   DB                 D1 database binding (the table is created on first use)
//   LIMIT_USER / LIMIT_AUTO  optional: requests per person and day, by hand (10) and by the app itself (12)
const MODEL = "claude-sonnet-5-5"; // same model as in the app (src/js/36-photos.js)
const MAX_BODY = 9e6, MAX_IMAGES = 8, MAX_TEXT = 120000, MAX_TOKENS = 16000;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-invite, x-kind, x-max-tokens", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-max-age": "86400" };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });
const fail = (status, type, message) => json(status, { error: { type, message } });
const limitOf = (v, std) => { const n = Math.floor(Number(v)); return v != null && v !== "" && n >= 0 ? n : std; };
const dayOf = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Vienna" }).format(d); // JJJJ-MM-TT

export function parseInvites(text) {
  const out = [];
  String(text || "").split(/[,;\n]/).forEach((part) => {
    const i = part.indexOf("="); if (i < 1) return;
    const name = part.slice(0, i).trim().slice(0, 40), code = part.slice(i + 1).trim();
    if (name && /^[A-Za-z0-9_-]{12,64}$/.test(code)) out.push({ name, code });
  });
  return out;
}
const digest = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
// compares hashes over their full length, so the time taken says nothing about the code
async function whoIs(code, env) {
  if (!code || code.length > 64) return null;
  const want = await digest(code); let hit = null;
  for (const inv of parseInvites(env.INVITES)) {
    const h = await digest(inv.code); let diff = 0;
    for (let i = 0; i < h.length; i++) diff |= h[i] ^ want[i];
    if (!diff) hit = inv.name;
  }
  return hit;
}

let tableReady = false;
async function table(env) {
  if (tableReady) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS usage (day TEXT NOT NULL, who TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who, kind))").run();
  tableReady = true;
}
// takes one request from the day's allowance in a single statement (two at once cannot both get the last one)
async function take(env, day, who, kind, limit) {
  if (limit < 1) return false;
  const r = await env.DB.prepare("INSERT INTO usage (day, who, kind, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, who, kind) DO UPDATE SET n = n + 1 WHERE n < ?4 RETURNING n").bind(day, who, kind, limit).first();
  return !!r;
}
const giveBack = (env, day, who, kind) => env.DB.prepare("UPDATE usage SET n = n - 1 WHERE day = ?1 AND who = ?2 AND kind = ?3 AND n > 0").bind(day, who, kind).run();

// only text and JPEG images in one user message; model and token limit are set here, never by the caller
export function badContent(content) {
  if (!Array.isArray(content) || !content.length || content.length > MAX_IMAGES + 1) return "Inhalt fehlt oder ist zu lang.";
  let images = 0, text = 0;
  for (const c of content) {
    if (c && c.type === "text" && typeof c.text === "string" && Object.keys(c).length === 2) text += c.text.length;
    else if (c && c.type === "image" && Object.keys(c).length === 2 && c.source && c.source.type === "base64" && c.source.media_type === "image/jpeg" && typeof c.source.data === "string" && Object.keys(c.source).length === 3) images++;
    else return "Nur Text und JPEG-Bilder sind erlaubt.";
  }
  return !text ? "Text fehlt." : text > MAX_TEXT ? "Text ist zu lang." : images > MAX_IMAGES ? "Zu viele Bilder." : "";
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const path = new URL(req.url).pathname;
    if (path === "/") return json(200, { app: "weightplan-server" });
    if (!(path === "/v1/status" && req.method === "GET") && !(path === "/v1/ask" && req.method === "POST")) return fail(404, "not_found", "Unbekannte Adresse.");
    if (!env.DB || !env.ANTHROPIC_API_KEY || !env.INVITES) return fail(503, "setup", "Der Server ist noch nicht fertig eingerichtet.");
    const who = await whoIs(req.headers.get("x-invite"), env);
    if (!who) return fail(401, "bad_code", "Einladungscode unbekannt.");
    const day = dayOf(new Date()), limits = { user: limitOf(env.LIMIT_USER, 10), auto: limitOf(env.LIMIT_AUTO, 12) };
    try { await table(env); } catch (e) { return fail(503, "setup", "Die Datenbank ist nicht erreichbar."); }

    if (path === "/v1/status") {
      const rows = (await env.DB.prepare("SELECT kind, n FROM usage WHERE day = ?1 AND who = ?2").bind(day, who).all()).results || [];
      await env.DB.prepare("DELETE FROM usage WHERE day < ?1").bind(dayOf(new Date(Date.now() - 60 * 864e5))).run();
      return json(200, { name: who, used: (rows.find((r) => r.kind === "user") || {}).n || 0, limit: limits.user });
    }

    if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return fail(413, "too_big", "Die Fotos sind zu groß.");
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, "too_big", "Die Fotos sind zu groß.");
    let content; try { content = JSON.parse(raw); } catch (e) { return fail(400, "bad_request", "Kein gültiges JSON."); }
    const bad = badContent(content); if (bad) return fail(400, "bad_request", bad);
    const kind = req.headers.get("x-kind") === "auto" ? "auto" : "user";
    const maxTokens = Math.min(MAX_TOKENS, Math.max(1000, Math.floor(Number(req.headers.get("x-max-tokens"))) || 4000));
    if (!(await take(env, day, who, kind, limits[kind]))) return fail(429, "day_limit", "Das Tageslimit ist erreicht.");

    let up;
    try {
      up = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        body: `{"model":${JSON.stringify(MODEL)},"max_tokens":${maxTokens},"messages":[{"role":"user","content":${raw}}]}` // the checked text itself, no second conversion of the photos
      });
    } catch (e) { await giveBack(env, day, who, kind); return fail(502, "upstream", "Claude ist nicht erreichbar."); }
    if (up.ok) return new Response(up.body, { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });
    await giveBack(env, day, who, kind); // an unanswered request does not count
    let detail = ""; try { detail = String((await up.json()).error.message || "").slice(0, 200); } catch (e) {}
    if (up.status === 429 || up.status === 529) return fail(429, "rate_limited", "Gerade zu viele Anfragen.");
    // key, credit or monthly limit: only the person running the server can fix that
    if (up.status === 401 || up.status === 402 || up.status === 403 || /credit|billing|usage limit|spend/i.test(detail)) return fail(503, "server_key", "Der Zugang des Servers zu Claude ist gesperrt oder das Monatslimit ist erreicht.");
    return fail(502, "upstream", detail || "Fehler von Claude (" + up.status + ").");
  }
};
