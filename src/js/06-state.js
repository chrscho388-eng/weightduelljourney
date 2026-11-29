  // ---- state ----
  let db = null, sample = null, sampleImages = false, base = null;
  const days = {};      // date -> doc
  const plans = {};     // monday -> doc
  let curDay = todayStr();
  let curWeek = wkStart(curDay);
  let curPlan = mondayOf(curDay);
  let editingId = null, planFill = null;
  let pendingEst = null;

  const dayDoc = (d) => days[d] || { date: d, meals: [] };
  // travel days: restaurant food is usually underestimated, so the logged meals count 15 % more
  const TRAVEL_PCT = 15;
  const travelExtra = (doc, meals) => doc.travel ? Math.round((meals || doc.meals || []).filter((m) => !m.auto).reduce((a, m) => a + (Number(m.kcal) || 0), 0) * TRAVEL_PCT / 100) : 0;
  const intake = (doc) => (doc.meals || []).reduce((a, m) => a + (Number(m.kcal) || 0), 0) + travelExtra(doc);
  const protein = (doc) => (doc.meals || []).reduce((a, m) => a + (Number(m.protein) || 0), 0);
  // burn of the energy model alone (base need + steps at the day's weight)
  const rawBurn = (doc) => {
    if (doc.burnOverride) return doc.burnOverride;
    let k = 0;
    const date = doc.date || todayStr();
    for (const [p, n] of Object.entries(stepsMap(doc))) k += n * stepFactor(Number(p), date);
    return baseAt(date) + k;
  };
  // the model burn, corrected by the factor learned from the weigh-ins (a burn set by hand stays as it is)
  const burn = (doc) => doc.burnOverride ? doc.burnOverride : Math.round(rawBurn(doc) * calibAt(doc.date || todayStr()).f / 5) * 5;
  // ---- calibration: compares expected and weighed change of the 4 weeks (one month) before the week of a day ----
  // weeks count only when both weigh days have a weight, every day has meals and no day is a travel day; the first week (water loss) is left out.
  // true burn = intake − weighed change × kcal per kg; factor = true / model burn, kept between 0.85 and 1.05; it changes once a week.
  const calCache = new Map();
  function calibFor(wk) {
    let inS = 0, outS = 0, dKg = 0, weeks = 0;
    for (let i = 1; i <= 4; i++) { // the last month: the 4 weeks before
      const mon = addDays(wk, -7 * i);
      if (S.startWeightDate && mon <= S.startWeightDate) break;
      const a = weekWeight(mon).w, b = weekWeight(addDays(mon, 7)).w;
      if (!a || !b) continue;
      const ds = []; let ok = true;
      for (let k = 0; k < 7 && ok; k++) { const d = days[addDays(mon, k)]; if (!d || !(d.meals || []).length || d.travel) ok = false; else ds.push(d); }
      if (!ok) continue;
      ds.forEach((d) => { inS += intake(d); outS += rawBurn(d); });
      dKg += b - a; weeks++;
    }
    if (weeks < 2 || !outS) return { f: 1, weeks, raw: null };
    const raw = (inS - dKg * (S.kcalPerKg || 7000)) / outS;
    return { f: Math.min(1.05, Math.max(0.85, Math.round(raw * 100) / 100)), weeks, raw };
  }
  function calibAt(date) {
    if (S.autoCalib === false) return { f: 1, weeks: 0, off: true };
    const wk = wkStart(date);
    if (!calCache.size) Promise.resolve().then(() => calCache.clear()); // valid for one render pass, data may change afterwards
    if (!calCache.has(wk)) { calCache.set(wk, { f: 1, weeks: 0 }); calCache.set(wk, calibFor(wk)); }
    return calCache.get(wk);
  }
  // split of burn() for display: base need plus what the steps added (a hand-set burn cannot be split)
  const burnParts = (doc) => { const total = burn(doc), date = doc.date || todayStr(), c = calibAt(date), base = Math.round(baseAt(date) * c.f / 5) * 5;
    return doc.burnOverride ? { total, manual: true } : { total, base, steps: total - base, calib: c.f }; };
  const hasData = (doc) => (doc.meals && doc.meals.length) || doc.flatSteps || doc.inclineSteps || Object.keys(stepsMap(doc)).length > 0;

