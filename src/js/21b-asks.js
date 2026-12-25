  // ---- requests of the week (Woche tab): wishes to Claude with status and reply, notes and questions of the check ----
  // day.wishes = [{ id, text, at, status: "open" | "done" | "ask", reply?, answer?, answerAt? }]; Claude sets status and reply at the sync
  const WISH_STATE = { open: "wartet auf Abgleich", done: "erledigt", ask: "Rückfrage von Claude" };
  function addWish(text) {
    text = text.trim().slice(0, 600); if (!text) return false;
    const t = todayStr();
    saveDay(t, (d) => { d.wishes = [...(d.wishes || []), { id: uid(), text, at: new Date().toISOString(), status: "open" }].slice(-20); pinType(d, t); });
    return true;
  }
  function answerWish(date, id, a) {
    saveDay(date, (d) => { const w = (d.wishes || []).find((x) => x.id === id); if (w) { w.answer = a.slice(0, 300); w.answerAt = new Date().toISOString(); w.status = "open"; } });
    normalNow();
  }
  function wishHtml(w, date) {
    const ask = w.status === "ask";
    return `<div class="qa${ask ? " open" : ""}" data-wish="${esc(w.id)}" data-date="${date}"><div class="small label">Dein Wunsch · ${WD[weekday(date)]} ${dm(date)} · ${normalMode() && w.status === "open" ? "Claude arbeitet daran" : WISH_STATE[w.status] || WISH_STATE.open}</div>`
      + `<div>${esc(w.text)}</div>`
      + (w.reply ? `<div class="qaq"><b>Claude:</b> ${esc(w.reply)}</div>` : "")
      + (w.answer && !ask ? `<div class="muted">Deine Antwort: „${esc(w.answer)}“${w.status === "open" && !normalMode() ? ", wird beim nächsten Abgleich bearbeitet" : ""}.</div>` : "")
      + (ask ? `<div class="qarow"><input type="text" class="qain" maxlength="300" placeholder="Deine Antwort"><button class="btn" type="button" data-wa="send" style="padding:4px 10px;font-size:13px">Antworten</button></div>` : "")
      + `</div>`;
  }
  function renderWeekAsks() {
    const el = $("weekAsks"); if (!el) return;
    if (el.contains(document.activeElement) && document.activeElement.classList.contains("qain")) return; // typing an answer
    const items = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(curWeek, i), d = dayDoc(date);
      (d.meals || []).forEach((m) => { if (qaShown(m.qa)) items.push({ date, m, open: qaOpen(m.qa) }); });
      (d.wishes || []).forEach((w) => items.push({ date, w, open: w.status === "ask" }));
    }
    const wrap = $("weekAsksWrap"); wrap.hidden = !items.length;
    if (!items.length) { el.innerHTML = ""; return; }
    const open = items.filter((x) => x.open).length, wait = items.filter((x) => x.w && x.w.status === "open").length;
    const keep = el.querySelector("details"), wasOpen = keep ? keep.open : open > 0;
    el.innerHTML = `<details class="panel qalist"${wasOpen ? " open" : ""}><summary>${open ? `<span class="pill warn">${open === 1 ? "1 Rückfrage" : open + " Rückfragen"} offen</span> ` : ""}${items.length} ${items.length === 1 ? "Eintrag" : "Einträge"}${wait ? `, ${wait} ${normalMode() ? "in Arbeit" : "warten auf den Abgleich"}` : ""}</summary>`
      + items.map((x, i) => x.w ? wishHtml(x.w, x.date)
        : `<div class="qa${x.open ? " open" : ""}" data-i="${i}"><button class="linkbtn small" type="button" data-day="${x.date}">${WD[weekday(x.date)]} ${dm(x.date)} · ${esc(x.m.label)} ›</button>${qaInner(x.m, x.date)}</div>`).join("") + `</details>`;
    el.querySelectorAll(".qa[data-i]").forEach((box) => { const x = items[+box.dataset.i]; qaWire(box, x.date, x.m.id); });
    el.querySelectorAll(".qa[data-wish]").forEach((box) => {
      const b = box.querySelector('[data-wa="send"]'); if (!b) return;
      const inp = box.querySelector(".qain"), go = () => { const a = inp.value.trim(); if (!a) { inp.focus(); return; } answerWish(box.dataset.date, box.dataset.wish, a); renderWeekAsks(); };
      b.onclick = go; inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
    });
    el.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { curDay = b.dataset.day; endEdit(); location.hash = "#heute"; renderDay(); });
  }
  // the wish field in Heute (answered at the sync, in normal mode right away by the app itself)
  function renderWishBox() {
    const box = $("wishBox"); box.hidden = !(requestMode() || normalMode());
  }
  $("wishSend").onclick = () => {
    const t = $("wishText").value.trim();
    if (!t) { setStatus("wishStatus", "Schreib zuerst, was Claude ändern soll.", true); return; }
    if (!addWish(t)) return;
    $("wishText").value = ""; setStatus("wishStatus", normalMode() ? "Claude kümmert sich darum. Die Rückmeldung steht gleich im Woche-Tab unter „Anfragen“." : "An Claude geschickt. Die Rückmeldung steht im Woche-Tab unter „Anfragen“, sobald der Abgleich durch ist.");
    renderWeekAsks(); normalNow();
  };
