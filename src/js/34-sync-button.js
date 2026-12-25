  // ---- sync status line in the header (the header button is gone since 3.98; syncing runs by itself, "Jetzt synchronisieren" stays in the settings) ----
  let hdrTimer = null;
  function hdrMsg(t, err) { const el = $("syncHdrMsg"); el.textContent = t; el.hidden = !t; el.classList.toggle("err", !!err); clearTimeout(hdrTimer); if (t && !err) hdrTimer = setTimeout(() => { el.hidden = true; }, 15000); }
  let mcpApi = null;
  function updateSyncBtn() {
    updateEntryButtons();
    autoSyncClaude();
  }
  // claude.ai version: start the GitHub sync by itself when the page opens or comes back, at most every 2 hours,
  // so entries from the phone app show up without pressing Sync. The memory guard also covers blocked browser storage.
  const AUTO_SYNC_MS = 2 * 3600 * 1000;
  let autoSyncAt = 0;
  function autoSyncClaude() {
    if (STANDALONE || !mcpApi || !S.syncTriggerId || document.visibilityState !== "visible") return;
    const prev = Number(lsGet(LS + "autoSyncLast") || 0);
    if (Date.now() - Math.max(prev, autoSyncAt) < AUTO_SYNC_MS) return;
    autoSyncAt = Date.now(); lsSet(LS + "autoSyncLast", String(autoSyncAt));
    mcpApi.callTool("Claude Code Remote", "fire_trigger", { trigger_id: S.syncTriggerId, text: "Die Web-App hat den Abgleich beim Öffnen automatisch gestartet." }, { cache: false })
      .then(() => hdrMsg("Abgleich läuft. Einträge aus der Handy-App erscheinen in etwa 2 bis 3 Minuten."))
      .catch(() => { lsSet(LS + "autoSyncLast", String(prev)); }); // retry on the next opening
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") autoSyncClaude(); });
  // One full render at a time. A save during a render (phone steps, fixed entries) used to start a nested full render inside it;
  // now such a request only sets a flag, and the render runs once more after the current pass (at most 3 passes).
  // Phone values are taken over before the pass, so what they save is already shown by it.
  let rendering = false, rerender = false;
  function renderAll() {
    if (PEEK) { phoneApply(); ensureFixed(todayStr()); reportWidget(); return; } // nobody sees the page, only the numbers count
    if (rendering) { rerender = true; return; }
    rendering = true;
    try {
      reportToday(); phoneApply();
      for (let pass = 0; pass < 3; pass++) {
        rerender = false;
        updateSyncBtn(); syncRemDay(); renderTop();
        if (hasProfile) { renderDay(); renderWeek(); renderHistory(); renderInsights(); renderExpChart(); renderDaily(); renderPlan(); }
        if (!rerender) break;
      }
      reportWidget();
    } finally { rendering = false; }
  }
  // for data that arrives from the store (snapshots of profile, days, plans come one after the other): one render for all of them
  let renderSoonT = 0;
  function renderSoon() { if (renderSoonT) return; renderSoonT = setTimeout(() => { renderSoonT = 0; renderAll(); }, 0); }

