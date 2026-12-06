  // ---- daily report: numbers of a day plus a short Claude assessment (day.dayReport = {summary, tip, at, live}) ----
  // created on the first opening after the day is over; a button makes one for any day up to today
  // (today: an interim "Stand jetzt" with tips for the rest of the day, replaced by the final report after midnight)
  function dayNums(date) {
    const d = dayDoc(date), bud = d.event ? S.eventKcal : S.kcalTarget, g = stepGoalFor(date);
    let wkIn = 0, wkBud = 0, wkN = 0;
    for (let x = wkStart(date); x <= date; x = addDays(x, 1)) { const dx = dayDoc(x); if ((dx.meals || []).length) { wkIn += intake(dx); wkBud += dx.event ? S.eventKcal : S.kcalTarget; wkN++; } }
    return { d, bud, kin: intake(d), pr: protein(d), steps: stepsOf(d), goal: g ? (g.min < g.full ? g.min : g.full) : 0, goalFull: g ? g.full : 0,
      out: burn(d), bal: intake(d) - burn(d), wkN, wkBuf: wkBud - wkIn };
  }
  function dayReportHtml(date) {
    const n = dayNums(date), k = (v) => `<b class="k">${v}</b>`, live = date === todayStr();
    let h = `<p><b>Essen:</b> ${k(fmt(n.kin) + " kcal")} von ${fmt(n.bud)}${n.d.event ? " (Event-Tag)" : ""}${n.d.travel ? " (Reisetag, inkl. Zuschlag)" : ""}, ` +
      `${n.kin > n.bud ? fmt(n.kin - n.bud) + " drüber" : "noch " + fmt(n.bud - n.kin) + " Luft"} · Eiweiß ${k(fmt(n.pr) + " g")} von ${fmt(S.proteinTarget)} g.</p>`;
    if (n.goalFull) h += `<p><b>Schritte:</b> ${k(fmt(n.steps))} von ${fmt(n.goalFull)}${n.steps >= n.goalFull ? " – Ziel erreicht" : n.goal < n.goalFull && n.steps >= n.goal ? " – Mindestziel erreicht" : ` – ${fmt(n.goalFull - n.steps)} fehlen`}.</p>`;
    h += `<p><b>Bilanz:</b> ${k(signed(r5(n.bal)) + " kcal")}${live ? " bisher" : ""}. Woche bis hier (${n.wkN} ${n.wkN === 1 ? "Tag" : "Tage"}): ${n.wkBuf >= 0 ? fmt(r5(n.wkBuf)) + " kcal Puffer" : fmt(r5(-n.wkBuf)) + " kcal über Budget"}.</p>`;
    const r = n.d.dayReport;
    if (r && r.summary) h += `<div class="aireview"><p><b>Claude</b> <span class="small muted">${r.live ? "Stand " + new Date(r.at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" }) : "Tagesreport"}</span></p><p>${esc(r.summary)}</p>${r.tip ? `<p><b>Tipp:</b> ${esc(r.tip)}</p>` : ""}</div>`;
    else if (n.d.dayReportRequested) h += `<p class="small muted">Claudes Einschätzung kommt mit dem nächsten Abgleich.</p>`;
    return h;
  }
  function dayReportPrompt(date) {
    const n = dayNums(date), live = date === todayStr();
    const meals = (n.d.meals || []).map((m) => `${m.label} (${Math.round(m.kcal || 0)} kcal, ${Math.round(m.protein || 0)} g Eiweiß)`).join("; ") || "keine";
    return `Du bist Ernährungs- und Abnehm-Coach. ${live ? "Gib einen Zwischenstand für den laufenden Tag (es ist jetzt " + new Date().toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" }) + " Uhr)" : "Werte diesen abgeschlossenen Tag kurz aus"}. Deutsch, „du“, ehrlich, konkret, ohne Floskeln, keine medizinischen Ratschläge, kein Krafttraining.
Ziele: ${n.bud} kcal${n.d.event ? " (Event-Tag)" : ""}, Eiweiß ${S.proteinTarget} g, Schrittziel ${n.goalFull || "–"}${n.goal && n.goal < n.goalFull ? " (Mindestens " + n.goal + ")" : ""}.
${WDL[weekday(date)]} ${date}${n.d.travel ? " [Reisetag]" : ""}: Aufnahme ${n.kin} kcal, Eiweiß ${n.pr} g, Schritte ${n.steps}, Verbrauch ${n.out} kcal, Bilanz ${n.bal} kcal.
Mahlzeiten: ${meals}
Woche bis hier (${n.wkN} Tage mit Einträgen): ${n.wkBuf >= 0 ? n.wkBuf + " kcal unter" : -n.wkBuf + " kcal über"} dem Budget.${dayDoc(addDays(date, 1)).event ? " Morgen ist Event-Tag." : ""}
Antworte NUR mit JSON: {"summary": "1–2 Sätze Einschätzung des Tages${live ? " bisher" : ""}", "tip": "1 konkreter Tipp ${live ? "für den Rest des Tages" : "für morgen"}"}`;
  }
  const drBusy = new Set();
  async function runDayReport(date, manual) {
    if (drBusy.has(date)) return; drBusy.add(date);
    const live = date === todayStr(), st = $("dayReportStatus");
    try {
      if (!directNow()) {
        if (!requestMode()) { if (manual && st) setStatus("dayReportStatus", "Claude ist hier nicht erreichbar, es gibt nur die Zahlen.", true); return; }
        saveDay(date, (d) => { d.dayReportRequested = true; if (d.dayReport) d.dayReport.live = d.dayReport.live || live; });
        if (manual) setStatus("dayReportStatus", "Angefragt. Claude schätzt den Tag beim nächsten Abgleich ein.");
        return;
      }
      if (manual) setStatus("dayReportStatus", "Claude schaut sich den Tag an …");
      const res = await sample.json(dayReportPrompt(date), { modelTier: "default" });
      const summary = String((res && res.summary) || "").slice(0, 600), tip = String((res && res.tip) || "").slice(0, 400);
      if (!summary) throw { code: "empty" };
      saveDay(date, (d) => { d.dayReport = { summary, tip, at: new Date().toISOString(), ...(live ? { live: true } : {}) }; delete d.dayReportRequested; });
      if (manual) setStatus("dayReportStatus", "");
    } catch (e) { if (manual) setStatus("dayReportStatus", "Das hat nicht geklappt. " + aiErr(e), true); }
    finally { drBusy.delete(date); }
  }
  // after the day is over: the report of yesterday is made once (also replaces an interim report from that day)
  const drAuto = new Set();
  function autoDayReport() {
    if (!hasProfile || !daysLoaded) return;
    const y = addDays(todayStr(), -1), d = days[y];
    if (!d || !(d.meals || []).length || drAuto.has(y)) return;
    if ((d.dayReport && !d.dayReport.live) || d.dayReportRequested) return;
    drAuto.add(y); runDayReport(y, false);
  }
  function renderDayReport() {
    const box = $("dayReportBox"), t = todayStr();
    if (!hasProfile || curDay > t) { box.hidden = true; return; }
    const y = addDays(t, -1), showY = curDay === t && (dayDoc(y).meals || []).length;
    const cur = dayDoc(curDay), has = cur.dayReport || cur.dayReportRequested;
    let h = "";
    if (showY) h += `<details class="panel review dayrep" id="dayReportY"${dayDoc(y).dayReport ? " open" : ""}><summary>Tagesreport gestern (${WD[weekday(y)]} ${dm(y)})</summary>${dayReportHtml(y)}</details>`;
    if (curDay !== t || has) h += `<details class="panel review dayrep" id="dayReportCur"${curDay !== t ? " open" : ""}><summary>${curDay === t ? "Zwischenreport heute" : "Tagesreport " + WD[weekday(curDay)] + " " + dm(curDay)}</summary>${dayReportHtml(curDay)}</details>`;
    h += `<div class="btnrow"><button class="btn ghost" type="button" id="dayReportBtn">${curDay === t ? "Zwischenreport erstellen" : has ? "Tagesreport neu erstellen" : "Tagesreport erstellen"}</button></div><div class="status" id="dayReportStatus"></div>`;
    box.innerHTML = h; box.hidden = false;
    $("dayReportBtn").onclick = () => runDayReport(curDay, true);
    autoDayReport();
  }
