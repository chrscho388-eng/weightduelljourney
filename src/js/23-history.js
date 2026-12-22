  // ---- history ----
  function renderHistory() {
    const MS = milestones();
    // all weeks table
    const first = wkStart(Object.keys(days).sort()[0] || S.startDate || todayStr());
    const lastMon = wkStart(todayStr());
    let h = `<thead><tr><th>Woche</th><th>Summe</th><th>Erwartet</th><th>Tatsächlich</th><th>Gewicht</th></tr></thead><tbody>`;
    let any = false;
    for (let m = lastMon; m >= first; m = addDays(m, -7)) {
      if (weekNo(m) < 1) continue; // weeks before the start weigh-in are not listed
      const st = weekStats(m); if (!st.n && !st.wStart && !st.running) continue; any = true;
      const wn = weekNo(m), act = (st.wStart && st.wEnd) ? st.wEnd - st.wStart : null;
      h += `<tr class="weekrow" data-week="${m}" tabindex="0" title="Woche öffnen"><td>${wn >= 1 ? "W" + wn : "W0"} · ${dm(m)} ›</td><td>${st.n ? signed(r5(st.sum)) : "–"}</td><td>${st.n ? signedKg(st.expected) : st.running ? "läuft" : "–"}</td><td>${act == null ? "offen" : signedKg(act)}</td><td>${st.wStart ? fmtW(st.wStart) : "–"}</td></tr>`;
    }
    $("allWeeks").innerHTML = any ? h + "</tbody>" : `<tbody><tr><td class="muted">Noch keine Wochen erfasst.</td></tr></tbody>`;
    $("allWeeks").querySelectorAll("tr[data-week]").forEach((r) => {
      const open = () => { curWeek = r.dataset.week; location.hash = "#woche"; renderWeek(); };
      r.onclick = open; r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
    });

    // goals table
    const weights = Object.values(days).filter((d) => d.weight).sort((a, b) => a.date < b.date ? -1 : 1);
    let g = `<thead><tr><th>Spätestens bis</th><th>Ziel</th><th>Stand</th></tr></thead><tbody>`;
    MS.slice(1).forEach((ms) => {
      const w = weights.filter((x) => x.date <= ms.date).pop();
      const reached = weights.some((x) => x.weight <= ms.kg);
      const state = reached ? `<span class="pill">erreicht</span>` : (todayStr() > ms.date ? `<span class="pill warn">verpasst</span>` : (w ? `noch ${fmt(w.weight - ms.kg, 1)} kg` : "–"));
      g += `<tr><td>${WD[weekday(ms.date)]} ${dm(ms.date)}${ms.date.slice(2, 4)}</td><td>${fmt(ms.kg, 1)} kg</td><td>${state}</td></tr>`;
    });
    $("goalTable").innerHTML = g + "</tbody>";

    renderWeightChart();
  }
  function renderWeightChart() {
    histFresh();
    const MS = milestones(), weights = weighIns();
    if (MS.length < 2) { $("chart").innerHTML = ""; return; }
    const W = 600, H = 300, R = 16, T = 16, B = 36;
    let L = 46;
    const today = todayStr(), wd = histDays(), lastMs = MS[MS.length - 1].date;
    let xa = MS[0].date, xb = lastMs; // visible time window
    if (histRange === "start") { xa = S.startWeightDate || MS[0].date; xb = addDays(today, 1); } // ends where the expected line ends; future goals only in "Bis Ziel"
    else if (wd) { xa = addDays(today, -(wd - 1)); xb = addDays(today, 1); }
    if (histRange === "start" && xb < addDays(xa, 7)) xb = addDays(xa, 7);
    if (xb > lastMs) xb = lastMs;
    if (xb <= xa) xb = addDays(xa, 7);
    if (view) { xa = dateOf(view.a + DAY - 1); xb = dateOf(view.b); } // the full days inside the free view
    const x0 = view ? view.a : toUTC(xa), x1 = view ? view.b : toUTC(xb);
    const vw = weights.filter((w) => w.date >= xa && w.date <= xb), vm = MS.filter((m) => m.date >= xa && m.date <= xb);
    // expected from balance, starting at start weight
    const end = todayStr();
    const exp = memo("weight", () => {
    let cum = 0; const exp = [[S.startWeightDate, S.startWeight]];
    for (let d = addDays(S.startWeightDate, 0); d <= end; d = addDays(d, 1)) {
      const doc = dayDoc(d); if (!hasData(doc)) continue;
      cum += intake(doc) - burn(doc); exp.push([addDays(d, 1), S.startWeight + cum / S.kcalPerKg]);
    }
    return exp; });
    // the height follows everything drawn in the window (weighed, trend, expected), so no curve leaves the chart
    const trendIn = weights.map((w, i) => [w.date, trendAt(weights, i)]).filter((p) => p[0] >= xa && p[0] <= xb).map((p) => p[1]);
    const inView = (pts) => valsIn(pts, x0, x1);
    const seen = view ? [weights.map((w) => [w.date, w.weight]), weights.map((w, i) => [w.date, trendAt(weights, i)]), exp, MS.map((m) => [m.date, m.kg])].flatMap(inView) : (vw.length ? vw : weights).map((w) => w.weight).concat(vm.map((m) => m.kg), trendIn, exp.filter((p) => p[0] >= xa && p[0] <= xb).map((p) => p[1]), histRange === "goal" ? [S.goalWeight] : []);
    if (!seen.length) seen.push(S.goalWeight);
    let yMax = Math.ceil(Math.max(...seen) + 0.5), yMin = Math.floor(Math.min(...seen) - 0.5);
    if (yMax - yMin < 2) { yMax += 1; yMin -= 1; }
    const X = (s) => L + (toUTC(s) - x0) / (x1 - x0) * (W - L - R);
    const Y = (kg) => T + (yMax - kg) / (yMax - yMin) * (H - T - B);
    let svg = `<defs><clipPath id="chClip"><rect x="${L - 6}" y="${T - 6}" width="${W - L - R + 12}" height="${H - T - B + 12}"/></clipPath>`;
    const span = yMax - yMin, step = span > 24 ? 5 : span > 10 ? 2 : span > 3 ? 1 : 0.5;
    if (step < 1) L = 62; // "91,5" needs more room than "91"
    svg += `<clipPath id="chGoal"><rect x="${L}" y="${T - 6}" width="${W - R - L}" height="${H - T - B + 12}"/></clipPath></defs>`; // the goal line stops exactly at the edge
    for (let k = yMin; k <= yMax + 1e-9; k += step) svg += `<line x1="${L}" x2="${W - R}" y1="${Y(k)}" y2="${Y(k)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${Y(k) + 4}" text-anchor="end">${fmt(k, step < 1 ? 1 : 0)}</text>`;
    const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
    const nd = Math.round((x1 - x0) / 864e5);
    if (nd > 100) {
      const months = []; for (let m = addDays(xa.slice(0, 8) + "01", 32).slice(0, 8) + "01"; m <= xb; m = addDays(m, 32).slice(0, 8) + "01") months.push(m);
      const every = Math.ceil(months.length / 7);
      months.filter((_, i) => i % every === 0).forEach((s) => {
        const lbl = MON[Number(s.slice(5, 7)) - 1];
        svg += `<line x1="${X(s)}" x2="${X(s)}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-width="1" stroke-dasharray="2 4"/><text x="${X(s) + 4}" y="${H - B + 22}">${lbl}</text>`;
      });
    } else {
      const every = Math.max(1, Math.ceil(nd / 6));
      const xl = [];
      const ticks = []; if (view) ticks.push(...viewTicks(x0, x1, every)); else for (let i = 0; i <= nd; i += every) ticks.push(addDays(xa, i));
      for (const s of ticks) { svg += `<line x1="${X(s)}" x2="${X(s)}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-width="1" stroke-dasharray="2 4"/>`; xl.push([X(s), dm(s).slice(0, 6)]); }
      svg += xLabels(xl, H - B + 22, L, W, R);
    }
    svg += '<g clip-path="url(#chClip)">';
    if ((histRange === "goal" && !view) || S.goalWeight >= yMin) svg += `<line x1="${L}" x2="${W - R}" y1="${Y(S.goalWeight)}" y2="${Y(S.goalWeight)}" stroke="var(--chart-goal)" stroke-width="1" stroke-dasharray="5 4"/>`;
    svg += `<polyline fill="none" stroke="var(--chart-goal)" stroke-width="2" clip-path="url(#chGoal)" points="${MS.map((m) => X(m.date) + "," + Y(m.kg)).join(" ")}"/>`;
    MS.slice(1).filter((m) => m.date >= xa && m.date <= xb).forEach((m) => svg += `<circle cx="${X(m.date)}" cy="${Y(m.kg)}" r="3" fill="var(--chart-goal)"/>`);
    if (exp.length > 1) svg += `<polyline fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="6 4" points="${exp.map(([d, k]) => X(d) + "," + Y(k)).join(" ")}"/>`;
    if (weights.length) {
      svg += `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${weights.map((w) => X(w.date) + "," + Y(w.weight)).join(" ")}"/>`;
      weights.forEach((w, i) => svg += `<circle cx="${X(w.date)}" cy="${Y(w.weight)}" r="${i === weights.length - 1 ? 5 : 3.5}" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.5"/>`);
      if (weights.length > 1) svg += `<polyline fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round" points="${weights.map((w, i) => X(w.date) + "," + Y(trendAt(weights, i))).join(" ")}"/>`;
      const lw = weights[weights.length - 1];
      if (!view || (toUTC(lw.date) >= x0 && toUTC(lw.date) <= x1)) svg += `<text class="lastlbl" x="${Math.min(X(lw.date) + 10, W - R - 60)}" y="${Y(lw.weight) + (Y(lw.weight) + 24 <= H - B ? 22 : -8)}" style="fill:var(--fg);stroke:var(--surface);stroke-width:4px;paint-order:stroke">${fmtW(lw.weight)}</text>`;
    }
    $("chart").innerHTML = svg + "</g>";
    const wTag = (d) => { const w = stepAt(weights.map((x) => [x.date, x.weight]), d); return w ? { y: Y(w[1]), text: `Gewogen ${fmtW(w[1])} kg${w[0] !== d ? ` (${WD[weekday(w[0])]} ${dm(w[0])})` : ""}`, color: "var(--accent)", dot: w[0] === d } : null; };
    const msAt = (d) => { for (let i = 1; i < MS.length; i++) if (d <= MS[i].date) { const a = MS[i - 1], b = MS[i], f = (toUTC(d) - toUTC(a.date)) / (toUTC(b.date) - toUTC(a.date)); return d < a.date ? null : a.kg + (b.kg - a.kg) * f; } return null; };
    cursors.chart = { W, L, R, T, B: H - B, xOf: (d) => d >= xa && d <= xb ? X(d) : null,
      dateAt: (x) => { const d = view ? dateOf(x0 + (x - L) / (W - L - R) * (x1 - x0) + DAY / 2) : addDays(xa, Math.round((x - L) / (W - L - R) * nd)); return d < xa ? xa : d > xb ? xb : d; },
      items: (d) => { const e = stepAt(exp, d), z = msAt(d); return [wTag(d), e && d <= addDays(end, 1) ? { y: Y(e[1]), text: `Erwartet ${fmt(e[1], 1)} kg`, color: "var(--warn)" } : null, z != null ? { y: Y(z), text: `Spätestens-Ziel ${fmt(z, 1)} kg`, color: "var(--chart-goal)", dot: false } : null]; } };
    attachCursor("chart"); paintCursor("chart");
  }

