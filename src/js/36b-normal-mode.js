  // ---- normal mode (invitation instead of own key and GitHub): the app itself does what the sync and review threads do for the admin ----
  // check of yesterday's entries, answers to questions, wishes, weekly review and weekly plan; only while the app is open, one thing at a time
  const autoOn = () => lsGet(LS + "autoTasks") !== "0";
  const QA_LIMIT = 0.07; // smaller differences are adjusted without a note (same rule as the review thread)
  let normBusy = false, normAgain = false, normWait = 0;
  const mealNum = (v, max) => { const n = Math.round(Number(v)); return v != null && v !== "" && isFinite(n) && n >= 0 && n <= max ? n : null; };
  // typed or corrected by hand: only the person changes these values, Claude may ask
  const ownValues = (m) => !!m.edited || !(m.seen || m.nutr || (m.parts && m.parts.length));
  const mealLine = (m, ref) => `[${ref}] ${m.label}: ${m.kcal} kcal, ${m.protein} g Eiweiß` + (m.parts && m.parts.length ? `; Bestandteile: ${m.parts.map((p) => `${p.name} ${p.grams} g (${p.kcal} kcal)`).join(", ")}` : "") + (m.seen ? `; auf dem Foto erkannt: ${m.seen}` : "") + (ownValues(m) ? " [Werte von der Person selbst]" : "");
  // new values for a meal; parts and nutrients follow
  function mealWith(m, kcal, prot, parts) {
    const f = m.kcal ? kcal / m.kcal : 1, np = cleanParts(parts);
    const pt = np.length ? np : m.parts && f !== 1 ? m.parts.map((p) => ({ ...p, grams: Math.round(p.grams * f), kcal: Math.round(p.kcal * f), protein: Math.round(p.protein * f) })) : m.parts;
    return { ...m, kcal, protein: prot, ...(pt ? { parts: pt } : {}), ...(kcal !== m.kcal ? rescaledInfo(m, kcal) : {}) };
  }
  const hintsTxt = () => S.estimateHints ? "Persönliche Hinweise der Person: " + S.estimateHints.slice(0, 600) + "\n" : "";

  // -- check of a finished day: every estimated entry once, day.qsAt marks it as done
  const qsMeals = (d) => (d.meals || []).filter((m) => !m.auto && !isFx(m) && !m.pending && !m.qa && m.label);
  async function checkDay(date) {
    const list = qsMeals(dayDoc(date)).slice(0, 25), images = [], imgOf = [];
    list.forEach((m, i) => { const x = String(m.photo || "").match(/^data:([^;]+);base64,(.*)$/); if (x && images.length < 6) { try { images.push(b64File(x[2], "f" + i + ".jpg", x[1])); imgOf.push(i + 1); } catch (e) {} } });
    if (list.length) {
      const res = await sample.json(`Du prüfst als zweite, unabhängige Instanz die Einträge eines Ernährungslogs vom ${WDL[weekday(date)]}, ${date}.
Einträge:
${list.map((m, i) => mealLine(m, i + 1)).join("\n")}
${imgOf.length ? "Bilder in dieser Reihenfolge zu den Einträgen: " + imgOf.join(", ") + ". Prüfe an ihnen vor allem die Portionsgröße.\n" : ""}${hintsTxt()}Regeln:
- Schätze jeden Eintrag selbst neu: ein Mittelwert, nie Spannen. Achte auf Portionsangaben wie „halbe Portion“. Öl, Soßen, Kantine und Restaurant eher höher ansetzen.
- Ist der Eintrag plausibel, gib seine Werte unverändert zurück.
- note: nur wenn du deutlich abweichst, 1 bis 2 Sätze in Du-Form, was du geändert hast und warum. Sonst leer.
- q: nur wenn eine Angabe der Person viel ausmacht und sich nicht schätzen lässt, eine kurze Rückfrage (höchstens 2 am ganzen Tag). Sonst leer.
- Werte, die von der Person selbst stammen, änderst du nicht; sind sie sehr unplausibel, stell eine Rückfrage.
Antworte nur mit JSON: {"items":[{"nr":1,"kcal":0,"protein":0,"parts":[{"name":"…","grams":0,"kcal":0,"protein":0}],"note":"","q":""}]}`, { modelTier: "default", images, ...tok(8000), auto: true });
      if (!res || !Array.isArray(res.items)) throw { code: "empty" };
      let asked = 0; const now = new Date().toISOString(), by = new Map(res.items.filter((x) => x && list[x.nr - 1]).map((x) => [list[x.nr - 1].id, x]));
      saveDay(date, (d) => {
        d.meals = (d.meals || []).map((m) => {
          const x = by.get(m.id), old = list.find((o) => o.id === m.id);
          if (!x || !old || m.pending || m.qa || m.kcal !== old.kcal || m.protein !== old.protein || m.label !== old.label) return m; // changed meanwhile: the person's version stays
          const k = mealNum(x.kcal, 6000), p = mealNum(x.protein, 500), q = x.q && asked < 2 ? String(x.q).trim().slice(0, 300) : ""; if (q) asked++;
          const own = ownValues(m), change = !own && k != null && p != null && (k > 0 || !m.kcal) && (k !== m.kcal || p !== m.protein);
          const big = change && Math.abs(k - m.kcal) / Math.max(1, m.kcal) >= QA_LIMIT;
          const note = big ? `${fmt(m.kcal)} → ${fmt(k)} kcal. ${String(x.note || "").trim().slice(0, 400)}`.trim() : "";
          const out = change ? mealWith(m, k, p, x.parts) : m;
          return note || q ? { ...out, qa: { ...(note ? { note } : {}), ...(q ? { q } : {}), at: now } } : out;
        });
        d.qsAt = now;
      });
      journal("check", { date, n: by.size });
    } else if (days[date]) saveDay(date, (d) => { d.qsAt = new Date().toISOString(); });
  }

  // -- answer to a question of the check
  async function useAnswer(date, id) {
    const m = (dayDoc(date).meals || []).find((x) => x.id === id), qa = m.qa;
    const res = await sample.json(`Korrigiere einen Eintrag eines Ernährungslogs nach der Antwort der Person.
Eintrag: ${mealLine(m, 1)}
Deine Rückfrage war: ${qa.q}
Antwort der Person: ${qa.answer}
${hintsTxt()}Ändere nur, was sich aus der Antwort ergibt; ein Mittelwert, nie Spannen. Ergibt sich nichts, gib die Werte unverändert zurück.
Antworte nur mit JSON: {"label":"Bezeichnung mit den wichtigsten Mengen","kcal":0,"protein":0,"parts":[{"name":"…","grams":0,"kcal":0,"protein":0}],"note":"1 Satz in Du-Form, was sich geändert hat"}`, { modelTier: "default", ...tok(4000), auto: true });
    const k = mealNum(res && res.kcal, 6000), p = mealNum(res && res.protein, 500); if (k == null || p == null) throw { code: "empty" };
    saveDay(date, (d) => { d.meals = (d.meals || []).map((x) => x.id !== id || !x.qa || x.qa.answer !== qa.answer ? x
      : { ...mealWith(x, k, p, res.parts), label: String(res.label || x.label).slice(0, 300), qa: { note: `Nach deiner Antwort „${qa.answer}“: ${x.kcal === k ? "bleibt bei " + fmt(k) : fmt(x.kcal) + " → " + fmt(k)} kcal. ${String(res.note || "").slice(0, 300)}`.trim(), at: new Date().toISOString() } }); });
  }

  // -- free wish ("what should Claude change?"): entries of the last 7 days and the plan
  async function savePlanBy(wish, mon, cur, auto) {
    const res = await sample.json(planPrompt(wish, mon, cur), { modelTier: "default", ...tok(14000), auto });
    const plan = cleanPlan(res && res.plan, mon); if (!plan.days.length) throw { code: "empty" };
    const prev = plans[mon] || null, doc = { ...plan, ...(prev && prev.canteenMenu ? { canteenMenu: prev.canteenMenu, canteenAt: prev.canteenAt } : {}), updatedAt: new Date().toISOString(), lastWish: wish.slice(0, 300) };
    await base.collection("plans").doc(mon).set(doc); plans[mon] = doc; lastPlan = { week: mon, plan: prev }; renderAll();
  }
  async function doWish(date, w) {
    const refs = [], lines = [], t = todayStr();
    for (let i = 6; i >= 0; i--) { const x = addDays(t, -i); (dayDoc(x).meals || []).filter((m) => !m.auto && !isFx(m)).forEach((m) => { refs.push([x, m.id]); lines.push(`${WD[weekday(x)]} ${x} ${mealLine(m, refs.length)}`); }); }
    const mon = mondayOf(t), cur = plans[mon] && !plans[mon].deleted && (plans[mon].days || []).length ? plans[mon] : null;
    const res = await sample.json(`Du betreust das Ernährungslog und den Wochenplan einer Person. Erledige ihren Wunsch.
Heute ist ${WDL[weekday(t)]}, ${t}. Einträge der letzten 7 Tage:
${lines.join("\n") || "(keine)"}
Wochenplan: ${cur ? cur.days.map((d) => `${d.date}: ${(d.meals || []).map((m) => m.name).join(", ")}`).join("; ") : "keiner"}
${hintsTxt()}Wunsch vom ${date}: ${w.text}
${w.reply ? "Deine Rückfrage: " + w.reply + "\n" : ""}${w.answer ? "Antwort der Person: " + w.answer + "\n" : ""}Möglich sind: Einträge ändern (change), nachtragen (add), löschen (remove, nur wenn ausdrücklich verlangt), die Tagesart eines Tages setzen (types, erlaubt: ${dayTypes().map((x) => x.id).join(", ")}) und den Plan dieser Woche ändern (plan: der Wunsch in einem Satz, sonst leer). Alles andere kannst du nicht ändern: sag das ehrlich in reply und nenne die Stelle in der App (Profil, Einstellungen oder Schritte im Heute-Tab), wenn es eine gibt.
Ist etwas unklar, status "ask" und die Rückfrage in reply, dann nichts ändern.
Antworte nur mit JSON: {"status":"done","reply":"1 bis 2 Sätze in Du-Form, was du gemacht hast","change":[{"nr":1,"label":"…","kcal":0,"protein":0,"parts":[]}],"add":[{"date":"JJJJ-MM-TT","label":"…","kcal":0,"protein":0}],"remove":[],"types":[{"date":"JJJJ-MM-TT","type":"…"}],"plan":""}`, { modelTier: "default", ...tok(6000) });
    const reply = String((res && res.reply) || "").trim().slice(0, 600); if (!reply) throw { code: "empty" };
    const ask = res.status === "ask", arr = (a) => ask || !Array.isArray(a) ? [] : a.filter(Boolean);
    const wish = ask ? "" : String(res.plan || "").trim().slice(0, 600);
    if (wish) await savePlanBy(wish, mon, cur, true); // first the part that can fail, so a retry never logs an entry twice
    const by = {}; const on = (x) => (by[x] = by[x] || { change: new Map(), add: [], remove: new Set(), type: "" });
    arr(res.change).forEach((c) => { const r = refs[c.nr - 1]; if (r && mealNum(c.kcal, 6000) != null) on(r[0]).change.set(r[1], c); });
    arr(res.remove).forEach((n) => { const r = refs[(typeof n === "object" ? n.nr : n) - 1]; if (r) on(r[0]).remove.add(r[1]); });
    arr(res.add).slice(0, 10).forEach((a) => { if (/^\d{4}-\d{2}-\d{2}$/.test(a.date) && a.date <= t && a.date >= addDays(t, -31) && a.label && mealNum(a.kcal, 6000) != null) on(a.date).add.push(a); });
    arr(res.types).slice(0, 14).forEach((a) => { if (days[a.date] && dayTypes().some((x) => x.id === a.type)) on(a.date).type = a.type; });
    on(date);
    Object.entries(by).forEach(([x, o]) => saveDay(x, (d) => {
      d.meals = (d.meals || []).filter((m) => !o.remove.has(m.id)).map((m) => { const c = o.change.get(m.id); return !c ? m : { ...mealWith(m, mealNum(c.kcal, 6000), mealNum(c.protein, 500) ?? m.protein, c.parts), label: String(c.label || m.label).slice(0, 300) }; });
      if (o.remove.size) d.removed = [...new Set([...(d.removed || []), ...o.remove])].slice(-100);
      if (o.add.length) pinType(d, x);
      if (o.type) d.dayType = o.type;
      o.add.forEach((a) => d.meals.push({ id: uid(), label: String(a.label).slice(0, 300), kcal: mealNum(a.kcal, 6000), protein: mealNum(a.protein, 500) || 0 }));
      if (x === date) { const y = (d.wishes || []).find((z) => z.id === w.id); if (y) { y.status = ask ? "ask" : "done"; y.reply = reply; } }
    }));
  }

  // -- weekly review (from the last day of the week on) and the plan of the running week
  function reviewDue() {
    const wk = wkStart(todayStr());
    for (const mon of [wk, addDays(wk, -7)]) { const r = weekReview(mon); if (r) return r.n >= 3 && !dayDoc(mon).review ? r : null; }
    return null;
  }
  async function autoReview(r) {
    const res = cleanReview(await sample.json(reviewPrompt(r), { modelTier: "default", ...tok(4000), auto: true }));
    if (!res.summary && !res.tips.length) throw { code: "empty" };
    saveDay(r.mon, (d) => { d.review = { ...res, at: new Date().toISOString() }; });
  }
  // no plan for the last three days of a week: whoever starts then gets the first one on Monday
  const planDue = () => { const mon = mondayOf(todayStr()), p = plans[mon]; return !p && !pendingPlan && todayStr() <= addDays(mon, 3) ? mon : null; };
  function autoPlanWish(mon) {
    const names = []; [7, 14].forEach((n) => { const p = plans[addDays(mon, -n)]; ((p && p.days) || []).forEach((d) => (d.meals || []).forEach((m) => { if (isDish(m) && !names.includes(m.name)) names.push(m.name); })); });
    return `Erstelle den Plan für diese Woche ab heute, mit abwechslungsreichen, schnell gekochten Hauptmahlzeiten.` + (names.length ? " Nicht wiederholen, weil es sie in den letzten zwei Wochen gab: " + names.slice(0, 30).join(", ") + "." : "");
  }

  // an unusable answer costs a request, so each automatic task gets three tries a day at most (connection and limit problems do not count)
  async function normTask(key, fn) {
    let f = {}; try { f = JSON.parse(lsGet(LS + "autoFails") || "{}"); } catch (e) {}
    if (f.day !== todayStr()) f = { day: todayStr() };
    if ((f[key] || 0) >= 3) return;
    try { await fn(); }
    catch (e) { if (!["network", "day_limit", "rate_limited", "bad_code", "server"].includes(e && e.code)) { f[key] = (f[key] || 0) + 1; lsSet(LS + "autoFails", JSON.stringify(f)); } throw e; }
  }

  // the queue: what the person waits for comes first; after an error a pause, so nothing is asked again and again
  async function normalRun() {
    if (!normalMode() || !sample || !base || !hasProfile || !daysLoaded || !plansLoaded || document.visibilityState !== "visible") return;
    if (normBusy) { normAgain = true; return; }
    if (Date.now() < normWait) return;
    normBusy = true; let wish = null;
    try {
      const t = todayStr();
      for (let i = 0; i < 14; i++) {
        const date = addDays(t, -i);
        for (const m of dayDoc(date).meals || []) if (m.qa && m.qa.q && m.qa.answer) await normTask("a" + m.id, () => useAnswer(date, m.id));
        for (const w of dayDoc(date).wishes || []) if (w.status === "open") { wish = w; await normTask("w" + w.id, () => doWish(date, w)); wish = null; }
      }
      if (autoOn()) {
        for (const i of [1, 2]) { const d = days[addDays(t, -i)]; if (d && !d.qsAt && (d.meals || []).length) await normTask("check", () => checkDay(addDays(t, -i))); }
        const r = reviewDue(); if (r) await normTask("review", () => autoReview(r));
        const mon = planDue(); if (mon) await normTask("plan", () => savePlanBy(autoPlanWish(mon), mon, null, true));
      }
      setStatus("wishStatus", "");
    } catch (e) {
      const c = e && e.code;
      normWait = Date.now() + (c === "day_limit" || c === "bad_code" ? 60 : 10) * 60000;
      journal("autofail", { code: c || String(e && e.message || e).slice(0, 80) });
      if (wish) setStatus("wishStatus", "Dein Wunsch ist noch offen. " + aiErr(e) + " Die App versucht es später noch einmal.", true);
    } finally {
      normBusy = false; renderNormal();
      if (normAgain) { normAgain = false; setTimeout(normalRun, 200); }
    }
  }
  // after an own action: at once, even if an automatic task failed before
  function normalNow() { if (!normalMode()) return; normWait = 0; setTimeout(normalRun, 50); }

  // -- connecting and the settings
  async function srvStatus(cfg) {
    let r; try { r = await fetch(cfg.url + "/v1/status", { headers: { "x-invite": cfg.code }, cache: "no-store" }); } catch (e) { throw { code: "network" }; }
    if (!r.ok) throw await srvError(r);
    return r.json();
  }
  function renderNormal() {
    if (!STANDALONE) return;
    const srv = srvCfg(), nm = normalMode();
    $("inviteBox").hidden = !!srv || adminMode();
    $("srvBox").hidden = !nm; $("srvAuto").checked = autoOn();
    if (nm) $("wishHint").textContent = "Schreib, was geändert oder ergänzt werden soll („Topfencreme war ohne Zucker“, „Dienstag war ich im Büro“, „morgen kein Fisch“). Claude erledigt es gleich, die Rückmeldung steht im Woche-Tab.";
    $("profilIntro").textContent = "Deine Angaben und Einträge bleiben auf diesem Gerät. " + (nm ? "Nur was Claude zum Schätzen, Planen und Prüfen braucht, geht über den Server deiner Einladung an Claude. Der Server speichert davon nichts." : "Niemand sonst sieht sie.");
  }
  async function srvInfo() {
    const srv = srvCfg(); if (!srv || !normalMode()) return;
    try { const s = await srvStatus(srv); $("srvInfo").textContent = `Verbunden als ${s.name}. Heute ${s.used} von ${s.limit} Anfragen benutzt.`; }
    catch (e) { $("srvInfo").textContent = e.code === "network" ? "Der Server ist gerade nicht erreichbar." : aiErr(e); }
  }
  function initNormal() {
    renderNormal();
    $("inviteSave").onclick = async () => {
      const cfg = parseInvite($("inviteIn").value);
      if (!cfg) { setStatus("inviteStatus", "Das ist keine vollständige Einladung. Sie sieht so aus: name.workers.dev/code", true); return; }
      $("inviteSave").disabled = true; setStatus("inviteStatus", "Verbinde …");
      try {
        const s = await srvStatus(cfg);
        lsSet(LS + "invite", cfg.url.slice(8) + "/" + cfg.code); $("inviteIn").value = ""; setStatus("inviteStatus", "");
        await initSample(); renderNormal(); renderAll(); srvInfo();
        setStatus("pStatus", `Verbunden als ${s.name}.` + (hasProfile ? "" : " Trag jetzt noch deine Angaben ein."));
        normalNow();
      } catch (e) { setStatus("inviteStatus", e.code === "bad_code" ? "Der Server kennt diesen Code nicht. Prüfe, ob du die Einladung vollständig eingefügt hast." : e.code === "network" ? "Der Server ist nicht erreichbar. Prüfe die Adresse und deine Internetverbindung." : aiErr(e), true); }
      finally { $("inviteSave").disabled = false; }
    };
    $("inviteOff").onclick = async () => { try { localStorage.removeItem(LS + "invite"); } catch (e) {} await initSample(); renderNormal(); renderAll(); };
    $("srvAuto").onchange = () => { lsSet(LS + "autoTasks", $("srvAuto").checked ? "1" : "0"); if ($("srvAuto").checked) normalNow(); };
    window.addEventListener("hashchange", () => { if (location.hash === "#einstellungen") srvInfo(); });
    if (PEEK) return;
    setTimeout(normalRun, 4000); setInterval(normalRun, 60000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(normalRun, 1500); });
  }
