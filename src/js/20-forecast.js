  // ---- forecast and expected-vs-weighed ----
  const avgOf = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const weighIns = () => Object.values(days).filter((d) => d.weight).sort((a, b) => a.date < b.date ? -1 : 1);
  // trend = mean of all weigh-ins in the 14 days up to each weigh-in
  const trendAt = (ws, i) => avgOf(ws.filter((x, j) => j <= i && x.date >= addDays(ws[i].date, -13)).map((x) => x.weight));
  // weight trend in kg per day: least squares over the weigh-ins of the 5 weeks up to end (forecast and weekly review use the same)
  function weightTrend(end) {
    const rec = weighIns().filter((w) => w.date <= end && w.date >= addDays(end, -35));
    if (rec.length < 2 || toUTC(rec[rec.length - 1].date) - toUTC(rec[0].date) < 7 * 864e5) return null;
    const xs = rec.map((w) => (toUTC(w.date) - toUTC(rec[0].date)) / 864e5), ys = rec.map((w) => w.weight);
    const mx = avgOf(xs), my = avgOf(ys);
    return { rate: xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0), n: rec.length, from: rec[0].date };
  }
  function forecast() {
    const ws = weighIns(), today = todayStr();
    const last = ws.length ? ws[ws.length - 1] : { date: S.startWeightDate, weight: S.startWeight };
    let rate = null, basis = "";
    // pace: the weight trend of the last 5 weeks, otherwise the logged balance of the last 14 days
    const tr = weightTrend(today);
    if (tr) { rate = tr.rate; basis = `${tr.n} Wiegungen seit ${dm(tr.from)}`; }
    const bal = [];
    for (let d = addDays(today, -1); d >= addDays(today, -14); d = addDays(d, -1)) { const doc = days[d]; if (doc && logged(doc)) bal.push(intake(doc) - burn(doc)); }
    const balRate = bal.length >= 3 ? avgOf(bal) / S.kcalPerKg : null;
    if (rate == null && balRate != null) { rate = balRate; basis = `Bilanz der letzten ${bal.length} erfassten Tage`; }
    let eta = null;
    if (rate != null && rate < -0.005 && last.weight > S.goalWeight) eta = addDays(last.date, Math.ceil((last.weight - S.goalWeight) / -rate));
    return { rate, basis, balRate, fromWeights: !!basis && !basis.startsWith("Bilanz"), eta, last, reached: ws.some((w) => w.weight <= S.goalWeight) };
  }
  const dmy = (s) => `${WD[weekday(s)]} ${dm(s)}${s.slice(0, 4)}`;
  function renderInsights() {
    if (!S.goalWeight || !S.goalDate) { $("insight").innerHTML = ""; return; }
    const f = forecast();
    let h = `<div class="label">Prognose Zielgewicht ${fmt(S.goalWeight, 1)} kg</div>`;
    if (f.reached) h += `<div class="big">Erreicht</div>`;
    else if (!f.eta) h += `<div class="big">Noch offen</div><div class="small muted">${f.rate == null ? "Sobald ein paar Tage erfasst sind oder die zweite Wiegung da ist, steht hier das voraussichtliche Datum." : "Beim aktuellen Tempo nimmst du gerade nicht ab."}</div>`;
    else {
      const wk = Math.round((toUTC(S.goalDate) - toUTC(f.eta)) / (7 * 864e5));
      const wtxt = (n) => n === 1 ? "1 Woche" : n + " Wochen";
      h += `<div class="big num">${dmy(f.eta)}</div><div class="small muted">bei ${fmt(-f.rate * 7, 1)} kg pro Woche (${f.basis}), wenn das Tempo so bleibt. ${wk > 0 ? wtxt(wk) + " vor" : wk < 0 ? wtxt(-wk) + " nach" : "Genau zur"} Deadline ${dm(S.goalDate)}${S.goalDate.slice(0, 4)}.</div>`;
      if (f.fromWeights && f.balRate != null) h += `<div class="small muted">Laut Bilanz der letzten zwei Wochen wären es ${fmt(-f.balRate * 7, 1)} kg pro Woche.</div>`;
    }
    h += `<div class="tiles">` + STREAKS.filter((s) => !s.show || s.show()).map((s) => {
      const r = streak(s);
      let extra = "";
      if (s.key === "steps") {
        const g = stepGoalFor(todayStr());
        if (g && g.full > g.min) { const mon = wkStart(todayStr()); let n = 0; for (let i = 0; i < 7; i++) { const d = days[addDays(mon, i)]; if (d && stepsOf(d) >= g.full) n++; } extra = `<div class="small muted">Diese Woche ${n} von 5 Tagen mit ${fmt(g.full)}</div>`; }
        else if (g) extra = `<div class="small muted">Ziel ${fmt(g.min)} Schritte</div>`;
      }
      return `<div class="tile"><div class="label">${s.label}</div><div class="big num">${tage(r.cur)}</div><div class="small muted">in Folge · Rekord ${tage(r.best)}</div>${extra}</div>`;
    }).join("") + `</div>`;
    $("insight").innerHTML = h;
  }
  // shared time range of the history graphs: "14", "30" (days), "start" (since the start weight) or "goal" (all the way to the target)
  let histRange = "start"; try { const v = localStorage.getItem("kurs:histRange"); if (["14", "30", "start", "goal"].includes(v)) histRange = v; } catch (e) {}
  const histDays = () => histRange === "14" ? 14 : histRange === "30" ? 30 : 0;
  // free view of the history graphs (drag = move, two fingers = zoom): { a, b } in UTC ms, null = the range chosen by the chips; never stored
  let view = null;
  const DAY = 864e5, dateOf = (ms) => addDays("2026-01-01", Math.floor((ms - toUTC("2026-01-01")) / DAY));
  // how far the free view can go: from the first day to the last goal
  function viewBounds() {
    const first = Object.keys(days).filter((d) => hasData(days[d])).sort()[0], MS = milestones(), next = addDays(todayStr(), 1);
    const lo = [S.startWeightDate, first, addDays(next, -7)].filter(Boolean).sort()[0], hi = [next, MS.length ? MS[MS.length - 1].date : next].sort().pop();
    return { lo: toUTC(lo), hi: toUTC(hi) };
  }
  // balance per day is needed for every frame while dragging, so it is kept until the next regular rendering
  let histMemo = {}, viewDraw = false;
  const histFresh = () => { if (!viewDraw) histMemo = {}; };
  const memo = (k, f) => k in histMemo ? histMemo[k] : (histMemo[k] = f());
  // points [date, value] that a window shows, plus the values where the curve crosses its edges (for the height of the axis)
  function valsIn(pts, a, b) {
    const out = [];
    pts.forEach((p, i) => {
      const t = toUTC(p[0]); if (t >= a && t <= b) out.push(p[1]);
      const q = pts[i + 1]; if (!q) return;
      const u = toUTC(q[0]); [a, b].forEach((e) => { if (t < e && u > e) out.push(p[1] + (q[1] - p[1]) * (e - t) / (u - t)); });
    });
    return out;
  }
  // axis days in the free view: fixed days of the calendar, so the labels move with the curve
  function viewTicks(a, b, every) {
    const out = []; for (let t = Math.ceil(a / DAY / every) * every * DAY; t <= b; t += every * DAY) out.push(dateOf(t));
    return out;
  }
  function renderExpChart() {
    histFresh();
    const start = S.startWeightDate, svg = $("chExp");
    if (!start || !S.startWeight) { svg.innerHTML = ""; $("readExp").textContent = ""; return; }
    const today = todayStr();
    // expected loss: summed balance of the days before each date (weigh-ins are in the morning)
    const { exp, cum } = memo("loss", () => {
      const exp = [[start, 0]]; let cum = 0;
      for (let d = start; d < today; d = addDays(d, 1)) { const doc = days[d]; if (doc && hasData(doc)) cum += intake(doc) - burn(doc); exp.push([addDays(d, 1), cum / S.kcalPerKg]); }
      return { exp, cum };
    });
    const act = weighIns().filter((w) => w.date >= start).map((w) => [w.date, w.weight - S.startWeight]);
    if (!act.length || act[0][0] !== start) act.unshift([start, 0]);
    const W = 600, H = 230, L = 52, R = 14, T = 12, B = 30;
    const wd = histDays(), wStart = wd ? [start, addDays(today, -(wd - 1))].sort().pop() : start;
    const expW = view ? exp : exp.filter((p) => p[0] >= wStart), actW = view ? act : act.filter((p) => p[0] >= wStart);
    const endD = [exp[exp.length - 1][0], act[act.length - 1][0], addDays(wStart, wd ? 13 : 21)].sort().pop();
    const vals = view ? valsIn(exp, view.a, view.b).concat(valsIn(act, view.a, view.b)) : expW.map((p) => p[1]).concat(actW.map((p) => p[1]), wd ? [] : [0]); if (!vals.length) vals.push(0);
    let lo = Math.floor(Math.min(...vals) * 2 - 0.5) / 2, hi = Math.max(0.5, Math.ceil(Math.max(...vals) * 2) / 2);
    const span = hi - lo, step = span > 8 ? 2 : span > 4 ? 1 : 0.5;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const x0 = view ? view.a : toUTC(wStart), x1 = view ? view.b : toUTC(endD);
    const X = (s) => L + (toUTC(s) - x0) / (x1 - x0) * (W - L - R), Y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
    let g = "";
    for (let v = lo; v <= hi + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${Y(v) + 5}" text-anchor="end">${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(Math.abs(v), step < 1 ? 1 : 0)}</text>`;
    const nd = Math.round((x1 - x0) / 864e5), every = view ? Math.ceil(nd / 6) : Math.max(7, Math.ceil(nd / 6 / 7) * 7);
    const xl = []; if (view) viewTicks(x0, x1, every).forEach((d) => xl.push([X(d), dm(d).slice(0, 6)])); else for (let i = 0; i <= nd; i += every) { const d = addDays(wStart, i); xl.push([X(d), dm(d).slice(0, 6)]); }
    g += xLabels(xl, H - 6, L, W, R);
    if (lo <= 0 && hi >= 0) g += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--muted)" stroke-width="1"/>`;
    if (view) g += `<clipPath id="exClip"><rect x="${L}" y="${T - 6}" width="${W - L - R}" height="${H - T - B + 12}"/></clipPath><g clip-path="url(#exClip)">`;
    g += `<polyline fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="6 4" points="${expW.map(([d, v]) => X(d) + "," + Y(v)).join(" ")}"/>`;
    if (actW.length > 1) g += `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${actW.map(([d, v]) => X(d) + "," + Y(v)).join(" ")}"/>`;
    actW.forEach(([d, v]) => g += `<circle cx="${X(d)}" cy="${Y(v)}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.5"/>`);
    svg.innerHTML = g + (view ? "</g>" : "");
    cursors.chExp = { W, L, R, T, B: H - B, xOf: (d) => toUTC(d) >= x0 && toUTC(d) <= x1 ? X(d) : null,
      dateAt: (x) => { if (view) return dateOf(Math.max(x0, Math.min(x1, x0 + (x - L) / (W - L - R) * (x1 - x0))) + DAY / 2); const d = addDays(wStart, Math.round((x - L) / (W - L - R) * Math.round((x1 - x0) / 864e5))); return d < wStart ? wStart : d > endD ? endD : d; },
      items: (d) => { const e = d <= today ? stepAt(exp, d) : null, a = stepAt(act, d);
        return [e ? { y: Y(e[1]), text: "Erwartet " + signedKg(e[1]), color: "var(--warn)" } : null, a ? { y: Y(a[1]), text: `Gewogen ${signedKg(a[1])}${a[0] !== d ? ` (${WD[weekday(a[0])]} ${dm(a[0])})` : ""}`, color: "var(--accent)", dot: a[0] === d } : null]; } };
    attachCursor("chExp"); paintCursor("chExp");
    const la = act[act.length - 1], ePt = exp.find((p) => p[0] === la[0]);
    if (act.length < 2 || !ePt) { $("readExp").innerHTML = `Erwartet bisher <b>${signedKg(cum / S.kcalPerKg)}</b>. Der Vergleich erscheint nach der nächsten Wiegung.`; return; }
    const diff = la[1] - ePt[1], weeks = (toUTC(la[0]) - toUTC(start)) / (7 * 864e5);
    let hint = "Passt gut zusammen.";
    if (diff < -0.5 && weeks < 3) hint = "Mehr als erwartet ist am Anfang normal (Wasser und Glykogen).";
    else if (diff < -0.7) hint = "Du nimmst mehr ab als die Bilanz sagt. Der Verbrauch ist vermutlich etwas zu niedrig geschätzt.";
    else if (diff > 0.7) hint = "Weniger als erwartet. Häufige Gründe: Aufnahme unterschätzt oder Wasser eingelagert.";
    $("readExp").innerHTML = `Bis ${WD[weekday(la[0])]} ${dm(la[0])}: erwartet <b>${signedKg(ePt[1])}</b>, gewogen <b>${signedKg(la[1])}</b>. ${hint}`;
  }

