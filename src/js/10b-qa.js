  // an entry that still waits for Claude can get an addition: it is appended to the request (e.g. "no sugar in the quark")
  let pendAdd = null;
  function pendAddBox(m, date) {
    const box = document.createElement("div"); box.className = "qa open";
    box.innerHTML = `<div class="small label">Ergänzung für Claude</div><div class="small muted">Der Eintrag wartet noch auf die Schätzung. Was Claude noch wissen soll, wird an deine Beschreibung angehängt.</div>`
      + `<textarea rows="2" maxlength="300" placeholder="z. B. nur pürierte Erdbeeren, kein Zucker im Topfen"></textarea><div class="btnrow"><button class="btn" type="button" style="padding:4px 10px;font-size:13px">Ergänzen</button></div>`;
    const ta = box.querySelector("textarea"); ta.onclick = (e) => e.stopPropagation();
    box.querySelector("button").onclick = (e) => {
      e.stopPropagation(); const t = ta.value.trim(); if (!t) { ta.focus(); return; }
      saveDay(date, (d) => { const mm = (d.meals || []).find((x) => x.id === m.id); if (mm && mm.pending) { mm.request = ((mm.request ? mm.request + " | " : "") + "Ergänzung: " + t).slice(0, 900); mm.reqAt = new Date().toISOString(); } });
      pendAdd = null; renderDay();
    };
    return box;
  }
  // ---- notes and questions from Claude's check of the entries: meal.qa = { note, q?, at, answer?, answerAt?, hidden? } ----
  // Claude writes qa (and a new meal.at) after checking an entry; an answer goes back with the next sync, Claude then replaces qa
  const qaOpen = (qa) => !!(qa && qa.q && !qa.answer);
  const qaShown = (qa) => !!(qa && (qa.note || qa.q) && (!qa.hidden || qaOpen(qa)));
  function qaInner(m, date) {
    const qa = m.qa;
    return (qa.note ? `<div>${esc(qa.note)}</div>` : "")
      + (qa.q ? `<div class="qaq"><b>Rückfrage:</b> ${esc(qa.q)}</div>` : "")
      + (qaOpen(qa) ? `<div class="qarow"><input type="text" class="qain" maxlength="300" placeholder="Deine Antwort, z. B. eher 55 g"><button class="btn" type="button" data-qa="send" style="padding:4px 10px;font-size:13px">Antworten</button></div>`
        : qa.answer ? `<div class="muted">Deine Antwort: „${esc(qa.answer)}“, ${normalMode() ? "Claude prüft sie gerade" : "wird beim nächsten Abgleich geprüft"}.</div>` : "")
      + (!qaOpen(qa) && !qa.answer ? `<button class="x qax" type="button" data-qa="hide" aria-label="Anmerkung ausblenden">×</button>` : "");
  }
  function qaWire(box, date, id) {
    box.querySelectorAll("[data-qa]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      if (b.dataset.qa === "hide") { saveDay(date, (d) => { const mm = (d.meals || []).find((x) => x.id === id); if (mm && mm.qa) mm.qa.hidden = true; }); renderDay(); return; }
      const inp = box.querySelector(".qain"), a = inp.value.trim();
      if (!a) { inp.focus(); return; }
      saveDay(date, (d) => { const mm = (d.meals || []).find((x) => x.id === id); if (mm && mm.qa) { mm.qa.answer = a.slice(0, 300); mm.qa.answerAt = new Date().toISOString(); } });
      renderDay(); normalNow();
    });
    const inp = box.querySelector(".qain"); if (inp) inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); box.querySelector('[data-qa="send"]').click(); } };
  }
  // under the entry in Heute
  function qaBox(m, date) {
    if (!qaShown(m.qa)) return null;
    const box = document.createElement("div"); box.className = "qa" + (qaOpen(m.qa) ? " open" : "");
    box.innerHTML = `<div class="small label">Geprüft von Claude</div>` + qaInner(m, date);
    qaWire(box, date, m.id); return box;
  }
  // Heute: only a line when something is open (question of the check, question about a wish); the list itself is in the week tab
  function renderQaList() {
    const el = $("qaList"), t = todayStr(); let first = null, n = 0;
    for (let i = 0; i < 14; i++) {
      const date = addDays(t, -i), d = dayDoc(date);
      const c = (d.meals || []).filter((m) => qaOpen(m.qa)).length + (d.wishes || []).filter((w) => w.status === "ask").length;
      if (c) { n += c; if (!first) first = date; }
    }
    el.hidden = !n;
    el.innerHTML = n ? `<button class="linkbtn small" type="button" style="margin-top:6px"><span class="pill warn">${n === 1 ? "1 Rückfrage" : n + " Rückfragen"} offen</span> ansehen und antworten ›</button>` : "";
    if (n) el.querySelector("button").onclick = () => { curWeek = wkStart(first); location.hash = "#woche"; renderWeek(); };
  }
