  // ---- photos live outside the documents (real app): IndexedDB on the device, photos/<id>.jpg in the data repo ----
  // A document only keeps "photo:<id>"; id = FNV-1a 64 of the data URL, so every side derives the same id.
  const PHOTO_REF = "photo:";
  const photoMem = new Map(); let photoIdb = null;
  function photoId(s) { let h = 0xcbf29ce484222325n; for (let i = 0; i < s.length; i++) { h ^= BigInt(s.charCodeAt(i) & 0xff); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; } return h.toString(16).padStart(16, "0"); }
  function photoInit() {
    return new Promise((res) => {
      let req; try { req = indexedDB.open("weightplan", 1); } catch (e) { res(false); return; }
      req.onupgradeneeded = () => req.result.createObjectStore("photos");
      req.onerror = () => res(false);
      req.onsuccess = () => {
        const idb = req.result;
        try {
          const all = idb.transaction("photos").objectStore("photos").openCursor();
          all.onsuccess = () => { const c = all.result; if (c) { photoMem.set(c.key, c.value); c.continue(); } else { photoIdb = idb; res(true); } };
          all.onerror = () => res(false);
        } catch (e) { res(false); }
      };
    });
  }
  function photoPut(id, data) { photoMem.set(id, data); try { photoIdb.transaction("photos", "readwrite").objectStore("photos").put(data, id); } catch (e) {} }
  // walk a document and swap inline images for references (or back)
  const walkStrings = (v, f) => Array.isArray(v) ? v.map((x) => walkStrings(x, f)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walkStrings(x, f)])) : typeof v === "string" ? f(v) : v;
  function photosOut(doc) {
    if (!photoIdb || !doc) return doc;
    return walkStrings(doc, (x) => { if (!x.startsWith("data:image/")) return x; const id = photoId(x); if (!photoMem.has(id)) photoPut(id, x); return PHOTO_REF + id; });
  }
  const photosIn = (doc) => !doc || !photoMem.size ? doc : walkStrings(doc, (x) => x.startsWith(PHOTO_REF) && photoMem.has(x.slice(PHOTO_REF.length)) ? photoMem.get(x.slice(PHOTO_REF.length)) : x);
  const photoRefs = (doc, out) => { walkStrings(doc, (x) => { if (x.startsWith(PHOTO_REF)) out.add(x.slice(PHOTO_REF.length)); return x; }); return out; };
  // move inline photos of old documents into the photo store (keeps updatedAt: the content stays the same)
  function photoMigrate() {
    if (!photoIdb) return;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i); if (!k.startsWith(LS + "data/")) continue;
        const raw = localStorage.getItem(k); if (!raw || !raw.includes("data:image/")) continue;
        localStorage.setItem(k, JSON.stringify(photosOut(JSON.parse(raw))));
      }
    } catch (e) {}
  }
  // two versions of one day: meals are merged one by one, deletions travel along in "removed"
  // ---- change stamps: every meal carries "at", every other field of a day its own time in "fAt" ----
  // Whoever changes a value (app, Claude's answers, the review thread) gives it a new stamp; the merge then decides per meal and per
  // field. Before, the whole day decided, and the app saves its day all the time (phone steps), so its old values kept winning.
  const DAY_META = new Set(["meals", "removed", "fAt", "updatedAt", "date"]);
  // JSON text with sorted keys: the same content in another key order counts as equal (mergeDay reorders keys; that used to cause one extra upload)
  const sj = (v) => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((q) => [q, x[q]])) : x);
  const sameJ = (x, y) => sj(x) === sj(y);
  // stamps what changed from prev to doc unless it already carries a newer stamp (a value taken over from the other side keeps its own);
  // a changed meal that lost its stamp (e.g. a fixed entry built anew) is stamped too, else the old version comes back with every sync
  function stampDay(prev, doc, t) {
    prev = prev || {};
    const pm = new Map((prev.meals || []).map((m) => [m.id, m]));
    (doc.meals || []).forEach((m) => {
      const o = pm.get(m.id);
      if (!o || ((m.at || "") <= (o.at || "") && !sameJ({ ...m, at: 0 }, { ...o, at: 0 }))) m.at = t;
    });
    const fAt = { ...(prev.fAt || {}), ...(doc.fAt || {}) };
    let ch = false;
    new Set([...Object.keys(prev), ...Object.keys(doc)]).forEach((k) => {
      if (DAY_META.has(k) || sameJ(prev[k], doc[k])) return;
      if (((doc.fAt || {})[k] || "") > ((prev.fAt || {})[k] || "")) return;
      fAt[k] = t; ch = true;
    });
    if (ch || Object.keys(fAt).length) doc.fAt = fAt;
    return doc;
  }
  function mergeDay(a, b) {
    if (!a || !b) return a || b;
    const [nw, old] = (b.updatedAt || "") > (a.updatedAt || "") ? [b, a] : [a, b];
    // fields: the side with the newer stamp wins (also when it deleted the field); without stamps the newer day as before
    const fn = nw.fAt || {}, fo = old.fAt || {}, fields = {}, fAt = {};
    new Set([...Object.keys(nw), ...Object.keys(old)]).forEach((k) => {
      if (DAY_META.has(k)) return;
      const src = (fo[k] || "") > (fn[k] || "") ? old : nw;
      if (k in src) fields[k] = src[k];
      const s = (fo[k] || "") > (fn[k] || "") ? fo[k] : fn[k]; if (s) fAt[k] = s;
    });
    Object.keys(fo).forEach((k) => { if (!fAt[k] && fo[k]) fAt[k] = fo[k]; });
    const removed = [...new Set([...(old.removed || []), ...(nw.removed || [])])].slice(-100);
    const gone = new Set(removed), have = new Set((nw.meals || []).map((m) => m.id));
    const olds = new Map((old.meals || []).map((m) => [m.id, m]));
    // a side without the photo (e.g. shortened) never deletes the other side's photo
    const keepPhoto = (m) => { const o = olds.get(m.id); return o && !m.photo && !m.photos && (o.photo || o.photos) ? { ...m, ...(o.photo ? { photo: o.photo } : {}), ...(o.photos ? { photos: o.photos } : {}) } : m; };
    // fixed entries switched off on the newer side stay off (else the other side brings them back and the two sync forever)
    const off = new Set([...(fields.fixedOff || []), ...(fields.coffeeOff ? ["coffee"] : [])]);
    // a request and its answer: per meal, not per day. The answer to the same request (same reqAt, or both without one) wins over the
    // still pending copy, even when that copy's day is newer (e.g. phone steps saved before the answer arrived); a newer request wins over an older answer
    const pick = (m) => {
      const o = olds.get(m.id);
      if (o && (o.at || "") !== (m.at || "")) return (o.at || "") > (m.at || "") ? o : m; // the later change of this meal
      if (!o || !!o.pending === !!m.pending) return m;
      const p = m.pending ? m : o, a = m.pending ? o : m, same = (p.reqAt || "") === (a.reqAt || ""), newer = (p.reqAt || "") > (a.reqAt || "");
      return same ? a : newer ? p : a;
    };
    const meals = [...(nw.meals || []).map(pick).map(keepPhoto), ...(old.meals || []).filter((m) => !have.has(m.id))].filter((m) => !gone.has(m.id) && !off.has(m.id));
    const out = { ...fields, meals, ...(nw.date ? { date: nw.date } : {}), updatedAt: nw.updatedAt };
    if (Object.keys(fAt).length) out.fAt = fAt;
    if (removed.length) out.removed = removed; else delete out.removed;
    return out;
  }
  function localDb() {
    const listeners = {};
    const keys = () => { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(LS + "data/")) out.push(k.slice(LS.length)); } } catch (e) {} return out; };
    const read = (path) => { const v = lsGet(LS + path); return v ? photosIn(JSON.parse(v)) : null; };
    const snap = (path) => { const d = read(path); return { id: path.split("/").pop(), exists: !!d, data: () => d }; };
    const notify = (path) => { const coll = path.split("/").slice(0, -1).join("/"); [path, coll].forEach((k) => (listeners[k] || []).forEach((f) => f())); };
    const listen = (key, f) => { (listeners[key] = listeners[key] || []).push(f); setTimeout(f, 0); return () => { listeners[key] = listeners[key].filter((x) => x !== f); }; };
    function docRef(path) {
      return {
        path,
        get: async () => snap(path),
        set: async (d) => { if (!lsSet(LS + path, JSON.stringify(photosOut(d)))) throw { code: "quota_exceeded" }; notify(path); onLocalWrite(); },
        delete: async () => { try { localStorage.removeItem(LS + path); } catch (e) {} notify(path); },
        onSnapshot: (next) => listen(path, () => next(snap(path))),
        collection: (name) => collRef(path + "/" + name)
      };
    }
    function collRef(cpath) {
      return {
        doc: (id) => docRef(cpath + "/" + id),
        onSnapshot: (next) => {
          let prev = {}, first = true;
          return listen(cpath, () => {
            const cur = {}, changes = [];
            keys().filter((k) => k.startsWith(cpath + "/") && !k.slice(cpath.length + 1).includes("/")).forEach((k) => {
              const id = k.slice(cpath.length + 1), raw = lsGet(LS + k); cur[id] = raw;
              if (prev[id] !== raw) changes.push({ type: prev[id] === undefined ? "added" : "modified", doc: snap(k) });
            });
            Object.keys(prev).forEach((id) => { if (!(id in cur)) { const old = JSON.parse(prev[id]); changes.push({ type: "removed", doc: { id, exists: true, data: () => old } }); } });
            prev = cur;
            if (changes.length || first) next({ docChanges: () => changes });
            first = false; // the first answer always comes, also for an empty collection (else a new person never counts as loaded)
          });
        }
      };
    }
    return { doc: docRef, collection: collRef, reloadAll: () => Object.keys(listeners).forEach((k) => (listeners[k] || []).forEach((f) => f())) };
  }
  const ESTIMATE_MODEL = "claude-sonnet-5-5";
  function shrinkImage(file, side = 1568) {
    return new Promise((res) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const sc = Math.min(1, side / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }
  // readable cause of a failed Claude call, shown after the message
  function aiErr(e) {
    const c = e && e.code;
    if (c === "network") return "Keine Verbindung zu Claude.";
    if (c === "too_long") return "Die Antwort war zu lang und wurde abgeschnitten.";
    if (c === "invalid_json") return "Claudes Antwort war nicht lesbar.";
    if (c === "empty") return "Claude hat nichts Verwertbares zurückgegeben.";
    if (c === "bad_key") return "Der API-Schlüssel wurde abgelehnt (Einstellungen › Abgleich und Daten).";
    if (c === "rate_limited") return "Gerade zu viele Anfragen.";
    if (c === "bad_code") return "Der Einladungscode wird nicht mehr angenommen (Einstellungen › Abgleich und Daten).";
    if (c === "day_limit") return "Das Tageslimit für Anfragen an Claude ist erreicht. Morgen geht es weiter.";
    if (c === "server") return (e.detail || "Der Weightplan-Server antwortet nicht") + (/[.!]$/.test(e.detail || "") ? "" : ".");
    if (c === "error") return "Fehler von Claude" + (e.status ? " (" + e.status + (e.detail ? ": " + String(e.detail).slice(0, 140) : "") + ")" : "") + ".";
    return "Unbekannter Fehler" + (c ? " (" + String(c).slice(0, 40) + ")" : e && e.message ? " (" + String(e.message).slice(0, 80) + ")" : "") + ".";
  }
  // token limit per task; only the own API key (STANDALONE) takes it, the claude.ai runtime gets its usual options
  const tok = (n) => STANDALONE ? { maxTokens: n } : {};
  function localSample() {
    const key = lsGet(LS + "apiKey"), srv = key ? null : srvCfg(); // an own key always comes first
    if (!key && !srv) return null;
    return {
      limits: async () => ({ images: { maxCount: 1 } }),
      json: async (prompt, opts) => {
        const content = [], hasImg = !!((opts && opts.images) || []).length;
        for (const f of (opts && opts.images) || []) { const b64 = await shrinkImage(f, srv ? 1280 : 1568); if (b64) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } }); }
        content.push({ type: "text", text: prompt });
        const once = async () => {
          let r;
          try {
            const max = Math.min(16000, (opts && opts.maxTokens) || 4000);
            r = srv ? await askServer(srv, content, max, !!(opts && opts.auto)) : await fetch("https://api.anthropic.com/v1/messages", {
              method: "POST",
              headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
              body: JSON.stringify({ model: ESTIMATE_MODEL, max_tokens: max, messages: [{ role: "user", content }] })
            });
          } catch (e) { throw { code: "network" }; }
          if (srv && !r.ok) throw await srvError(r);
          if (r.status === 401 || r.status === 403) throw { code: "bad_key" };
          if (r.status === 429 || r.status === 529) throw { code: "rate_limited" };
          if (!r.ok) { let detail = ""; try { const j = await r.json(); detail = j && j.error && j.error.message || ""; } catch (e) {} throw { code: "error", status: r.status, detail }; }
          const j = await r.json();
          const t = (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
          if (j.stop_reason === "max_tokens") throw { code: "too_long" };
          const m = t.match(/\{[\s\S]*\}/);
          try { return JSON.parse(m ? m[0] : t); } catch (e) { throw { code: "invalid_json" }; }
        };
        // one automatic second try for passing problems (connection, server error, unreadable answer); with images an unreadable answer is not retried (paid twice), the button can be pressed again
        try { return await once(); }
        catch (e) { if (e && (e.code === "network" || (e.code === "invalid_json" && !hasImg) || (e.code === "error" && e.status >= 500))) return await once(); throw e; }
      }
    };
  }
  const use = (n) => !STANDALONE ? claude.use(n)
    : Promise.resolve(n === "db" ? localDb() : n === "user" ? { id: async () => "local" } : n === "sample" ? localSample() : null);

