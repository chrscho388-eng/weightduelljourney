  // ---- reminders (real Android app only): settings go to the app, which plans local notifications ----
  function initReminders() {
    const A = window.WeightplanAndroid;
    if (!A || typeof A.setReminders !== "function") return;
    $("remBox").hidden = false;
    let cfg = {}; try { cfg = JSON.parse(lsGet(LS + "reminders") || "{}"); } catch (e) {}
    const w = cfg.weigh || { on: false, time: "07:00" }, st = cfg.steps || { on: false, time: "20:30" };
    $("remWeigh").checked = !!w.on; $("remWeighT").value = w.time; $("remSteps").checked = !!st.on; $("remStepsT").value = st.time;
    const save = () => {
      const day = S.weighDay ?? 1; remDay = day; $("remWeighDay").textContent = WDL[day];
      const c = { weigh: { on: $("remWeigh").checked, time: $("remWeighT").value || "07:00", day }, steps: { on: $("remSteps").checked, time: $("remStepsT").value || "20:30" } };
      lsSet(LS + "reminders", JSON.stringify(c)); try { A.setReminders(JSON.stringify(c)); } catch (e) {}
    };
    ["remWeigh", "remWeighT", "remSteps", "remStepsT"].forEach((id) => $(id).onchange = save);
    remSave = save; $("remWeighDay").textContent = WDL[S.weighDay ?? 1];
  }
  // the weigh reminder follows the weigh day from the profile: resend the settings when it changes
  let remSave = null, remDay = null;
  function syncRemDay() { if (remSave && remDay !== (S.weighDay ?? 1)) remSave(); }
  let dayStateLast = "";
  function reportToday() {
    const A = window.WeightplanAndroid;
    if (!A || typeof A.dayState !== "function" || !daysLoaded) return;
    const t = todayStr(), d = days[t] || {}, w = !!d.weight, st = stepsOf(d) > 0;
    const key = t + w + st; if (key === dayStateLast) return; dayStateLast = key;
    try { A.dayState(t, w, st); } catch (e) {}
  }
  // numbers for the home screen widget of the Android app: today plus the balance of each day of the running week (same values as Heute and Woche)
  let widgetLast = "";
  function reportWidget() {
    const A = window.WeightplanAndroid;
    if (!A || typeof A.widgetData !== "function" || !daysLoaded || !hasProfile) return;
    const t = todayStr(), d = dayDoc(t), mon = wkStart(t), week = [];
    for (let i = 0; i < 7; i++) { const x = addDays(mon, i), doc = dayDoc(x); week.push({ d: x, l: WD[weekday(x)], bal: x <= t && hasData(doc) ? intake(doc) - burn(doc) : null }); }
    const o = { date: t, kin: Math.round(intake(d)), out: burn(d), target: d.event ? S.eventKcal : S.kcalTarget, std: S.kcalTarget, steps: stepsOf(d), goal: (stepGoalFor(t) || {}).full || 0, days: week };
    const at = PEEK && syncCfg() ? Date.parse(lsGet(LS + "syncLast") || "") || 0 : Date.now(); // unseen: as fresh as the last successful sync
    const key = JSON.stringify(o) + (PEEK ? at : ""); if (key === widgetLast) return; widgetLast = key;
    try { A.widgetData(JSON.stringify({ ...o, at })); } catch (e) {}
  }
  // the unseen page is finished once the synced days have arrived and been counted
  let peekEnded = false;
  function peekEnd() { if (peekEnded) return; peekEnded = true; setTimeout(() => { renderAll(); setTimeout(() => { reportWidget(); try { window.WeightplanAndroid.peekDone(); } catch (e) {} }, 300); }, 500); }
