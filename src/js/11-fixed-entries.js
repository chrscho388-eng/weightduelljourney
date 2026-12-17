  // ---- fixed daily entries by day type (e.g. cappuccino, skyr), entered by the app itself ----
  let daysLoaded = false, plansLoaded = false;
  // the day type is only stored once the week plans are loaded, otherwise the weekday default (e.g. HO) would win over the plan (e.g. Büro)
  const pinType = (doc, date) => { if (!doc.dayType && plansLoaded) doc.dayType = defaultType(date); };
  const DAY_TYPES = [{ id: "HO", name: "Home Office" }, { id: "Büro", name: "Büro" }, { id: "WE", name: "Wochenende" }, { id: "Frei", name: "Feiertag / frei" }];
  const BUILTIN_TYPES = DAY_TYPES.map((t) => t.id);
  const DAY_WEEK = ["HO", "HO", "HO", "HO", "HO", "WE", "WE"];
  // own day types (S.dayTypes) replace the standard list; built-in ids can be renamed but never removed
  const dayTypes = () => {
    const own = Array.isArray(S.dayTypes) ? S.dayTypes.filter((t) => t && t.id && t.name) : [];
    return DAY_TYPES.map((t) => ({ id: t.id, name: (own.find((o) => o.id === t.id) || t).name })).concat(own.filter((o) => !BUILTIN_TYPES.includes(o.id)));
  };
  // short label for the week table: the id of a built-in type as long as it keeps its standard name, otherwise the name
  const typeName = (id) => { const t = dayTypes().find((x) => x.id === id), d = DAY_TYPES.find((x) => x.id === id); return !t ? id : d && d.name === t.name ? id : t.name; };
  const COFFEE_DEFAULT = { since: "2026-10-28", kcal: 95, protein: 5, perType: { HO: 1, "Büro": 3, WE: 1, Frei: 1 } };
  const isFx = (m) => m.id === "coffee" || String(m.id).startsWith("fix:");
  // S.fixedMeals = { since, byType: { <type>: [{ id, label, count, kcal, protein }] } }; older profiles only have S.coffee
  function fixedConfig() {
    if (S.fixedMeals && S.fixedMeals.byType) return S.fixedMeals;
    const c = S.coffee || COFFEE_DEFAULT, byType = {};
    Object.entries(c.perType || {}).forEach(([t, n]) => {
      if (!n) return;
      const per = { kcal: c.kcal || 95, protein: c.protein ?? 5, label: "Cappuccino", ...((c.byType || {})[t] || {}) };
      byType[t] = [{ id: "coffee", label: per.label, count: n, kcal: per.kcal, protein: per.protein }];
    });
    return { since: c.since || "2026-10-28", byType };
  }
  const fixedMealOf = (it) => ({ id: it.id === "coffee" ? "coffee" : "fix:" + it.id, label: it.count > 1 ? it.count + "× " + it.label : it.label, kcal: Math.round(it.count * it.kcal), protein: Math.round(it.count * it.protein), auto: true });
  function ensureFixed(date) {
    const cfg = fixedConfig();
    // only once the stored days are loaded, otherwise this would overwrite the day with just the fixed entries
    if (!cfg || !base || !daysLoaded || !plansLoaded || date < (cfg.since || "9999") || date > todayStr()) return;
    const d = days[date] || {}, off = new Set([...(d.fixedOff || []), ...(d.coffeeOff ? ["coffee"] : [])]);
    const want = ((cfg.byType || {})[d.dayType || defaultType(date)] || []).map(fixedMealOf).filter((m) => !off.has(m.id));
    // a fixed entry that was changed by hand or through a request (e.g. "2 Portionen") stays as it is
    const cur = (d.meals || []).filter(isFx), own = (c) => !!(c.edited || c.reqAt || c.pending);
    if (cur.length === want.length && want.every((w) => cur.some((c) => c.id === w.id && (own(c) || (c.kcal === w.kcal && c.protein === w.protein && c.label === w.label))))) return;
    saveDay(date, (doc) => {
      const keep = new Map((doc.meals || []).filter((m) => isFx(m) && own(m)).map((m) => [m.id, m]));
      doc.meals = (doc.meals || []).filter((m) => !isFx(m));
      doc.meals.unshift(...want.map((w) => keep.get(w.id) || w));
      pinType(doc, date);
    });
  }

  const uid = () => Math.random().toString(36).slice(2, 10);
  function partsTable(parts) {
    const t = document.createElement("table"); t.className = "parts";
    parts.forEach((pt) => {
      const tr = document.createElement("tr");
      const a = document.createElement("td"); a.textContent = pt.name + (pt.grams ? ` (${fmt(pt.grams)} g)` : "");
      const b = document.createElement("td"); b.textContent = `${fmt(pt.kcal)} kcal · ${fmt(pt.protein)} g Eiweiß`;
      tr.append(a, b); t.append(tr);
    });
    return t;
  }
  function mealDetails(m) {
    if (!m.photo && !(m.photos && m.photos.length) && !m.seen && !(m.parts && m.parts.length)) return null;
    const det = document.createElement("details"); det.className = "mdet";
    // every photo of the entry (several can be sent with one request), not only the first
    const pics = (m.photos && m.photos.length ? m.photos : [m.photo]).filter(Boolean);
    const su = document.createElement("summary"); su.textContent = pics.length ? (pics.length > 1 ? pics.length + " Fotos und Zusammensetzung" : "Foto und Zusammensetzung") : "Zusammensetzung"; det.append(su);
    const body = document.createElement("div"); body.className = "dbody";
    pics.forEach((ph, i) => {
      if (String(ph).startsWith(PHOTO_REF)) {
        const p = document.createElement("p"); p.className = "small muted";
        if (STANDALONE && syncCfg()) { p.textContent = "Foto wird geladen …"; photoFetch(ph.slice(PHOTO_REF.length)); } else p.textContent = STANDALONE ? "Foto liegt im Daten-Repo (Sync einrichten, um es zu sehen)." : "Das Foto ist in der echten App gespeichert.";
        body.append(p);
      } else { const img = document.createElement("img"); img.className = "mphoto"; img.alt = "Foto " + (i + 1) + ": " + m.label; img.src = ph; body.append(img); }
    });
    if (m.seen) { const p = document.createElement("p"); p.className = "seen"; p.textContent = m.seen; body.append(p); }
    if (m.parts && m.parts.length) body.append(partsTable(m.parts));
    det.append(body);
    return det;
  }
  function thumb(file, max = 400, q = 0.55) {
    return new Promise((res) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const sc = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL("image/jpeg", q));
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }
  // nutrients beyond kcal and protein are only shown (fat, carbs, sugar, fibre in g), never tracked
  const NUTR = [["fat", "Fett"], ["carbs", "Kohlenhydrate"], ["sugar", "davon Zucker"], ["fiber", "Ballaststoffe"]];
  const cleanNutr = (n) => { if (!n || typeof n !== "object") return null; const o = {}; NUTR.forEach(([k]) => { const v = Number(n[k]); if (n[k] != null && isFinite(v) && v >= 0) o[k] = Math.round(v); }); return Object.keys(o).length ? o : null; };
  const cleanFb = (s) => s ? String(s).trim().slice(0, 400) : "";
  // a changed amount scales the nutrients; Claude's comment stays only while the meal is about the same size
  function rescaledInfo(base, kcal) {
    const f = base.kcal ? kcal / base.kcal : 1, o = { nutr: undefined, fb: undefined };
    if (base.nutr) { o.nutr = {}; for (const k in base.nutr) o.nutr[k] = Math.round(base.nutr[k] * f); }
    if (base.fb && Math.abs(f - 1) <= 0.15) o.fb = base.fb;
    return o;
  }
  // "Wie passt das?": nutrients, Claude's comment and where the day stands after this meal (entries in their order, only what is eaten)
  const dayBudget = (date) => dayDoc(date).event ? S.eventKcal : S.kcalTarget;
  // budget minus intake of the earlier days of this week (Tue–Mon) that have entries
  function weekBuffer(date) {
    let buf = 0;
    for (let x = wkStart(date); x < date; x = addDays(x, 1)) { const dx = dayDoc(x); if ((dx.meals || []).length) buf += dayBudget(x) - intake(dx); }
    return buf;
  }
  function mealFit(m, date) {
    if (m.pending || m.auto || !(m.kcal > 0) || !hasProfile) return null;
    const d = dayDoc(date), bud = dayBudget(date), meals = (d.meals || []).filter((x) => !x.pending), i = meals.indexOf(m);
    if (i < 0) return null;
    const upTo = meals.slice(0, i + 1), cum = upTo.reduce((s, x) => s + (x.kcal || 0), 0) + travelExtra(d, upTo), cp = upTo.reduce((s, x) => s + (x.protein || 0), 0);
    const last = !meals.slice(i + 1).some((x) => !x.auto), r10 = (v) => fmt(Math.round(v / 10) * 10), over = cum - bud;
    const body = document.createElement("div"); body.className = "dbody";
    const P = (txt, cls) => { const p = document.createElement("p"); p.className = cls || "seen"; p.textContent = txt; body.append(p); };
    if (m.nutr) P(NUTR.filter(([k]) => m.nutr[k] != null).map(([k, n]) => `${n} ${fmt(m.nutr[k])} g`).join(" · "), "small muted");
    if (m.fb) P(m.fb);
    P(`${fmt(m.kcal)} kcal sind ${Math.round(m.kcal / bud * 100)} % ${d.event ? "deines Event-Rahmens" : "deines Tagesbudgets"}.` +
      ` Danach ${date === todayStr() ? "heute" : "an dem Tag"} ${fmt(cum)} von ${fmt(bud)} kcal, ${over > 0 ? fmt(over) + " kcal drüber" : "noch " + fmt(-over) + " kcal"}` +
      (S.proteinTarget ? `; Eiweiß ${fmt(cp)} von ${fmt(S.proteinTarget)} g.` : "."));
    if (date === todayStr()) {
      const buf = weekBuffer(date), bufTxt = `Die Woche hat bisher ${r10(buf)} kcal Puffer`;
      if (over > 0 && (last || cum - m.kcal <= bud)) {
        // where the surplus goes: tomorrow, or the day after when tomorrow is an event day; at most 500 kcal less on one day
        if (buf >= 500 || buf >= over) P(`${bufTxt}, der Überschuss ist damit gedeckt. Kein Ausgleich nötig, morgen normal essen.`);
        else {
          const need = over - Math.max(0, buf), cut = Math.min(500, need), tm = addDays(date, 1), ev = dayDoc(tm).event, tg = ev ? addDays(date, 2) : tm, tb = dayBudget(tg);
          P((ev ? `Morgen ist Event-Tag, dort nicht zusätzlich sparen. Gleich lieber ${WDL[weekday(tg)]} aus: ` : "Zum Ausgleich ") +
            `iss ${ev ? "dann" : "morgen"} rund ${r10(tb - cut)} statt ${fmt(tb)} kcal.` + (buf > 0 ? ` Der Wochenpuffer von ${r10(buf)} kcal deckt schon einen Teil.` : "") + (need > 500 ? " Den Rest gleicht die Woche aus." : ""));
        }
      } else if (last && over <= 0) {
        if (buf >= 500) P(`${bufTxt}, du liegst gut im Plan.`);
        // an event day in the next three days: a small buffer today helps there
        let evd = null; for (let k = 1; k <= 3 && !evd; k++) if (dayDoc(addDays(date, k)).event) evd = addDays(date, k);
        if (evd && -over < 200 && buf < 500) P(`${k1(evd, date)} ist Event-Tag: ein kleiner Puffer an den Tagen davor hilft dort.`);
      }
    }
    const det = document.createElement("details"); det.className = "mdet mfit";
    const su = document.createElement("summary"); su.textContent = "Wie passt das?"; det.append(su, body);
    return det;
  }
  const k1 = (x, date) => x === addDays(date, 1) ? "Morgen" : WDL[weekday(x)];
  const cleanParts = (arr) => (Array.isArray(arr) ? arr : []).filter((x) => x && x.name).slice(0, 15)
    .map((x) => ({ name: String(x.name).slice(0, 80), grams: Math.round(Number(x.grams) || 0), kcal: Math.round(Number(x.kcal) || 0), protein: Math.round(Number(x.protein) || 0) }));
