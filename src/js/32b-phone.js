  // ---- phone steps and scale weight (real Android app only) ----
  // The app reads the phone's step counter (per day, from switching it on) and the weighings in Health Connect;
  // the page stores them as day.phoneSteps (counted as flat steps on top of the typed ones) and day.scale {kg, at}.
  // Settings belong to this phone, so they live in localStorage ("kurs:phone": {steps, scale, since}).
  const phoneApi = () => { const A = window.WeightplanAndroid; return A && typeof A.phoneSetup === "function" ? A : null; };
  function phoneCfg() { try { return JSON.parse(lsGet(LS + "phone") || "null"); } catch (e) { return null; } }
  const phoneStepsOn = () => { if (!phoneApi()) return false; const c = phoneCfg(); return !!c && c.steps !== false; };
  let phoneData = null, scaleData = null;
  window.__wpPhoneSteps = (j) => { try { phoneData = JSON.parse(j) || {}; } catch (e) { return; } phoneApply(); };
  window.__wpScale = (j) => { try { scaleData = JSON.parse(j) || {}; } catch (e) { return; } phoneApply(); };
  window.__wpPhoneInfo = (t) => { $("phStepsInfo").textContent = String(t || ""); renderPhoneLog(); };
  // when the phone read its step counter and which day got the steps (the app keeps the last 40 readings)
  function renderPhoneLog() {
    const A = phoneApi(), el = $("phStepsLog"); if (!A || !el || typeof A.phoneLog !== "function") return;
    let log = []; try { log = JSON.parse(A.phoneLog() || "[]"); } catch (e) {}
    const rows = log.slice(-10).reverse().map((r) => `<li>${esc(String(r.t || "").slice(8, 10) + "." + String(r.t || "").slice(5, 7) + ". " + String(r.t || "").slice(11))} · ${esc(String(r.src || ""))} · +${fmt(r.n || 0)} für ${esc(dm(String(r.day || "")))}</li>`);
    el.innerHTML = rows.length ? `<div>Letzte Ablesungen:</div><ul style="margin:2px 0 0;padding-left:18px">${rows.join("")}</ul>` : "";
  }
  window.__wpHcInfo = (t) => { $("phScaleInfo").textContent = "Health Connect: " + String(t || ""); };
  function initPhone() {
    const A = phoneApi();
    if (!A) return;
    $("phoneBox").hidden = false;
    let c = phoneCfg();
    const first = !c;
    if (!c) { c = { steps: true, scale: true, since: todayStr() }; lsSet(LS + "phone", JSON.stringify(c)); }
    $("phStepsOn").checked = c.steps !== false; $("phScaleOn").checked = c.scale !== false;
    const save = (ask) => {
      const n = { ...(phoneCfg() || {}), steps: $("phStepsOn").checked, scale: $("phScaleOn").checked };
      lsSet(LS + "phone", JSON.stringify(n));
      try { A.phoneSetup(n.steps, n.scale, !!ask); } catch (e) {}
      renderAll();
    };
    $("phStepsOn").onchange = (e) => save(e.target.checked);
    $("phScaleOn").onchange = (e) => save(e.target.checked);
    try { phoneData = JSON.parse(A.phoneSteps() || "{}"); } catch (e) {}
    renderPhoneLog();
    // also after an APK update the app learns the switches again; permissions are asked for only the first time
    save(first);
  }
  // writes what the phone delivered into the days; only changes are written, so calling it on every render is cheap
  // phone values already taken over per day: a later correction of phoneSteps (e.g. by Claude) stays until the phone delivers a new value
  let phoneAp = null;
  function phoneApply() {
    if (!daysLoaded || !base || !phoneApi()) return;
    const c = phoneCfg() || {}, today = todayStr();
    if (!phoneAp) { try { phoneAp = JSON.parse(lsGet(LS + "phoneApplied") || "{}") || {}; } catch (e) { phoneAp = {}; } }
    let apCh = false;
    if (phoneData && c.steps !== false) for (const [date, n] of Object.entries(phoneData)) {
      const v = Math.max(0, Math.round(Number(n) || 0)), d = days[date];
      if (!v || date > today || phoneAp[date] === v) continue;
      phoneAp[date] = v; apCh = true;
      if (d && Number(d.phoneSteps) === v) continue;
      saveDay(date, (dd) => { dd.phoneSteps = v; if (!dd.dayType) dd.dayType = defaultType(date); });
    }
    if (apCh) { const ks = Object.keys(phoneAp).sort().slice(-60); phoneAp = Object.fromEntries(ks.map((k) => [k, phoneAp[k]])); lsSet(LS + "phoneApplied", JSON.stringify(phoneAp)); }
    // weighings fill only days from switching it on, and only the first time the scale value shows up (a deleted weight stays deleted)
    if (scaleData && c.scale !== false) for (const [date, r] of Object.entries(scaleData)) {
      const kg = Math.round(Number(r && r.kg) * 100) / 100, at = String((r && r.at) || ""), d = days[date];
      if (!(kg > 30) || date > today || date < (c.since || today) || (d && d.scale && d.scale.kg === kg && d.scale.at === at)) continue;
      const fresh = !(d && d.scale);
      saveDay(date, (dd) => { dd.scale = { kg, at }; if (fresh && !dd.weight) dd.weight = kg; });
    }
  }
