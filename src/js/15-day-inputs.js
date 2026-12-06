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
      box.innerHTML = (phone ? `<div class="field"><label class="label" for="steps_phone">Flach vom Handy</label><input id="steps_phone" type="text" readonly tabindex="-1" class="readonly"></div>` : "")
        + list.map((p) => `<div class="field"><label class="label" for="${idOf(p)}">${p ? "Schritte bei " + pctFmt(p) : phone ? "Flach ohne Handy" : "Schritte flach (0 %)"}</label><input id="${idOf(p)}" data-pct="${p}" type="number" inputmode="numeric" min="0" step="500" enterkeyhint="done"></div>`).join("");
      box.dataset.key = key;
      // "Fertig" on the keyboard closes it (and saves via change), so nobody has to tap next to the field
      box.querySelectorAll("input").forEach((inp) => inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } }));
      box.querySelectorAll("input").forEach((inp) => inp.onchange = (e) => saveDay(curDay, (dd) => { setSteps(dd, Number(inp.dataset.pct), numOrNull(e.target.value)); if (!dd.dayType) dd.dayType = defaultType(curDay); }));
    }
    list.forEach((p) => { const el = $(idOf(p)); if (document.activeElement !== el) el.value = m[p] || ""; });
    if (phone) $("steps_phone").value = d.phoneSteps ? fmt(d.phoneSteps) : "–";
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
