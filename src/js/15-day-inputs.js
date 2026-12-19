  // ---- day inputs ----
  const numOrNull = (v) => v === "" ? null : Number(v);
  // one field per incline: 0 % first, then the profile's inclines, then any other incline the day already has
  function renderStepFields(d) {
    const m = stepsRaw(d), list = [0, ...inclineList()];
    Object.keys(m).map(Number).forEach((p) => { if (!list.includes(p)) list.push(p); });
    // real app with phone steps on (or a day that has them): the flat steps are "vom Handy" (read only) plus "ohne Handy"
    const phone = phoneStepsOn() || !!d.phoneSteps;
    const box = $("stepFields"), key = list.join(",") + (phone ? "|p" : ""), idOf = (p) => "steps_" + String(p).replace(".", "_");
    if (box.dataset.key !== key) {
      box.innerHTML = (phone ? `<div class="field"><label class="label" for="steps_phone" id="steps_phone_l">Flach vom Handy</label><input id="steps_phone" type="number" inputmode="numeric" min="0" step="100" enterkeyhint="done"><div class="small muted" id="steps_phone_n" hidden></div></div>` : "")
        + list.map((p) => `<div class="field"><label class="label" for="${idOf(p)}">${p ? "Schritte bei " + pctFmt(p) : phone ? "Flach ohne Handy" : "Schritte flach (0 %)"}</label><input id="${idOf(p)}" data-pct="${p}" type="number" inputmode="numeric" min="0" step="500" enterkeyhint="done"></div>`).join("");
      box.dataset.key = key;
      // "Fertig" on the keyboard closes it (and saves via change), so nobody has to tap next to the field
      box.querySelectorAll("input").forEach((inp) => inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } }));
      box.querySelectorAll("input").forEach((inp) => inp.onchange = (e) => saveDay(curDay, (dd) => { setSteps(dd, Number(inp.dataset.pct), numOrNull(e.target.value)); pinType(dd, curDay); }));
    }
    list.forEach((p) => { const el = $(idOf(p)); if (document.activeElement !== el) el.value = m[p] || ""; });
    if (phone) {
      // the phone value can be corrected (e.g. evening steps booked on the next day); the correction is kept as an offset, empty = phone value again
      const el = $("steps_phone"), adj = Number(d.phoneAdj) || 0;
      $("steps_phone_n").textContent = adj ? `Korrigiert, das Handy zählt ${fmt(d.phoneSteps || 0)}` : ""; $("steps_phone_n").hidden = !adj;
      if (document.activeElement !== el) el.value = d.phoneSteps || adj ? phoneStepsOf(d) : "";
      el.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } };
      el.onchange = (e) => saveDay(curDay, (dd) => { const v = numOrNull(e.target.value), a = v == null ? 0 : Math.round(v - (Number(dd.phoneSteps) || 0)); if (a) dd.phoneAdj = a; else delete dd.phoneAdj; });
    }
  }
  $("weightShow").onclick = () => { weightExtra = curDay; $("weightField").hidden = false; $("weightShow").hidden = true; $("moveHead").textContent = "Bewegung und Gewicht"; $("weight").focus(); };
  // the scale's first weighing of the day (Health Connect) as a hint; it never replaces a typed weight
  function renderScaleHint(d) {
    const el = $("scaleHint"), sc = d.scale;
    el.hidden = !(sc && sc.kg);
    if (sc && sc.kg) el.textContent = "Waage: " + String(Math.round(sc.kg * 10) / 10).replace(".", ",") + " kg" + (sc.at ? " um " + sc.at : "") + (Number(d.weight) && Math.abs(Number(d.weight) - sc.kg) >= 0.05 ? " (eingetragen ist ein anderer Wert)" : "");
  }
  $("weight").onchange = (e) => saveDay(curDay, (d) => { const w = numOrNull(e.target.value); if (w) d.weight = Math.round(w * 100) / 100; else delete d.weight; });
  $("dayType").onchange = (e) => saveDay(curDay, (d) => { d.dayType = e.target.value; });
  $("eventDay").onchange = (e) => saveDay(curDay, (d) => { d.event = e.target.checked; });
  $("travelDay").onchange = (e) => saveDay(curDay, (d) => { d.travel = e.target.checked; });
