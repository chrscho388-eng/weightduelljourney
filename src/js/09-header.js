  // ---- render: header ----
  function renderTop() {
    $("brandName").textContent = "Weightplan";
    if (!hasProfile) { $("topMeta").innerHTML = `<div class="tm2">${profileKnown ? "Profil anlegen" : "lädt …"}</div>`; return; }
    const weights = Object.values(days).filter((d) => d.weight).sort((a, b) => a.date < b.date ? -1 : 1);
    const last = weights.length ? weights[weights.length - 1] : { weight: S.startWeight, date: S.startWeightDate };
    const toGo = last.weight - S.goalWeight, t = todayStr(), wk = `Woche ${Math.max(0, weekNo(wkStart(t)))}`;
    // "noch … kg" only with a weight from today; otherwise the header says when the shown weight is from
    $("topMeta").innerHTML = `<div class="tm1">${fmtW(last.weight)} kg</div><div class="tm2">${last.date === t ? `noch ${fmt(toGo, 1)} kg` : last.date ? `zuletzt ${WD[weekday(last.date)]} ${dm(last.date)}` : "Startgewicht"} · ${wk}</div>`;
  }

