  // ---- steps per incline: the profile lists the inclines (0 % is always there), a day keeps steps: {"<pct>": n} ----
  // Older days only have flatSteps (0 %) and inclineSteps (at S.inclinePct); new saves fill those too, for older app versions.
  const inclineList = () => [...new Set((Array.isArray(S.inclines) ? S.inclines : [S.inclinePct || 9]).map(Number).filter((x) => x > 0))].sort((a, b) => a - b);
  const restIncline = () => Math.max(0, ...inclineList()); // the steps still missing to the goal are planned at the highest incline
  // phoneSteps (real app: the phone's step counter) count as flat steps on top of the typed ones ("ohne Handy")
  function stepsMap(d) {
    const m = stepsRaw(d), p = phoneStepsOf(d);
    if (p > 0) m[0] = (m[0] || 0) + p;
    return m;
  }
  // phoneAdj: a hand correction of the phone value as an offset, so the steps the phone adds later in the day still count
  const phoneStepsOf = (d) => Math.max(0, Math.round((Number(d && d.phoneSteps) || 0) + (Number(d && d.phoneAdj) || 0)));
  function stepsRaw(d) {
    const m = {};
    const f = Number(d && d.flatSteps) || 0, i = Number(d && d.inclineSteps) || 0, ip = Number(S.inclinePct) || 0;
    if (d && d.steps && typeof d.steps === "object") {
      for (const [k, v] of Object.entries(d.steps)) { const n = Number(v) || 0; if (n > 0) m[Number(k)] = n; }
      const inc = Object.entries(m).reduce((a, [p, n]) => a + (Number(p) > 0 ? n : 0), 0);
      if ((m[0] || 0) === f && inc === i) return m;
      for (const k of Object.keys(m)) delete m[k]; // the plain fields were changed without "steps" (older app, Claude): they win
    }
    if (f) m[0] = f;
    if (i) m[ip] = (m[ip] || 0) + i;
    return m;
  }
  function setSteps(d, pct, v) {
    const m = stepsRaw(d);
    if (v) m[pct] = v; else delete m[pct];
    if (Object.keys(m).length) d.steps = m; else delete d.steps;
    const inc = Object.entries(m).reduce((a, [p, n]) => a + (Number(p) > 0 ? n : 0), 0);
    d.flatSteps = m[0] || null; d.inclineSteps = inc || null;
  }
  // kcal per step: 0 % = walking factor, the profile's incline = its stored factor (unchanged results for older days),
  // any other incline via the same walking formula (or in proportion when the profile lacks height or age)
  // burn follows the body weight: each day uses the latest weigh-in up to that day (before the first one, the start weight)
  function weightAt(date) {
    let best = null;
    if (date) for (const k in days) { const d = days[k]; if (d.weight && k <= date && (!best || k > best.date)) best = d; }
    return best ? Number(best.weight) : S.startWeight;
  }
  const canDerive = () => !!(S.startWeight && S.heightCm && S.age && S.speedKmh);
  const facCache = new Map();
  function factorsAt(date, pct) {
    const kg = weightAt(date), key = kg + "|" + pct;
    if (!canDerive()) return null;
    if (!facCache.has(key)) { if (facCache.size > 200) facCache.clear(); facCache.set(key, deriveFactors({ ...S, startWeight: kg, inclinePct: pct })); }
    return facCache.get(key);
  }
  // base need of a day: a base need set by hand stays fixed
  const baseAt = (date) => S.baseKcalManual ? S.baseKcal : (factorsAt(date, 0) || S).baseKcal;
  function stepFactor(pct, date) {
    const f = factorsAt(date, pct || Number(S.inclinePct) || 0);
    if (f) return pct ? f.inclineFactor : f.flatFactor;
    if (!pct) return S.flatFactor;
    if (pct === Number(S.inclinePct)) return S.inclineFactor;
    return S.flatFactor + (S.inclineFactor - S.flatFactor) * pct / (Number(S.inclinePct) || 9);
  }

