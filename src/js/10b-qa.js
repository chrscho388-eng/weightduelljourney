  // ---- notes and questions from Claude's check of the entries: meal.qa = { note, q?, at, answer?, answerAt?, hidden? } ----
  // Claude writes qa (and a new meal.at) after checking an entry; an answer goes back with the next sync, Claude then replaces qa
  const qaOpen = (qa) => !!(qa && qa.q && !qa.answer);
  const qaShown = (qa) => !!(qa && (qa.note || qa.q) && (!qa.hidden || qaOpen(qa)));
  function qaInner(m, date) {
    const qa = m.qa;
    return (qa.note ? `<div>${esc(qa.note)}</div>` : "")
      + (qa.q ? `<div class="qaq"><b>Rückfrage:</b> ${esc(qa.q)}</div>` : "")
      + (qaOpen(qa) ? `<div class="qarow"><input type="text" class="qain" maxlength="300" placeholder="Deine Antwort, z. B. eher 55 g"><button class="btn" type="button" data-qa="send" style="padding:4px 10px;font-size:13px">Antworten</button></div>`
        : qa.answer ? `<div class="muted">Deine Antwort: „${esc(qa.answer)}“, wird beim nächsten Abgleich geprüft.</div>` : "")
      + (!qaOpen(qa) && !qa.answer ? `<button class="x qax" type="button" data-qa="hide" aria-label="Anmerkung ausblenden">×</button>` : "");
  }
  function qaWire(box, date, id) {
    box.querySelectorAll("[data-qa]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      if (b.dataset.qa === "hide") { saveDay(date, (d) => { const mm = (d.meals || []).find((x) => x.id === id); if (mm && mm.qa) mm.qa.hidden = true; }); renderDay(); return; }
      const inp = box.querySelector(".qain"), a = inp.value.trim();
      if (!a) { inp.focus(); return; }
      saveDay(date, (d) => { const mm = (d.meals || []).find((x) => x.id === id); if (mm && mm.qa) { mm.qa.answer = a.slice(0, 300); mm.qa.answerAt = new Date().toISOString(); } });
      renderDay();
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
  // overview at the top of Heute: open questions and notes of the last 14 days, each with a jump to its day
  function renderQaList() {
    const el = $("qaList"), t = todayStr(), items = [];
    for (let i = 0; i < 14; i++) { const date = addDays(t, -i); (dayDoc(date).meals || []).forEach((m) => { if (qaShown(m.qa)) items.push({ date, m }); }); }
    const open = items.filter((x) => qaOpen(x.m.qa)).length;
    el.hidden = !items.length; if (!items.length) { el.innerHTML = ""; return; }
    const keep = el.querySelector("details"), wasOpen = keep ? keep.open : open > 0;
    if (keep && keep.contains(document.activeElement) && document.activeElement.classList.contains("qain")) return; // typing an answer
    items.sort((a, b) => qaOpen(b.m.qa) - qaOpen(a.m.qa));
    el.innerHTML = `<details class="panel qalist"${wasOpen ? " open" : ""}><summary>${open ? `<span class="pill warn">${open === 1 ? "1 Rückfrage" : open + " Rückfragen"} offen</span> ` : ""}Anmerkungen der Prüfung (${items.length})</summary>`
      + items.map((x, i) => `<div class="qa${qaOpen(x.m.qa) ? " open" : ""}" data-i="${i}"><button class="linkbtn small" type="button" data-day="${x.date}">${WD[weekday(x.date)]} ${dm(x.date)} · ${esc(x.m.label)} ›</button>${qaInner(x.m, x.date)}</div>`).join("") + `</details>`;
    el.querySelectorAll(".qa").forEach((box) => { const x = items[+box.dataset.i]; qaWire(box, x.date, x.m.id); });
    el.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { curDay = b.dataset.day; endEdit(); renderDay(); });
  }
