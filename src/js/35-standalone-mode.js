  // ---- standalone mode (outside claude.ai, e.g. GitHub Pages): browser storage + own API key ----
  const STANDALONE = !(window.claude && typeof window.claude.use === "function");
  $("autoSyncWrap").hidden = STANDALONE; // the real app syncs with GitHub itself every 5 minutes
  const LS = "kurs:";
  // append-only local journal of every entry (last 200) and backups of days the sync is about to replace
  function journal(kind, o) {
    try { let j = []; try { j = JSON.parse(localStorage.getItem("kurs:journal") || "[]"); } catch (e) {} j.push({ t: new Date().toISOString(), kind, ...o }); localStorage.setItem("kurs:journal", JSON.stringify(j.slice(-200))); } catch (e) {}
  }
  function backupDoc(k, v) {
    try { let b = []; try { b = JSON.parse(localStorage.getItem("kurs:backups") || "[]"); } catch (e) {} b.push({ t: new Date().toISOString(), k, v }); b = b.slice(-30); while (JSON.stringify(b).length > 400000 && b.length > 1) b.shift(); localStorage.setItem("kurs:backups", JSON.stringify(b)); } catch (e) {}
  }
  // ---- two ways to run the app on a phone: "Admin" (own GitHub sync and/or own API key, nothing changes there) and
  // "normal": an invitation "<server address>/<code>" lets the person use Claude through the server of whoever invited them (server/worker.js) ----
  function parseInvite(s) {
    const m = String(s || "").trim().match(/^(?:https:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})\/([A-Za-z0-9_-]{12,64})\/?$/i);
    return m ? { url: "https://" + m[1].toLowerCase(), code: m[2] } : null;
  }
  const srvCfg = () => STANDALONE ? parseInvite(lsGet(LS + "invite")) : null;
  const adminMode = () => STANDALONE && !!(syncCfg() || lsGet(LS + "apiKey"));
  const normalMode = () => STANDALONE && !PEEK && !adminMode() && !!srvCfg();
  const askServer = (srv, content, max, auto) => fetch(srv.url + "/v1/ask", { method: "POST", headers: { "content-type": "application/json", "x-invite": srv.code, "x-kind": auto ? "auto" : "user", "x-max-tokens": String(max) }, body: JSON.stringify(content) });
  async function srvError(r) {
    let e = {}; try { e = (await r.json()).error || {}; } catch (x) {}
    return ["bad_code", "day_limit", "rate_limited"].includes(e.type) ? { code: e.type } : { code: "server", status: r.status, detail: String(e.message || "").slice(0, 200) };
  }
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
