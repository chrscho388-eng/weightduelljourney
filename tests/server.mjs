// Test of server/worker.js with an in-memory SQLite in place of D1 and a fake Anthropic API: node tests/server.mjs
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { DatabaseSync } from "node:sqlite";
const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, "../server/worker.js"), "utf8");
const { default: worker, parseInvites, badContent } = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
let fails = 0; const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) fails++; };
const d1 = () => { const db = new DatabaseSync(":memory:"); return { _db: db, prepare: (sql) => { const mk = (a) => ({ bind: (...b) => mk(b), run: async () => db.prepare(sql).run(...a), first: async () => db.prepare(sql).get(...a) ?? null, all: async () => ({ results: db.prepare(sql).all(...a) }) }); return mk([]); } }; };
const DB = d1(), env = { DB, ANTHROPIC_API_KEY: "sk-geheim", INVITES: "Anna=annas-code-123456, Ben = bens_code_987654\nKurz=abc", LIMIT_USER: "3", LIMIT_AUTO: "2" };
let sent = [], answer = () => new Response(JSON.stringify({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" }), { status: 200 });
globalThis.fetch = async (url, o) => { sent.push({ url, o }); return answer(); };
const call = (p, o = {}) => worker.fetch(new Request("https://s.example" + p, o), env);
const ask = (code, body, h = {}) => call("/v1/ask", { method: "POST", headers: { "x-invite": code, ...h }, body: typeof body === "string" ? body : JSON.stringify(body) });
const T = [{ type: "text", text: "Hallo" }], A = "annas-code-123456", B = "bens_code_987654";

check(parseInvites(env.INVITES).map((x) => x.name).join() === "Anna,Ben", "invites are read, a code that is too short is ignored");
for (const c of ["", "falsch-falsch-falsch", "abc", "x".repeat(500)]) check((await ask(c, T)).status === 401, "unknown code is refused (" + c.slice(0, 20) + ")");
check(sent.length === 0, "no request to Claude without a valid code");
let r = await ask(A, T, { "x-max-tokens": "99999" }), b = JSON.parse(sent[0].o.body);
check(r.status === 200 && b.model === "claude-sonnet-5-5" && b.max_tokens === 16000 && b.messages.length === 1 && b.messages[0].content[0].text === "Hallo" && sent[0].o.headers["x-api-key"] === "sk-geheim", "request goes out with the server's key, model and capped tokens");
check(!(await r.text()).includes("sk-geheim") && r.headers.get("access-control-allow-origin") === "*", "answer carries CORS and never the key");
// nothing but text and jpeg, no way to set model or tools
const evil = ['[{"type":"text","text":"x"}]}],"model":"claude-opus-5-6","x":[{"a":[1]', { model: "x" }, [], [{ type: "tool_result", content: "x" }], [{ type: "text", text: "x", cache_control: {} }], [{ type: "image", source: { type: "url", url: "https://x" } }, ...T], [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "a" } }], Array(12).fill(T[0]), "kein json"];
const n0 = sent.length; let ok = true; for (const e of evil) if ((await ask(A, e)).status !== 400) ok = false;
check(ok && sent.length === n0, "manipulated content is refused before Claude is asked");
check(badContent([{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "a" } }, ...T]) === "", "photo with text is allowed");
check((await (await call("/v1/status", { headers: { "x-invite": A } })).json()).used === 1, "refused requests do not count");
await ask(A, T); await ask(A, T); r = await ask(A, T);
check(r.status === 429 && (await r.json()).error.type === "day_limit", "the day limit stops the 4th request");
check((await ask(B, T)).status === 200, "another person has an own allowance");
check((await ask(A, T, { "x-kind": "auto" })).status === 200 && (await ask(A, T, { "x-kind": "auto" })).status === 200 && (await ask(A, T, { "x-kind": "auto" })).status === 429, "automatic requests have their own limit");
// parallel requests cannot pass the limit
env.INVITES += "\nCarl=carls-code-55555"; const par = await Promise.all(Array(8).fill(0).map(() => ask("carls-code-55555", T)));
check(par.filter((x) => x.status === 200).length === 3, "8 requests at once: only 3 pass");
// failures upstream
const used = async () => (await (await call("/v1/status", { headers: { "x-invite": B } })).json()).used;
const u0 = await used();
for (const [st, msg, want] of [[529, "", "rate_limited"], [401, "invalid x-api-key", "server_key"], [400, "Your credit balance is too low", "server_key"], [500, "boom", "upstream"]]) {
  answer = () => new Response(JSON.stringify({ error: { message: msg } }), { status: st }); r = await ask(B, T);
  check((await r.json()).error.type === want && r.status !== 401, "Claude answers " + st + ": " + want);
}
answer = () => { throw new Error("net"); }; check((await (await ask(B, T)).json()).error.type === "upstream", "no connection to Claude is reported");
check(await used() === u0, "failed requests are given back");
check((await call("/v1/ask", { method: "OPTIONS" })).status === 204 && (await call("/admin")).status === 404, "preflight and unknown paths");
check((await worker.fetch(new Request("https://s.example/v1/status", { headers: { "x-invite": A } }), { ...env, DB: null })).status === 503, "missing setup is reported");
const cols = DB._db.prepare("SELECT * FROM usage").all(); check(cols.every((c) => Object.keys(c).join() === "day,who,kind,n"), "only counters are stored");
// time: 4 large photos must stay well below the 10 ms of the free plan
answer = () => new Response("{}", { status: 200 }); env.LIMIT_USER = "50";
const big = JSON.stringify([...Array(4).fill({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "A".repeat(600000) } }), ...T]); let best = 1e9;
for (let i = 0; i < 8; i++) { const c0 = process.cpuUsage(); await ask(B, big); const c = process.cpuUsage(c0); best = Math.min(best, (c.user + c.system) / 1000); }
console.log("     CPU for 4 photos (2.4 MB): " + best.toFixed(1) + " ms");
console.log(fails ? `\n${fails} check(s) failed` : "\nall checks passed"); process.exit(fails ? 1 : 0);
