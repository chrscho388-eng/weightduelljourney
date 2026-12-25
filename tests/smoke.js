// Smoke test for the page bundled into the APK: it must load, render and switch tabs without script errors.
// Usage: node tests/smoke.js <path to html>
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const file = path.resolve(process.argv[2] || "kurs.html");
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixture.json"), "utf8"));
const fails = [];
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) fails.push(msg); };


const quick = process.argv.includes("--quick");
const groups = [
  ["G-render-buendeln", async ({ pg, check }) => {
    // several saves while starting (phone steps for 3 days) must not trigger a full render each: a nested render per save used to give 9 renders, now 2
    await pg.addInitScript(() => { window.WeightplanAndroid = { getVersion: () => "3.99", phoneSteps: () => JSON.stringify({ "2026-11-01": 4321, "2026-11-02": 5555, "2026-11-03": 6000 }), phoneRefresh: () => {}, phoneSetup: () => {}, phoneLog: () => "[]", saveFile: () => "", checkUpdate: () => {}, setReminders: () => {}, dayState: () => {} };
      document.addEventListener("DOMContentLoaded", () => { window.__n = 0; new MutationObserver((m) => { window.__n += m.length; }).observe(document.getElementById("weekName"), { childList: true, characterData: true, subtree: true }); }); });
    await pg.reload(); await pg.waitForTimeout(1500);
    const n = await pg.evaluate(() => window.__n), d3 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-03")));
    check(d3.phoneSteps === 6000 && n >= 1 && n <= 4, "phone steps for several days are taken over with few renders (" + n + ")");
  }],
  ["A-basis-plan", async ({ pg, errors, openSettings, check }) => {
    check(!/lädt/.test(await pg.textContent("#topMeta")), "header shows weight, not 'lädt'");
    check((await pg.textContent("#dayName")).includes("04.11."), "today view shows the date");
    const tabTops = await pg.$$eval("nav.tabs a", (e) => e.map((x) => Math.round(x.getBoundingClientRect().top)));
    check(tabTops.length === 6 && new Set(tabTops).size === 1, "all six tabs sit in one row");
  for (const t of ["woche", "verlauf", "plan", "profil", "heute"]) {
    await pg.click(`nav.tabs a[data-tab=${t}]`); await pg.waitForTimeout(150);
    check(await pg.$eval("#view-" + t, (e) => !e.hidden), "tab " + t + " opens");
  }
  // weekly review: hidden while the week runs (fixture date is a Wednesday), shown for the past week
  await pg.click("nav.tabs a[data-tab=woche]"); await pg.waitForTimeout(150);
  check(await pg.$eval("#weekReviewWrap", (e) => e.hidden), "weekly review hidden for the running week");
  await pg.click("#prevWeek"); await pg.waitForTimeout(200);
  const rv = await pg.$eval("#weekReviewWrap", (e) => e.hidden ? "" : e.textContent);
  check(/Wochenrückblick/.test(rv) && /Bilanz/.test(rv) && /Empfehlung/.test(rv), "weekly review shown for the past week");
  await pg.click("#nextWeek"); await pg.waitForTimeout(200);
  // projection: finished days (before the fixture's today 04.11.) give the average, all other days get it
  const pj = await pg.evaluate(() => {
    const num = (t) => { const m = t.replace(/\./g, "").replace(",", ".").match(/([+−-]?)(\d+(?:\.\d+)?)/); return m ? (m[1] === "−" || m[1] === "-" ? -1 : 1) * Number(m[2]) : NaN; };
    const rows = [...document.querySelectorAll("#weekTable button.dayrow:not(.empty)")].map((b) => ({ date: b.dataset.date, bal: num(b.querySelector(".dbal").textContent) }));
    const done = rows.filter((r) => r.date < "2026-11-04"), base = done.length ? done : rows;
    const avg = base.reduce((a, r) => a + r.bal, 0) / base.length;
    const perKg = num(document.querySelector("#weekSum").textContent.match(/Summe \/ ([\d.]+) kcal pro kg/)[1]);
    const box = document.getElementById("weekProj");
    return { want: (base.reduce((a, r) => a + r.bal, 0) + avg * (7 - base.length)) / perKg, got: box ? num(box.querySelector(".num").textContent) : NaN, sub: box ? box.textContent : "", rest: 7 - base.length };
  });
  const sumTxt = await pg.textContent("#weekSum"), liveRow = await pg.$eval('#weekTable button[data-date="2026-11-04"]', (b) => b.querySelector(".dbal").textContent).catch(() => "");
  check(liveRow === "läuft", "today's row in the week shows 'läuft' instead of a balance");
  const doneSum = await pg.$$eval("#weekTable button.dayrow:not(.empty):not(.live) .dbal", (e) => e.reduce((a, x) => a + (x.textContent.includes("−") ? -1 : 1) * Number(x.textContent.replace(/\D/g, "")), 0));
  check(sumTxt.replace(/\D/g, "").startsWith(String(Math.abs(Math.round(doneSum / 5) * 5))), "week sum counts only finished days (" + doneSum + ")");
  check(Math.abs(pj.want - pj.got) < 0.06 && pj.sub.includes(pj.rest + " Resttage"), `week projection uses the average of finished days (want ${pj.want.toFixed(2)}, got ${pj.got}, ${pj.rest} rest days)`);
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  // burn split: base plus steps make the total
  const bs = await pg.$eval("#balanceRow", (e) => { const v = {}; const c = [...e.children]; for (let i = 0; i < c.length - 1; i += 2) v[c[i].textContent] = Number(c[i + 1].textContent.replace(/\D/g, "")); return v; });
  check(bs.Grundverbrauch > 0 && bs["Durch Schritte"] >= 0 && bs.Grundverbrauch + bs["Durch Schritte"] === bs["Verbrauch gesamt"], "today splits the burn into base and steps (" + JSON.stringify(bs) + ")");
  // quick pickers
  await pg.click("#dayName"); await pg.waitForTimeout(100);
  check((await pg.$$("#dayPicker button")).length >= 7, "day picker lists the days of the week");
  await pg.click("#dayPicker button >> nth=0"); await pg.waitForTimeout(200);
  check((await pg.textContent("#dayName")).includes("03.11.") && await pg.$eval("#dayPicker", (e) => e.hidden), "day picker jumps to the weigh day (week start)");
  await pg.click("#dayName"); await pg.click("#dayPicker button >> nth=1"); await pg.waitForTimeout(200);
  await pg.click("nav.tabs a[data-tab=woche]"); await pg.waitForTimeout(150);
  await pg.click("#weekName"); await pg.waitForTimeout(100);
  const wk = await pg.$$eval("#weekPicker button", (e) => e.map((x) => x.textContent));
  check(wk.length >= 2, "week picker lists past weeks (" + wk.length + ")");
  await pg.click("#weekPicker button >> nth=1"); await pg.waitForTimeout(150);
  check((await pg.textContent("#weekName")).includes("27.10.–02.11."), "week picker opens the chosen week");
  await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(150);
  await pg.click("#planName"); await pg.waitForTimeout(100);
  check((await pg.$$("#planPicker button")).length >= 1, "plan picker lists weeks");
  await pg.click("#planName"); await pg.waitForTimeout(100);
  // recipe ingredients for 1 or 2 people
  await pg.evaluate(() => document.querySelectorAll("#plan details.recipe, details.recipe").forEach((d) => d.open = true));
  const rec = pg.locator("details.recipe", { hasText: "Hähnchenbrust" }).first();
  await rec.locator("[data-pp='2']").click(); await pg.waitForTimeout(100);
  const r2 = await rec.innerText();
  check(/500 g Hähnchenbrust/.test(r2) && /160 g Reis/.test(r2) && /2 Prise/.test(r2) && !/\b250 g Hähnchenbrust/.test(r2), "recipe shows amounts for two people");
  await rec.locator("[data-pp='1']").click(); await pg.waitForTimeout(100);
  check(/250 g Hähnchenbrust/.test(await rec.innerText()), "recipe switches back to one person");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  check(/Wochenrückblick/.test(await pg.textContent("#featuresBox")), "profile has the feature list");
  const wg = await pg.textContent("#weekGoal");
  check(!(await pg.$eval("#weekGoal", (e) => e.hidden)) && /Heute nötig/.test(wg) && /Soll pro Tag/.test(wg) && /Defizit|Überschuss/.test(wg), "week goal box shows steps and deficit needed today");
  const today0 = await pg.$$eval("#mealList .mname", (e) => e.map((x) => x.textContent));
  check(today0.includes("Frühstück vorhanden") && today0.includes("Cappuccino"), "auto coffee keeps existing meals");
  // office days use the smaller office cappuccino
  await pg.click("#prevDay"); await pg.waitForTimeout(400);
  const d3 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-03")));
  const cof = d3.meals.find((m) => m.id === "coffee");
  check(cof && cof.kcal === 143 && cof.protein === 8 && cof.label === "3× Cappuccino (Firma)", "office coffee uses its own size");
  await pg.click("#nextDay"); await pg.waitForTimeout(200);
  // weight field only on the weigh day (Tuesday) or on request
  const hid = (sel) => pg.$eval(sel, (e) => e.hidden);
  await pg.click("#prevDay"); await pg.waitForTimeout(200);
  check(!(await hid("#weightField")) && await hid("#weightShow"), "weight field shown on Tuesday");
  await pg.click("#nextDay"); await pg.waitForTimeout(200);
  check(await hid("#weightField") && !(await hid("#weightShow")), "weight field hidden on other days");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.click("#weightShow"); await pg.waitForTimeout(100);
  check(!(await hid("#weightField")), "weight field can be opened on other days");
  // body weight keeps two decimals
  await pg.fill("#weight", "88.95"); await pg.dispatchEvent("#weight", "change"); await pg.waitForTimeout(200);
  check((await pg.textContent("#topMeta")).includes("88,95"), "weight is saved and shown with two decimals");
  await pg.fill("#weight", ""); await pg.dispatchEvent("#weight", "change"); await pg.waitForTimeout(200);
  // manual entry
  await pg.fill("#mealText", "Testessen"); await pg.fill("#manKcal", "300"); await pg.fill("#manProt", "20");
  await pg.click("#manAdd"); await pg.waitForTimeout(200);
  check((await pg.$$eval("#mealList .mname", (e) => e.map((x) => x.textContent))).includes("Testessen"), "manual meal is added");
  check((await pg.$$("#favChips .chip")).length > 0, "favourites are shown");
  // adjust a logged meal in place: one gram amount in the label scales kcal and protein
  await pg.fill("#mealText", "Eiweißshake (100 g Whey)"); await pg.fill("#manKcal", "380"); await pg.fill("#manProt", "77"); await pg.click("#manAdd"); await pg.waitForTimeout(200);
  await pg.click('#mealList .mname button:has-text("Eiweißshake")'); await pg.waitForTimeout(150);
  check(await pg.isVisible(".medit"), "tapping a meal opens the editor");
  await pg.fill('.medit [data-me="g"]', "120"); await pg.click('.medit [data-ma="save"]'); await pg.waitForTimeout(250);
  const shk = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04"))).meals.find((m) => /Eiweißshake/.test(m.label));
  check(shk && shk.label === "Eiweißshake (120 g Whey)" && shk.kcal === 456 && shk.protein === 92 && !(await pg.$(".medit")), "amount change scales the entry (" + (shk && shk.label + " " + shk.kcal + "/" + shk.protein) + ")");
  // favourite chip: logged and the hint says it can be adjusted
  await pg.click('#favChips .chip:has-text("Skyr mit Beeren")'); await pg.waitForTimeout(200);
  check(/anzupassen/.test(await pg.textContent("#favHint")), "favourite logged with an adjust hint");
  await pg.click('#mealList .mname button:has-text("Skyr mit Beeren")'); await pg.waitForTimeout(150);
  await pg.fill('.medit [data-me="pct"]', "150"); await pg.click('.medit [data-ma="save"]'); await pg.waitForTimeout(250);
  const sky = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04"))).meals.find((m) => m.label === "Skyr mit Beeren");
  check(sky && sky.kcal === 315 && sky.protein === 42, "portion percent scales a favourite");
  // plan chip fills the form first, logging happens on "Eintragen"
  const chip = await pg.$('#planChips .chip:has-text("Reispfanne")');
  await chip.click(); await pg.waitForTimeout(150);
  const listed = () => pg.$$eval("#mealList .mname", (e) => e.map((x) => x.textContent).join("|"));
  check((await pg.inputValue("#mealText")).startsWith("Reispfanne") && (await pg.inputValue("#manKcal")) === "800" && !/Reispfanne/.test(await listed()), "plan chip fills the form instead of logging");
  await pg.fill("#manKcal", "700"); await pg.click("#manAdd"); await pg.waitForTimeout(200);
  const d0 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  const rp = d0.meals.find((m) => m.label.startsWith("Reispfanne"));
  check(rp && rp.kcal === 700 && rp.fromPlan === "Reispfanne" && (await pg.inputValue("#mealText")) === "", "adjusted plan meal logged and marked as taken");
  // history
  await pg.click("nav.tabs a[data-tab=verlauf]"); await pg.waitForTimeout(150);
  check((await pg.textContent("#insight")).includes("Prognose"), "overview shows the forecast");
  check((await pg.$$("#chart polyline")).length > 0, "weight chart is drawn");
  const xl = async () => (await pg.$$eval("#chart text", (e) => e.map((x) => x.textContent))).join("|");
  const labelsStart = await xl();
  for (const r of ["14", "30", "goal", "start"]) {
    await pg.click(`#rangeChips [data-range="${r}"]`); await pg.waitForTimeout(150);
    check((await pg.$$("#chart polyline")).length > 0 && await pg.$eval(`#rangeChips [data-range="${r}"]`, (e) => e.classList.contains("on")), "range " + r + ": weight chart drawn, chip marked");
    if (r === "14") check((await xl()) !== labelsStart, "14 days zooms the weight chart (axis changes)");
  }
  check(!(await pg.$$eval("#allWeeks tr.weekrow", (e) => e.some((x) => /^W0/.test(x.textContent)))), "weeks table lists no week before the start");
  check((await pg.$$("#chSteps path")).length >= 2 && (await pg.$$("#chSteps line[stroke-dasharray='2 4']")).length > 0, "steps chart draws bars and goals");
  check(/Schritte, davon/.test(await pg.textContent("#readSteps")), "steps readout shown");
  // day line: tap sets it in all history charts, holding and dragging moves it, tapping the same day removes it, leaving the tab clears it
  await pg.click('#rangeChips [data-range="14"]'); await pg.waitForTimeout(150);
  await pg.$eval("#chEnergy", (e) => e.scrollIntoView({ block: "center" }));
  const eb = await pg.$eval("#chEnergy", (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const at = (f) => [eb.x + eb.w * f, eb.y + eb.h * 0.5];
  await pg.mouse.click(...at(0.9)); await pg.waitForTimeout(150);
  const cur = async () => pg.$$eval("svg.chart", (s) => s.map((x) => { const g = x.querySelector("g.cur"); return g ? x.id + ":" + g.textContent : null; }).filter(Boolean));
  const c1 = await cur(), d1 = (c1.find((x) => x.startsWith("chEnergy:")) || "").slice(9, 22);
  check(c1.length >= 5 && /chEnergy:[^|]*Aufnahme/.test(c1.join("|")) && /chEnergy:[^|]*Verbrauch/.test(c1.join("|")) && /chart:.*Gewogen/.test(c1.join("|")), "tap shows the day line with values in all history charts (" + c1.length + ")");
  check(/^\S+ \d\d\.\d\d\./.test(await pg.textContent("#readEnergy")) && !(await pg.textContent("#readEnergy")).startsWith("Schnitt"), "readout follows the day line");
  await pg.mouse.move(...at(0.9)); await pg.mouse.down(); await pg.waitForTimeout(450); await pg.mouse.move(...at(0.55), { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(150); // 3.102: hold first, a plain drag moves the time range
  const d2 = ((await cur()).find((x) => x.startsWith("chEnergy:")) || "").slice(9, 22);
  check(d2 && d2 !== d1 && await pg.$eval('#rangeChips [data-range="14"]', (e) => e.classList.contains("on")), `holding and dragging moves the day line (${d1} → ${d2})`);
  await pg.mouse.click(...at(0.55)); await pg.waitForTimeout(150);
  check((await cur()).length === 0 && (await pg.textContent("#readEnergy")).startsWith("Schnitt"), "tapping the same day removes the line");
  await pg.mouse.click(...at(0.3)); await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150); await pg.click("nav.tabs a[data-tab=verlauf]"); await pg.waitForTimeout(150);
  check((await cur()).length === 0, "changing the tab removes the line");
  // nothing sticks out: all labels inside the charts, the weight chart's curves stay inside its height, in every range
  for (const rg of ["14", "30", "goal", "start"]) {
    await pg.click(`#rangeChips [data-range="${rg}"]`); await pg.waitForTimeout(150);
    const out = await pg.$$eval("svg.chart", (svgs) => svgs.flatMap((sv) => { const vb = sv.viewBox.baseVal; return [...sv.querySelectorAll("text")].map((t) => { const b = t.getBBox(); return b.width && (b.x < -1 || b.x + b.width > vb.width + 1) ? sv.id + ":" + t.textContent : null; }).filter(Boolean); }));
    const ys = await pg.$$eval("#chart polyline", (ps) => ps.flatMap((p) => p.getAttribute("points").split(" ").map((q) => [Number(q.split(",")[0]), Number(q.split(",")[1])])));
    const inX = ys.filter(([x]) => x >= 40 && x <= 590);
    check(!out.length && inX.every(([, y]) => y >= 10 && y <= 270), `range ${rg}: no label or curve cut off (${out.slice(0, 3).join(", ")})`);
  }
  await pg.click('#rangeChips [data-range="start"]'); await pg.waitForTimeout(150);
  // 3.102: the goal line ends at the right edge shortly after today (no future goals, no labels after tomorrow)
  { const last = (await xl()).match(/\d\d\.\d\d\./g).pop(); check(last.slice(3, 5) !== "12" && (last.slice(3, 5) < "11" || last.slice(0, 2) <= "05"), "since start: the axis ends shortly after today (" + last + ")"); }
  // free view: dragging moves all charts together, two fingers zoom, the chips reset it
  { const lab = async (id) => (await pg.$$eval(id + " text", (e) => e.map((x) => x.textContent).filter((t) => /^\d\d\.\d\d\.$/.test(t)))).join("|");
    const on = async () => pg.$$eval("#rangeChips .on", (e) => e.length);
    await pg.click('#rangeChips [data-range="14"]'); await pg.waitForTimeout(150);
    const w0 = await lab("#chart"), s0 = await lab("#chSteps");
    await pg.$eval("#chart", (e) => e.scrollIntoView({ block: "center" }));
    const cb = await pg.$eval("#chart", (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }), cy = cb.y + cb.h / 2;
    await pg.mouse.move(cb.x + cb.w * 0.8, cy); await pg.mouse.down(); await pg.mouse.move(cb.x + cb.w * 0.4, cy, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(150);
    check((await lab("#chart")) !== w0 && (await lab("#chSteps")) !== s0 && (await on()) === 0 && (await cur()).length === 0, "dragging moves the time range of all charts, no chip marked, no day line");
    await pg.click('#rangeChips [data-range="14"]'); await pg.waitForTimeout(150);
    check((await lab("#chart")) === w0 && (await lab("#chSteps")) === s0 && (await on()) === 1, "the marked chip resets the free view");
    // two fingers, sent as pointer events (the mouse has only one)
    const pinch = async (from, to) => { await pg.$eval("#chart", (svg, [from, to]) => { const r = svg.getBoundingClientRect(), y = r.top + r.height / 2, m = r.left + r.width / 2;
      const ev = (type, id, x) => svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: y, bubbles: true }));
      ev("pointerdown", 11, m - from); ev("pointerdown", 12, m + from); ev("pointermove", 11, m - to); ev("pointermove", 12, m + to); ev("pointerup", 11, m - to); ev("pointerup", 12, m + to); }, [from, to]); await pg.waitForTimeout(150); };
    const span = async () => pg.evaluate(() => { const t = [...document.querySelectorAll("#chart text")].filter((x) => /^\d\d\.\d\d\.$/.test(x.textContent)); const d = (x) => { const [a, b] = x.textContent.split(".").map(Number); return Date.UTC(2026, b - 1, a) / 864e5; }; return (d(t[1]) - d(t[0])) / (t[1].getAttribute("x") - t[0].getAttribute("x")) * 538; });
    const n0 = await span(); await pinch(40, 60); const n1 = await span(); await pinch(20, 150); const n2 = await span();
    check(n1 < n0 && n2 >= 6 && n2 < 8.5, "two fingers apart zoom in, down to 7 days (" + [n0, n1, n2].map((x) => x.toFixed(1)).join(" → ") + ")");
    await pinch(150, 20); await pinch(150, 20); await pinch(150, 20);
    check((await pg.$$("#chart polyline")).length > 0 && /Mär/.test(await xl()), "two fingers together zoom out to the last goal");
    await pg.reload(); await pg.waitForTimeout(900); await pg.click("nav.tabs a[data-tab=verlauf]"); await pg.waitForTimeout(150);
    check((await on()) === 1 && (await lab("#chart")) === w0, "the free view is not stored, the last chip is");
    await pg.click('#rangeChips [data-range="start"]'); await pg.waitForTimeout(150); }
  // notes and questions from Claude's check: Heute shows only a hint, the list with the answer field is in the week tab
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  check((await pg.textContent("#qaList")).includes("1 Rückfrage offen") && !(await pg.textContent("#qaList")).includes("Waren es"), "Heute shows only a hint for an open question");
  await pg.click("#qaList button"); await pg.waitForTimeout(250);
  check((await pg.textContent("#weekAsks")).includes("Waren es eher 55 g?"), "week tab lists the open question");
  await pg.fill("#weekAsks .qain", "eher 55 g"); await pg.click('#weekAsks [data-qa="send"]'); await pg.waitForTimeout(250);
  const qaDay = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-03")));
  const qaM = qaDay.meals.find((m) => m.id === "c");
  check(qaM.qa.answer === "eher 55 g" && qaM.at > "2026-11-03T20:00:00.000Z" && !(await pg.textContent("#weekAsks")).includes("Rückfrage offen") && !(await pg.textContent("#weekAsks")).includes("Rückfragen offen"), "answer saved with a new meal stamp, question no longer open");
  await pg.click('#weekAsks [data-day="2026-11-03"]'); await pg.waitForTimeout(150);
  check((await pg.textContent("#mealList")).includes("Deine Antwort: „eher 55 g“") && !(await pg.isVisible("#qaList")), "note shown under the entry, no overview on Heute");
  await pg.click("#nextDay"); await pg.waitForTimeout(150);
  // a profile save (favourite star) must not throw the page back to the top; only a tab change does
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.evaluate(() => scrollTo(0, 700)); await pg.waitForTimeout(100);
  const sy0 = await pg.evaluate(() => Math.round(scrollY));
  await pg.click("#mealList .star >> nth=1"); await pg.waitForTimeout(300);
  check(sy0 > 0 && (await pg.evaluate(() => Math.round(scrollY))) === sy0, "a profile save keeps the scroll position");
  await pg.click("#mealList .star >> nth=1"); await pg.waitForTimeout(200);
  await pg.click("nav.tabs a[data-tab=woche]"); await pg.waitForTimeout(150);
  check((await pg.evaluate(() => Math.round(scrollY))) === 0, "a tab change scrolls to the top");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  // plan + shopping list
  await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(150);
  check((await pg.textContent("#planBody")).includes("Reispfanne"), "plan shows meals");
  // plan days: only today open by default; other days can be opened; every visit of the tab starts again with only today open
  const openDays = await pg.$$eval("details.planday", (e) => e.map((x) => [x.dataset.date, x.open]));
  check(openDays.length > 1 && openDays.every(([d, o]) => o === (d === "2026-11-04")), "only today's plan day is open");
  await pg.click('details.planday[data-date="2026-11-04"] > summary'); await pg.click('details.planday[data-date="2026-11-05"] > summary'); await pg.waitForTimeout(100);
  check(await pg.$eval('details.planday[data-date="2026-11-05"]', (x) => x.open), "other plan days can be opened");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(150);
  const reopened = await pg.$$eval("details.planday", (e) => e.map((x) => [x.dataset.date, x.open]));
  check(reopened.every(([d, o]) => o === (d === "2026-11-04")), "tab switch resets the plan to only today open");
  await pg.click("#shopBox summary"); await pg.waitForTimeout(150);
  const shop = await pg.textContent("#shopBox");
  check(/Hähnchenbrust/.test(shop) && /500 g/.test(shop), "shopping list doubles cooked dish");
  check(/Wahrscheinlich schon im Haushalt/.test(shop) && /Salz/.test(shop), "pantry items listed separately");
  check(!/Schöpfer|Buffetsalat|\)/.test(shop.split("Wahrscheinlich")[0]) && /Whey/.test(shop), "shopping list skips canteen and parses brackets");
  const buy = shop.split("Wahrscheinlich")[0], have = shop.split("Wahrscheinlich")[1] || "";
  check(/Eier9 Stk\./.test(buy) && !/Eiklar/.test(buy), "egg white counts as eggs, rounded up");
  check(/Limette1 Stk\./.test(buy) && !/Limettensaft/.test(buy), "lime and lime juice merge, no juice line");
  check((buy.match(/Hähnchenbrust/g) || []).length === 1 && !/Gegrillte/.test(buy), "cooking words do not split items");
  check(!/Bohnen|Schmand/.test(buy) && /Bohnen/.test(have) && /Schmand/.test(have), "stock and leftover items go to the household box");
  check(/Reispfanne \(Mi, schon gekocht\)/.test(shop) && !/Reis\d/.test(buy), "already cooked plan meal is skipped");
  check(!/Skyr\)/.test(shop) && (shop.match(/Skyr/g) || []).length === 1, "shopping list merges bracketed items");
  check(!/Berglinsen/.test(shop) && !(await pg.$('#shopBox [data-sp="today"]')), "shopping list skips past days");
  // shopping settings (3.59)
  const fixtureShop = async () => { await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(300); return pg.textContent("#shopBox"); };
  await openSettings();
  await pg.fill("#pPantryExtra", "Skyr"); await pg.fill("#pEggG", "30"); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const shop2 = await fixtureShop(), buy2 = shop2.split("Wahrscheinlich")[0], have2 = shop2.split("Wahrscheinlich")[1] || "";
  check(!/Skyr/.test(buy2) && /Skyr/.test(have2) && /Eier10 Stk\./.test(buy2), "own pantry word and egg white factor change the shopping list");
  await openSettings();
  await pg.fill("#pPantryExtra", ""); await pg.fill("#pPantryOff", "Salz"); await pg.fill("#pEggG", ""); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const shop3 = await fixtureShop();
  check(/Salz/.test(shop3.split("Wahrscheinlich")[0]) && !/Salz/.test(shop3.split("Wahrscheinlich")[1] || ""), "a built-in word can be switched off");
  await openSettings(); await pg.fill("#pPantryOff", ""); await pg.click("#pSave2"); await pg.waitForTimeout(300); await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(300);
  // ticked items move into their own collapsible box
  const nOpen = (await pg.$$("#shopBox > details > ul li")).length;
  await pg.click("#shopBox > details > ul li input"); await pg.waitForTimeout(150);
  check((await pg.$$("#shopBox > details > ul li")).length === nOpen - 1 && (await pg.$$("#shopBox details.donebox li")).length === 1, "ticked item moves to the 'Abgehakt' box");
  check(/Abgehakt · 1/.test(await pg.textContent("#shopBox details.donebox summary")) && !(await pg.$eval("#shopBox details.donebox", (e) => e.open)), "'Abgehakt' box is collapsed and counts");
  await pg.click("#shopBox details.donebox summary"); await pg.click("#shopBox details.donebox li input"); await pg.waitForTimeout(150);
  check((await pg.$$("#shopBox > details > ul li")).length === nOpen && !(await pg.$("#shopBox details.donebox")), "unticking moves the item back");
  check(!(await pg.textContent("header.top")).includes("%"), "header without incline badge");
  }],
  ["C-anfragen-kantine-editor", async ({ pg, errors, openSettings, check }) => {
    await pg.fill("#mealText", "Testessen"); await pg.fill("#manKcal", "300"); await pg.fill("#manProt", "20"); await pg.click("#manAdd"); await pg.waitForTimeout(200);
  // request mode (GitHub sync, no API key): plan change goes to Claude for later
  await pg.evaluate(() => { localStorage.setItem("kurs:syncRepo", "a/b"); localStorage.setItem("kurs:syncToken", "x"); });
  await pg.reload(); await pg.waitForTimeout(800);
  // wish field: stored on today's day, listed with its state in the week tab; claude's reply and question show up there
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.click("#wishBox > summary"); await pg.fill("#wishText", "Topfencreme ohne Zucker"); await pg.click("#wishSend"); await pg.waitForTimeout(300);
  const wd = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(wd.wishes.length === 1 && wd.wishes[0].status === "open" && wd.wishes[0].text === "Topfencreme ohne Zucker" && (await pg.inputValue("#wishText")) === "", "wish stored as open on today");
  await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04", d = JSON.parse(localStorage.getItem(k)); d.wishes[0].status = "ask"; d.wishes[0].reply = "Wie viel Topfen waren es?"; d.updatedAt = "2099-01-01T00:00:00.000Z"; localStorage.setItem(k, JSON.stringify(d)); });
  await pg.reload(); await pg.waitForTimeout(800);
  check((await pg.textContent("#qaList")).includes("2 Rückfragen offen"), "open wish question and the open check question both show in the hint on Heute");
  await pg.click("#qaList button"); await pg.waitForTimeout(250);
  check((await pg.textContent("#weekAsks")).includes("Wie viel Topfen waren es?") && (await pg.textContent("#weekAsks")).includes("Rückfrage von Claude"), "week tab shows Claude's question to the wish");
  await pg.fill("#weekAsks [data-wish] .qain", "250 g"); await pg.click('#weekAsks [data-wa="send"]'); await pg.waitForTimeout(250);
  const wd2 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(wd2.wishes[0].answer === "250 g" && wd2.wishes[0].status === "open", "answer to the wish question goes back as open");
  // an entry that waits for Claude can be extended
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.fill("#mealText", "Skyr mit Beeren"); await pg.click("#sendBtn"); await pg.waitForTimeout(300);
  await pg.click('#mealList .mname button:has-text("Skyr mit Beeren")'); await pg.waitForTimeout(150);
  await pg.fill("#mealList .qa textarea", "ohne Zucker"); await pg.click("#mealList .qa .btn"); await pg.waitForTimeout(250);
  const pd = (await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")))).meals.find((m) => m.label.startsWith("Skyr mit Beeren"));
  check(pd && pd.pending && pd.request === "Skyr mit Beeren | Ergänzung: ohne Zucker", "pending entry can be extended");
  await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(150);
  check(await pg.isVisible("#planLaterBtn"), "plan change 'later' button visible without API key");
  await pg.fill("#planPrompt", "Mittwoch Pizza"); await pg.click("#planLaterBtn"); await pg.waitForTimeout(300);
  const pl = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  check(pl.planChange === "Mittwoch Pizza" && (await pg.inputValue("#planPrompt")) === "", "plan change stored and text box cleared");
  check((await pg.textContent("#planBody")).includes("Anpassung angefordert"), "requested change is shown");
  await pg.fill("#planPrompt", "Freitag Sushi"); await pg.click("#planLaterBtn"); await pg.waitForTimeout(300);
  const plm = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  check(plm.planChange === "Mittwoch Pizza | Freitag Sushi" && (await pg.textContent("#planBody")).includes("2 Anpassungen angefordert"), "second plan wish is added, not replacing the first");
  // 3.80: "Plan neu erstellen" saves the week notes and asks Claude to rebuild the plan from them
  await pg.fill("#planNotes", "Mittwoch Abendtermin, Freitag auswärts"); await pg.click("#planRebuild"); await pg.waitForTimeout(400);
  { const pr = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile"))), pn = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
    check((pr.planNotes || {})["2026-11-02"] === "Mittwoch Abendtermin, Freitag auswärts" && /\| Erstelle den Plan ab heute neu .*auf Basis der Hinweise/.test(pn.planChange), "'Plan neu erstellen' saves the notes and requests a rebuild"); }
  // standing wishes for all plans
  await pg.fill("#planRuleNew", "Kein Frühstück"); await pg.check("#rulesApply"); await pg.click("#planRulesSave"); await pg.waitForTimeout(400);
  await pg.fill("#planRuleNew", "Kein Fisch"); await pg.press("#planRuleNew", "Enter"); await pg.waitForTimeout(400);
  check((await pg.$$("#rulesList li:not(.none)")).length === 2, "standing wishes listed");
  await pg.click("#rulesList li:nth-child(2) .x"); await pg.waitForTimeout(400);
  check((await pg.$$eval("#rulesList li", (e) => e.map((x) => x.textContent))).join("|").startsWith("Kein Frühstück") && (await pg.$$("#rulesList li")).length === 1, "standing wish removed");
  const prof = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile")));
  const pl2 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  check(prof.planRules === "Kein Frühstück", "standing wishes saved in profile");
  check(/Kein Frühstück/.test(pl2.planChange || "") && /Mittwoch Pizza/.test(pl2.planChange || ""), "standing wishes queued for existing plan");
  // canteen menu: photo is stored on the plan and queued for Claude
  check(await pg.isVisible("#canteenLabel"), "canteen upload visible in request mode");
  await pg.fill("#canteenHabits", "Suppe, kleiner Salat, Dessert");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await pg.setInputFiles("#canteenInput", { name: "menu.png", mimeType: "image/png", buffer: png }); await pg.waitForTimeout(800);
  const pl3 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  const prof3 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile")));
  check(/^photo:[0-9a-f]{16}$/.test(pl3.canteenMenu || "") && /Kantinen-Menü/.test(pl3.planChange || "") && /Mittwoch Pizza/.test(pl3.planChange || ""), "canteen menu stored and queued");
  check(prof3.canteenHabits === "Suppe, kleiner Salat, Dessert" && /Suppe/.test(pl3.planChange), "canteen habits saved and sent along");
  check(await pg.isVisible("#canteenMenuBox"), "menu of the week can be viewed");
  // Strg+V: a pasted screenshot goes to the canteen menu on the Plan tab and to "Foto später" on Heute
  const pasteImg = (sel) => pg.evaluate(async (sel) => {
    const b = await (await fetch("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")).blob();
    const dt = new DataTransfer(); dt.items.add(new File([b], "shot.png", { type: "image/png" }));
    (sel ? document.querySelector(sel) : document).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
  }, sel);
  await pasteImg(null); await pg.waitForTimeout(800);
  const pl5 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  check((pl5.planChange.match(/Kantinen-Menü/g) || []).length === 2, "pasted screenshot is used as canteen menu");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  check(await pg.isVisible("#pasteHint"), "paste hint shown on Heute");
  await pasteImg("#mealText"); await pg.waitForTimeout(400);
  const dayNow = () => pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(await pg.isVisible("#attachBox") && !(await dayNow()).meals.some((m) => m.pending && m.photo), "pasted photo is attached, not sent yet");
  check((await pg.textContent("#sendBtn")) === "An Claude senden" && (await pg.$$eval("#view-heute .btnrow:has(#sendBtn) > :not([hidden])", (e) => e.length)) === 2, "one send button and one photo button without API key");
  await pg.fill("#mealText", "nur halbe Portion Pommes"); await pg.click("#sendBtn"); await pg.waitForTimeout(800);
  const d5 = await dayNow();
  check(d5.meals.some((m) => m.pending && /^photo:[0-9a-f]{16}$/.test(m.photo || "") && m.request === "nur halbe Portion Pommes") && !(await pg.isVisible("#attachBox")), "photo sent together with the edited text");
  // several photos at once (dish and nutrition label)
  await pg.setInputFiles("#photoInput", [{ name: "a.png", mimeType: "image/png", buffer: png }, { name: "b.png", mimeType: "image/png", buffer: png }]); await pg.waitForTimeout(300);
  check((await pg.$$("#attachList .thumb")).length === 2, "two photos attached");
  await pg.click("#attachList .thumb .x"); await pg.waitForTimeout(100);
  await pg.setInputFiles("#photoInput", [{ name: "d.heic", mimeType: "image/heic", buffer: Buffer.from("not an image") }]); await pg.waitForTimeout(300);
  check((await pg.$$("#attachList .thumb")).length === 1 && /nicht gelesen werden/.test(await pg.textContent("#estStatus")), "unreadable photo is reported, not attached");
  // 3.73: attached photos survive a restart, and photos the Android app hands over after a restart are attached
  await pg.waitForTimeout(500); await pg.reload(); await pg.waitForTimeout(900);
  check((await pg.$$("#attachList .thumb")).length === 1, "attached photo is kept as a draft over a restart");
  await pg.evaluate((b64) => { window.WeightplanAndroid = Object.assign(window.WeightplanAndroid || {}, { takePendingPhotos: () => JSON.stringify(["data:image/png;base64," + b64]) }); window.__wpPhotoPoll(); window.WeightplanAndroid.takePendingPhotos = () => "[]"; }, png.toString("base64"));
  await pg.waitForTimeout(200);
  check((await pg.$$("#attachList .thumb")).length === 2 && /Foto übernommen/.test(await pg.textContent("#estStatus")), "photo from a restarted Android app is attached");
  await pg.click("#attachList .thumb .x"); await pg.waitForTimeout(100);
  await pg.setInputFiles("#photoInput", [{ name: "c.png", mimeType: "image/png", buffer: png }]); await pg.waitForTimeout(300);
  await pg.fill("#mealText", "Fertiggericht, Etikett"); await pg.click("#sendBtn"); await pg.waitForTimeout(800);
  const d6 = (await dayNow()).meals.find((m) => m.request === "Fertiggericht, Etikett");
  check(d6 && d6.photos && d6.photos.length === 2 && d6.photo === d6.photos[0], "several photos sent with one request");
  // 3.81: all photos of the entry are shown, not only the first
  { const li = pg.locator('#mealList li:has(.mname button:text-is("Fertiggericht, Etikett"))');
    const su = await li.locator(".mdet:not(.mfit) summary").textContent(); await li.locator(".mdet:not(.mfit) summary").click(); await pg.waitForTimeout(100);
    check(/2 Fotos/.test(su) && (await li.locator("img.mphoto, .dbody p.small").count()) === 2, "an entry with two photos shows both (" + su + ")"); }
  // with an API key Claude reads the menu right away and proposes the office-day lunches
  let estImgs = -1;
  const maxTok = [];
  await pg.route("https://api.anthropic.com/**", (r) => { const body = r.request().postData() || ""; try { maxTok.push(JSON.parse(body).max_tokens); } catch (e) {} if (body.includes("kcal je Zutat ergänzen")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ meals: { "d0:0": { parts: [{ t: "250 g Skyr", kcal: 160, protein: 27 }] }, "d0:1": { parts: [{ t: "200 g Linsen", kcal: 700, protein: 48 }] } } }) }] }) }); if (body.includes("korrigiert")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ seen: "", items: [{ label: "Testessen ohne Soße", kcal: 515, protein: 42, parts: [{ name: "Reis", grams: 100, kcal: 350, protein: 7 }, { name: "Hähnchen", grams: 150, kcal: 165, protein: 35 }] }], note: "" }) }] }) });
    if (body.includes("Ernährungslog")) { estImgs = (body.match(/"type":"image"/g) || []).length; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ seen: "Teller und Etikett", items: [{ label: "Fertiggericht", kcal: 410, protein: 39, nutr: { fat: 14, carbs: 38, sugar: 6, fiber: 4 }, fb: "Solide Eiweißquelle, eher wenig Gemüse.", parts: [] }], note: "" }) }] }) }); } return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ summary: "Kantine eingeplant", plan: { note: "Kantine", days: [{ date: "2026-11-05", type: "Büro", meals: [{ slot: "Mittag (Kantine)", name: "Frittatensuppe, Kartoffelsalat, Topfencreme", detail: "", kcal: 750, protein: 30, cook: false }] }], swaps: [] } }) }] }) }); });
  await pg.evaluate(() => localStorage.setItem("kurs:apiKey", "sk-test")); await pg.reload(); await pg.waitForTimeout(800);
  await pg.setInputFiles("#photoInput", [{ name: "a.png", mimeType: "image/png", buffer: png }, { name: "b.png", mimeType: "image/png", buffer: png }]); await pg.waitForTimeout(300);
  await pg.click("#sendBtn"); await pg.waitForTimeout(800);
  check(estImgs === 2 && await pg.isVisible("#estPreview") && !(await pg.isVisible("#attachBox")), "direct estimate sends both photos (" + estImgs + ")");
  // 3.74: nutrients and Claude's comment are kept and shown under "Wie passt das?" with the fit to day and week
  await pg.click("#estAccept"); await pg.waitForTimeout(500);
  { const fm = (await dayNow()).meals.find((m) => m.label === "Fertiggericht");
    check(fm && fm.nutr && fm.nutr.fat === 14 && fm.nutr.fiber === 4 && /Gemüse/.test(fm.fb || ""), "estimate keeps nutrients and feedback");
    const li = pg.locator('#mealList li:has(.mname button:text-is("Fertiggericht"))');
    await li.locator(".mfit summary").click(); await pg.waitForTimeout(100);
    const ft = await li.locator(".mfit").textContent();
    check(/Fett 14 g/.test(ft) && /Ballaststoffe 4 g/.test(ft) && /Solide Eiweißquelle/.test(ft) && /% deines Tagesbudgets/.test(ft) && /Danach heute [\d.]+ von [\d.]+ kcal/.test(ft) && /Eiweiß [\d.]+ von [\d.]+ g/.test(ft), "'Wie passt das?' shows nutrients, feedback and the day after this meal");
    await li.locator(".mname button").click(); await pg.waitForTimeout(150);
    await pg.fill('.medit [data-me="pct"]', "50"); await pg.click('.medit [data-ma="save"]'); await pg.waitForTimeout(400);
    const hm = (await dayNow()).meals.find((m) => m.id === fm.id);
    check(hm && hm.kcal === 205 && hm.nutr && hm.nutr.fat === 7 && !hm.fb, "half portion halves nutrients and drops the old feedback");
    // a meal over the budget: either the week buffer covers it or tomorrow gets a smaller budget
    await pg.fill("#mealText", "Riesenpizza"); await pg.fill("#manKcal", "2600"); await pg.fill("#manProt", "80"); await pg.click("#manAdd"); await pg.waitForTimeout(400);
    const big = pg.locator('#mealList li:has(.mname button:text-is("Riesenpizza"))');
    await big.locator(".mfit summary").click(); await pg.waitForTimeout(100);
    const bt = await big.locator(".mfit").textContent();
    check(/kcal drüber/.test(bt) && (/iss (morgen|dann) rund [\d.]+ statt/.test(bt) || /vor dem Soll-Defizit, der Überschuss ist damit gedeckt/.test(bt)), "over the budget: compensation tomorrow or covered by the week buffer");
    await big.locator(".x:not(.star)").click(); await pg.waitForTimeout(300);
  }
  check((await pg.textContent("#sendBtn")) === "Schätzen" && await pg.$eval("#askHint", (e) => e.hidden) && !(await pg.textContent("#view-heute")).includes("später"), "with API key only 'Schätzen', no 'später'");
  check(await pg.isVisible("#sendMode"), "send mode switch shown with API key and sync");
  await pg.click("#sendMode [data-send-mode=claude]"); await pg.waitForTimeout(100);
  check((await pg.textContent("#sendBtn")) === "An Claude senden" && await pg.isVisible("#askHint"), "switch to 'über Claude' changes the send button");
  estImgs = -1; await pg.fill("#mealText", "Mango-Shake über Claude"); await pg.click("#sendBtn"); await pg.waitForTimeout(800);
  check(estImgs === -1 && (await dayNow()).meals.some((m) => m.pending && m.request === "Mango-Shake über Claude"), "'über Claude' queues a request instead of estimating");
  // 3.65: text without kcal goes to Claude, values without text are fine
  await pg.fill("#mealText", "Nur Text ohne Werte"); await pg.fill("#manKcal", ""); await pg.fill("#manProt", ""); await pg.click("#manAdd"); await pg.waitForTimeout(400);
  check((await dayNow()).meals.some((m) => m.pending && m.request === "Nur Text ohne Werte"), "'Eintragen' with text only asks Claude instead of failing");
  await pg.fill("#mealText", ""); await pg.fill("#manKcal", "250"); await pg.fill("#manProt", "12"); await pg.click("#manAdd"); await pg.waitForTimeout(300);
  check((await dayNow()).meals.some((m) => m.label === "Eigener Eintrag" && m.kcal === 250 && m.protein === 12 && !m.pending), "values without a description are logged");
  // an entry without values is re-estimated without a description
  await pg.fill("#mealText", "Null-Eintrag"); await pg.fill("#manKcal", "0"); await pg.fill("#manProt", ""); await pg.click("#manAdd"); await pg.waitForTimeout(300);
  await pg.click('#mealList .mname button:has-text("Null-Eintrag")'); await pg.waitForTimeout(150);
  check((await pg.textContent('.medit [data-ma="ask"]')) === "Neu schätzen lassen", "editor offers 'Neu schätzen lassen' for an entry without values");
  await pg.click('.medit [data-ma="ask"]'); await pg.waitForTimeout(300);
  check((await dayNow()).meals.some((m) => m.label === "Null-Eintrag" && m.pending && m.request === "Null-Eintrag"), "entry without values goes to Claude as a plain estimate, not as a correction");
  // direct estimate fails: the cause is shown and the same text can go to Claude instead
  const fail500 = (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { message: "Overloaded test" } }) });
  await pg.route("https://api.anthropic.com/**", fail500);
  await pg.click("#sendMode [data-send-mode=direct]"); await pg.waitForTimeout(100);
  await pg.fill("#mealText", "Fehlschlag-Essen"); await pg.click("#sendBtn"); await pg.waitForTimeout(800);
  check(/Fehler von Claude \(500: Overloaded test\)/.test(await pg.textContent("#estStatus")) && await pg.isVisible("#estFallbackBtn"), "failed direct estimate shows the cause and a way to Claude");
  await pg.unroute("https://api.anthropic.com/**", fail500);
  await pg.click("#estFallbackBtn"); await pg.waitForTimeout(300);
  check((await dayNow()).meals.some((m) => m.pending && m.request === "Fehlschlag-Essen") && !(await pg.isVisible("#estFallbackBtn")), "fallback sends the same text to Claude");
  // weekly review: Claude analyses the week on request (direct), or it is queued for the sync ("über Claude")
  let revPrompt = "";
  const revRoute = (r) => { const body = r.request().postData() || ""; if (!body.includes("Abnehm-Coach")) return r.fallback(); revPrompt = body;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ summary: "Solide Woche mit klarem Defizit.", good: ["Schritte"], notice: ["Wochenende hoch"], tips: ["Eiweiß am Büro-Tag erhöhen"] }) }] }) }); };
  await pg.route("https://api.anthropic.com/**", revRoute);
  await pg.click("#sendMode [data-send-mode=direct]"); await pg.waitForTimeout(100);
  await pg.click("nav.tabs a[data-tab=woche]"); await pg.click("#prevWeek"); await pg.waitForTimeout(200);
  check(/Empfehlung/.test(await pg.textContent("#weekReview")) && (await pg.textContent("#reviewAiBtn")) === "Von Claude analysieren lassen", "weekly review offers a Claude analysis");
  await pg.click("#reviewAiBtn"); await pg.waitForTimeout(800);
  const rv2 = await pg.textContent("#weekReview");
  check(/Claudes Analyse/.test(rv2) && /Eiweiß am Büro-Tag erhöhen/.test(rv2) && !/Empfehlung:/.test(rv2) && /Essen:/.test(revPrompt) && /Vorwoche/.test(revPrompt), "Claude's analysis replaces the fixed recommendation and gets the week's data");
  await pg.click("#sendMode [data-send-mode=claude]").catch(() => {}); await pg.evaluate(() => localStorage.setItem("kurs:sendMode", "claude"));
  await pg.click("#nextWeek"); await pg.click("#prevWeek"); await pg.waitForTimeout(200);
  await pg.click("#reviewAiBtn"); await pg.waitForTimeout(300);
  const wk0 = await pg.evaluate(() => { const k = Object.keys(localStorage).find((x) => /profile\/days\/2026-10-27$/.test(x)); return k ? JSON.parse(localStorage.getItem(k)) : null; });
  check(wk0 && wk0.reviewRequested === true && /beim nächsten Abgleich/.test(await pg.textContent("#reviewAiStatus")), "without direct Claude the analysis is requested for the sync");
  // 3.83: daily report – yesterday's report is made on opening (direct Claude), the button makes an interim report for today
  { let drPrompts = [];
    const drRoute = (r) => { const body = r.request().postData() || ""; if (!body.includes("Werte diesen abgeschlossenen Tag") && !body.includes("Zwischenstand für den laufenden Tag")) return r.fallback(); drPrompts.push(body);
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ summary: body.includes("Zwischenstand") ? "Bisher solide." : "Guter Tag mit Defizit.", tip: "Morgen früh Eiweiß einplanen." }) }] }) }); };
    await pg.route("https://api.anthropic.com/**", drRoute);
    await pg.click("#sendMode [data-send-mode=direct]").catch(() => {}); await pg.evaluate(() => localStorage.setItem("kurs:sendMode", "direct"));
    await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-03", d = JSON.parse(localStorage.getItem(k)); delete d.dayReport; delete d.dayReportRequested; localStorage.setItem(k, JSON.stringify(d)); });
    await pg.reload(); await pg.waitForTimeout(1200); await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(300);
    const y = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-03")));
    const onToday = await pg.textContent("#dayReportBox");
    await pg.click("#prevDay"); await pg.waitForTimeout(200);
    const yt = await pg.textContent("#dayReportCur").catch(() => "");
    check(y.dayReport && y.dayReport.summary === "Guter Tag mit Defizit." && !y.dayReport.live && !/Guter Tag mit Defizit/.test(onToday) && /Tagesreport Di 03\.11\./.test(yt) && /Guter Tag mit Defizit/.test(yt) && /Eiweiß/.test(yt), "yesterday's daily report is made on opening and shown on its own day only");
    await pg.click("#nextDay"); await pg.waitForTimeout(200);
    await pg.click("#dayReportBtn"); await pg.waitForTimeout(500);
    const td = await dayNow();
    check(td.dayReport && td.dayReport.live && /Zwischenreport heute/.test(await pg.textContent("#dayReportBox")) && /Bisher solide/.test(await pg.textContent("#dayReportCur")), "the button makes an interim report for today");
    const n0 = drPrompts.length; await pg.reload(); await pg.waitForTimeout(1200);
    check(drPrompts.length === n0, "an existing report is not made again on opening");
    // an interim report of a finished day is replaced by the full report
    await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-03", d = JSON.parse(localStorage.getItem(k)); d.dayReport = { summary: "Bisher solide.", tip: "x", at: "2026-11-03T15:00:00.000Z", live: true }; localStorage.setItem(k, JSON.stringify(d)); });
    await pg.reload(); await pg.waitForTimeout(1200);
    const y2 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-03")));
    check(y2.dayReport && !y2.dayReport.live && y2.dayReport.summary === "Guter Tag mit Defizit.", "an interim report is replaced by the full report after the day");
    await pg.unroute("https://api.anthropic.com/**", drRoute); }
  await pg.unroute("https://api.anthropic.com/**", revRoute);
  // 3.76: interim review on a day with a weigh-in; its weight stands in when the weigh day has none
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(100);
  await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04", d = JSON.parse(localStorage.getItem(k)); d.weight = 88.4; localStorage.setItem(k, JSON.stringify(d)); });
  await pg.reload(); await pg.waitForTimeout(900);
  check(await pg.isVisible("#interimBtn") && /Zwischen-Review erstellen/.test(await pg.textContent("#interimBtn")), "a day with a weigh-in offers an interim review");
  await pg.click("#interimBtn"); await pg.waitForTimeout(300);
  const iv = await pg.textContent("#interimWrap");
  check(await pg.isVisible("#interimWrap") && /Zwischen-Review Mi 04\.11\./.test(iv) && /88,4 kg/.test(iv) && /bleibt unverändert/.test(iv) && (await dayNow()).interim, "interim review is shown in the week tab and stored on the day");
  check(/Zwischen-Review/.test(await pg.textContent("#weekSum")), "the interim weight stands in for the missing weigh-day weight");
  await pg.click("#interimDel"); await pg.waitForTimeout(300);
  check(!(await pg.isVisible("#interimWrap")) && !(await dayNow()).interim, "interim review can be removed");
  // 3.82: no weight on a past weigh day → the last weigh-in before it stands in, with a note; nothing new → open, not ±0
  { const K = "kurs:data/users/local/profile/days/";
    const saved = await pg.evaluate((K) => [localStorage.getItem(K + "2026-11-03"), localStorage.getItem(K + "2026-11-01")], K);
    await pg.evaluate((K) => { const d = JSON.parse(localStorage.getItem(K + "2026-11-03")); delete d.weight; localStorage.setItem(K + "2026-11-03", JSON.stringify(d));
      const s = JSON.parse(localStorage.getItem(K + "2026-11-01") || '{"date":"2026-11-01","meals":[]}'); s.weight = 89.6; localStorage.setItem(K + "2026-11-01", JSON.stringify(s)); }, K);
    await pg.reload(); await pg.waitForTimeout(900); await pg.click("nav.tabs a[data-tab=woche]"); await pg.click("#prevWeek"); await pg.waitForTimeout(200);
    const ws1 = await pg.textContent("#weekSum");
    check(/Kein Gewicht am Di 03\.11\., verwendet: So 01\.11\. \(89,6 kg\)/.test(ws1) && /89,6 kg/.test(ws1) && !/offen/.test(ws1), "missing weigh-day weight: the last weigh-in before stands in, with a note");
    await pg.evaluate((K) => { const s = JSON.parse(localStorage.getItem(K + "2026-11-01")); delete s.weight; localStorage.setItem(K + "2026-11-01", JSON.stringify(s)); }, K);
    await pg.reload(); await pg.waitForTimeout(900); await pg.click("nav.tabs a[data-tab=woche]"); await pg.click("#prevWeek"); await pg.waitForTimeout(200);
    const ws2 = await pg.textContent("#weekSum");
    check(/keine Wiegung davor/.test(ws2) && /offen/.test(ws2), "no weigh-in since the last weigh day: the week stays open");
    await pg.evaluate(([K, a, b]) => { localStorage.setItem(K + "2026-11-03", a); if (b) localStorage.setItem(K + "2026-11-01", b); else localStorage.removeItem(K + "2026-11-01"); }, [K, saved[0], saved[1]]);
    await pg.reload(); await pg.waitForTimeout(900); await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(100); }
  // 3.77: burn follows the latest weigh-in: a lower weight lowers today's base need, the day before keeps its value
  { const base = async () => { await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150); const m = (await pg.textContent("#balanceRow")).match(/Grundverbrauch([\d.]+) kcal/); return m ? Number(m[1].replace(/\./g, "")) : null; };
    const prevOut = () => pg.evaluate(() => [...document.querySelectorAll("#weekTable tr")].map((r) => r.textContent).join("|"));
    const b88 = await base(); await pg.click("nav.tabs a[data-tab=woche]"); await pg.waitForTimeout(150); const wk88 = await prevOut();
    await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04", d = JSON.parse(localStorage.getItem(k)); d.weight = 70; localStorage.setItem(k, JSON.stringify(d)); });
    await pg.reload(); await pg.waitForTimeout(900);
    const b70 = await base(); await pg.click("nav.tabs a[data-tab=woche]"); await pg.waitForTimeout(150); const wk70 = await prevOut();
    check(b88 && b70 && b88 - b70 >= 150 && b88 - b70 <= 350, "base need follows the latest weigh-in (" + b88 + " → " + b70 + ")");
    check(wk88.split("|").filter((x) => !/läuft/.test(x)).join("|") === wk70.split("|").filter((x) => !/läuft/.test(x)).join("|"), "earlier days keep their burn when a new weight is logged"); }
  // 3.78: travel day counts meals 15 % more; the burn is calibrated weekly from the weigh-ins (switch, on by default)
  { const P = "kurs:data/users/local/profile", D = (d) => P + "/days/" + d;
    await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
    const kin = async () => Number((await pg.textContent("#gKcal")).replace(/\./g, ""));
    const k0 = await kin(); await pg.check("#travelDay"); await pg.waitForTimeout(300);
    const k1 = await kin(), own = (await dayNow()).meals.filter((m) => !m.auto).reduce((a, m) => a + m.kcal, 0);
    check((await dayNow()).travel === true && k1 - k0 === Math.round(own * 0.15) && /Reise-Zuschlag/.test(await pg.textContent("#gKcalOf")), "travel day counts the meals 15 % more (" + k0 + " → " + k1 + ")");
    await pg.uncheck("#travelDay"); await pg.waitForTimeout(300);
    check((await kin()) === k0, "unticking the travel day removes the surcharge");
    // three earlier weeks without weight change at 2,000 kcal and no steps: the model burn (~2,230) is too high → about −10 %
    const prof0 = await pg.evaluate((P) => localStorage.getItem(P), P);
    await pg.evaluate(([P, D0]) => { const pr = JSON.parse(localStorage.getItem(P)); pr.startWeightDate = "2026-09-29"; localStorage.setItem(P, JSON.stringify(pr));
      const start = new Date("2026-10-06T12:00:00Z");
      for (let i = 0; i < 21; i++) { const d = new Date(start.getTime() + i * 864e5).toISOString().slice(0, 10);
        localStorage.setItem(D0 + d, JSON.stringify({ date: d, meals: [{ id: "c" + i, label: "Kalibrier-Essen", kcal: 2000, protein: 100 }], ...(i % 7 === 0 ? { weight: 90 } : {}), updatedAt: "2026-10-30T00:00:00.000Z" })); } }, [P, P + "/days/"]);
    await pg.reload(); await pg.waitForTimeout(900);
    const br = await pg.textContent("#balanceRow");
    // 3.101: own row "Anpassung an Gewichtsverlauf (−8 %)" with a negative kcal value; −8 %: earlier week −10 %, trend now −3 % → back up at most 2 points per week
    check(/Anpassung an Gewichtsverlauf \(−8 %\)\s*−\d/.test(br) && !/Anpassung an Gewichtsverlauf \(\+/.test(br), "burn is calibrated from the weigh-ins, as its own negative row (" + (br.match(/Anpassung.{0,40}/) || [""])[0] + ")");
    await pg.click("nav.tabs a[data-tab=einstellungen]"); await pg.waitForTimeout(150);
    { const ci = await pg.textContent("#pCalibInfo"); check(await pg.isChecked("#pCalib") && /Diese Woche: −8 % aus 3 Wochen \(gemessen −3 %, begrenzt\)/.test(ci), "calibration switch is on by default and explains the factor (" + ci.slice(-60) + ")"); }
    await pg.evaluate((P) => { const pr = JSON.parse(localStorage.getItem(P)); pr.autoCalib = false; localStorage.setItem(P, JSON.stringify(pr)); }, P);
    await pg.reload(); await pg.waitForTimeout(900); await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
    check(!/angepasst an Gewichtsverlauf/.test(await pg.textContent("#balanceRow")), "switched off: no calibration");
    await pg.evaluate(([P, D0, prof0]) => { localStorage.setItem(P, prof0); const start = new Date("2026-10-06T12:00:00Z");
      for (let i = 0; i < 21; i++) localStorage.removeItem(D0 + new Date(start.getTime() + i * 864e5).toISOString().slice(0, 10)); }, [P, P + "/days/", prof0]);
    await pg.reload(); await pg.waitForTimeout(900); await pg.click("nav.tabs a[data-tab=woche]"); await pg.waitForTimeout(150); }
  await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04", d = JSON.parse(localStorage.getItem(k)); delete d.weight; localStorage.setItem(k, JSON.stringify(d)); });
  await pg.reload(); await pg.waitForTimeout(900);
  await pg.click("#nextWeek"); await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.click("#sendMode [data-send-mode=claude]"); await pg.waitForTimeout(100);
  await pg.reload(); await pg.waitForTimeout(800);
  check((await pg.textContent("#sendBtn")) === "An Claude senden", "send mode remembered");
  // editor in 'über Claude' mode: the described change is queued, old values still count
  await pg.click('#mealList .mname button:has-text("Testessen")'); await pg.waitForTimeout(150);
  check((await pg.textContent('.medit [data-ma="ask"]')) === "An Claude senden", "editor follows the send mode");
  await pg.fill('.medit [data-me="change"]', "ohne Soße"); await pg.click('.medit [data-ma="ask"]'); await pg.waitForTimeout(300);
  const te = (await dayNow()).meals.find((m) => m.label === "Testessen");
  check(te && te.pending && /Korrektur/.test(te.request) && /ohne Soße/.test(te.request) && te.kcal === 300, "described change queued for Claude");
  await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04"; const d = JSON.parse(localStorage.getItem(k)); d.meals.forEach((m) => { if (m.label === "Testessen") { delete m.pending; delete m.request; } }); localStorage.setItem(k, JSON.stringify(d)); });
  // plan tab: same switch, one button
  await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(150);
  check(await pg.isVisible("#planSendMode") && await pg.isVisible("#planLaterBtn") && !(await pg.isVisible("#planAdjustBtn")), "plan: 'über Claude' shows only 'An Claude senden'");
  await pg.click("#planSendMode [data-send-mode=direct]"); await pg.waitForTimeout(100);
  check(await pg.isVisible("#planAdjustBtn") && !(await pg.isVisible("#planLaterBtn")), "plan: direct shows only 'Jetzt berechnen'");
  check(await pg.evaluate(() => { const a = document.getElementById("planAsk"), n = document.getElementById("planNotes"); return !!(a.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING); }), "plan change field is at the top of the plan tab");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.reload(); await pg.waitForTimeout(800);
  await pg.click("#sendMode [data-send-mode=direct]"); await pg.waitForTimeout(100);
  check((await pg.textContent("#sendBtn")) === "Schätzen", "switch back to direct");
  // editor, direct: Claude re-estimates, single ingredients can be left out
  await pg.click('#mealList .mname button:has-text("Testessen")'); await pg.waitForTimeout(150);
  await pg.fill('.medit [data-me="change"]', "ohne Soße"); await pg.click('.medit [data-ma="ask"]'); await pg.waitForTimeout(600);
  check((await pg.inputValue('.medit [data-me="kcal"]')) === "515" && (await pg.$$(".medit .prow")).length === 2, "re-estimate fills the editor with parts");
  await pg.click('.medit [data-px="0"]'); await pg.waitForTimeout(150);
  check((await pg.inputValue('.medit [data-me="kcal"]')) === "165" && (await pg.inputValue('.medit [data-me="protein"]')) === "35", "leaving out an ingredient subtracts it");
  await pg.click('.medit [data-ma="save"]'); await pg.waitForTimeout(250);
  const te2 = (await dayNow()).meals.find((m) => m.label === "Testessen ohne Soße");
  check(te2 && te2.kcal === 165 && te2.parts.length === 1 && te2.parts[0].name === "Hähnchen", "edited parts saved");
  await pg.click("nav.tabs a[data-tab=plan]"); await pg.waitForTimeout(150);
  // kcal per ingredient: fill an existing plan, show it per line, flag a sum far off the meal
  await pg.click('.ikbox [data-ik="now"]'); await pg.waitForTimeout(600);
  const plIk = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  check(plIk.days[0].meals[0].parts[0].kcal === 160 && plIk.days[0].meals[1].parts[0].t === "200 g Linsen", "kcal per ingredient saved to the plan");
  await pg.click('details.planday[data-date="2026-11-03"] > summary'); await pg.waitForTimeout(100);
  const ikTxt = await pg.textContent('details.planday[data-date="2026-11-03"]');
  check(ikTxt.includes("250 g Skyr160 kcal") && ikTxt.includes("Zutaten zusammen 700 kcal"), "plan shows kcal per ingredient and the mismatch hint");
  await pg.setInputFiles("#canteenInput", { name: "menu.png", mimeType: "image/png", buffer: png }); await pg.waitForTimeout(1000);
  check(await pg.isVisible("#planProposal") && (await pg.textContent("#planBody")).includes("Frittatensuppe"), "canteen proposal shown with API key");
  check(maxTok.length > 0 && maxTok.every((x) => x >= 1000 && x <= 10000), "API calls ask for a task-sized token limit (" + maxTok.join(",") + ")");
  await pg.click("#planAccept"); await pg.waitForTimeout(400);
  const pl4 = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02")));
  check(pl4.days[0].meals[0].name.startsWith("Frittatensuppe") && /^photo:[0-9a-f]{16}$/.test(pl4.canteenMenu || ""), "accepted plan keeps the menu photo");
  await openSettings(); await pg.waitForTimeout(150);
  await pg.click('#themeChips [data-theme-set="dark"]'); await pg.waitForTimeout(100);
  const bgDark = await pg.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(bgDark === "rgb(19, 24, 21)", "dark mode can be switched on (" + bgDark + ")");
  await pg.reload(); await pg.waitForTimeout(800);
  check(await pg.evaluate(() => document.documentElement.dataset.theme) === "dark", "dark mode is remembered");
  await openSettings(); await pg.waitForTimeout(150);
  await pg.click('#themeChips [data-theme-set="light"]'); await pg.waitForTimeout(100);
  check(await pg.evaluate(() => getComputedStyle(document.body).backgroundColor) === "rgb(243, 244, 239)", "light mode can be switched on");
  await pg.click("nav.tabs a[data-tab=profil]"); await pg.click("#changelogBox > summary");
  check(await pg.isVisible("#changelog .ver") && (await pg.$$("#changelog .ver")).length > 20 && /^4\.\d+/.test(await pg.textContent("#changelog .ver b")), "changelog lists the versions");
  }],
  ["D-fotos-sync-update", async ({ pg, errors, openSettings, check }) => {
    const listed = () => pg.$$eval("#mealList .mname", (e) => e.map((x) => x.textContent).join("|"));
    await pg.evaluate(() => { localStorage.setItem("kurs:syncRepo", "a/b"); localStorage.setItem("kurs:syncToken", "x"); }); await pg.reload(); await pg.waitForTimeout(800);
  // photos: inline photos of old data move into the photo store, documents keep only a reference
  const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  await pg.evaluate((src) => localStorage.setItem("kurs:data/users/local/profile/days/2026-11-02", JSON.stringify({ date: "2026-11-02", dayType: "HO", meals: [{ id: "p1", label: "Altes Foto", kcal: 100, protein: 5, photo: src }], updatedAt: "2026-11-02T10:00:00.000Z" })), tinyPng);
  await pg.reload(); await pg.waitForTimeout(900);
  const mig = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-02")));
  check(/^photo:[0-9a-f]{16}$/.test(mig.meals[0].photo) && mig.updatedAt === "2026-11-02T10:00:00.000Z", "inline photo migrated to a reference");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.click("#prevDay"); await pg.click("#prevDay"); await pg.waitForTimeout(300);
  await pg.click("#mealList .mdet summary"); await pg.waitForTimeout(100);
  check((await pg.getAttribute("#mealList .mdet img", "src")) === tinyPng, "migrated photo still shown from the photo store");
  await pg.click("#nextDay"); await pg.click("#nextDay"); await pg.waitForTimeout(200);
  // sync: days merge meal by meal, photos go to photos/<id>.jpg, the file only holds references
  let putJson = null; const putPhotos = [];
  const remoteFile = (docs) => ({ sha: "s1", content: Buffer.from(JSON.stringify({ app: "weightplan", docs })).toString("base64") });
  let remoteDocs = { "profile/days/2026-11-04": { date: "2026-11-04", dayType: "HO", meals: [{ id: "r1", label: "Remote-Apfel", kcal: 50, protein: 0 }], updatedAt: "2026-11-01T00:00:00.000Z" } };
  await pg.route("https://api.github.com/repos/a/b/contents/**", (r) => {
    const u = r.request().url(), m = r.request().method();
    if (u.includes("/photos/")) { if (m === "PUT") { putPhotos.push(u.split("/photos/")[1]); return r.fulfill({ status: 201, body: "{}" }); } return r.fulfill({ status: 404, body: "{}" }); }
    if (m === "PUT") { putJson = JSON.parse(Buffer.from(JSON.parse(r.request().postData()).content, "base64").toString("utf8")); return r.fulfill({ status: 200, body: "{}" }); }
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(remoteFile(remoteDocs)) });
  });
  await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(1200);
  const merged = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  const ml = merged.meals.map((m) => m.label);
  check(ml.includes("Remote-Apfel") && ml.includes("Frühstück vorhanden"), "sync merges meals from both sides (" + ml.length + ")");
  const upDay = putJson && putJson.docs["profile/days/2026-11-04"];
  check(upDay && upDay.meals.some((m) => m.id === "r1") && upDay.meals.some((m) => m.label === "Frühstück vorhanden"), "merged day uploaded");
  check(!JSON.stringify(putJson || {}).includes("data:image") && putPhotos.includes(mig.meals[0].photo.slice(6) + ".jpg"), "file has only photo references, photos uploaded (" + putPhotos.length + ")");
  // delete with undo, deletion survives the merge
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.click('#mealList li:has-text("Remote-Apfel") .x:not(.star)'); await pg.waitForTimeout(200);
  check(await pg.isVisible("#toast") && !/Remote-Apfel/.test(await listed()), "delete shows an undo notice");
  await pg.click("#toastUndo"); await pg.waitForTimeout(200);
  const und = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(/Remote-Apfel/.test(await listed()) && !(und.removed || []).includes("r1"), "undo brings the meal back");
  await pg.click('#mealList li:has-text("Remote-Apfel") .x:not(.star)'); await pg.waitForTimeout(200);
  await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(1200);
  const del = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(!del.meals.some((m) => m.id === "r1") && del.removed.includes("r1") && !putJson.docs["profile/days/2026-11-04"].meals.some((m) => m.id === "r1"), "deleted meal stays deleted after the merge");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  // protein: minimum target plus optimum
  await pg.click("nav.tabs a[data-tab=profil]"); await pg.fill("#pProtOpt", "250"); await pg.click("#pSave"); await pg.waitForTimeout(300);
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  check(/optimal 250 g/.test(await pg.textContent("#gProtOf")) && await pg.isVisible("#gProtOpt"), "protein optimum shown next to the target");
  // real app: update check through the Android bridge
  await pg.addInitScript(() => { window.__installed = 0; window.WeightplanAndroid = { getVersion: () => "3.40", saveFile: () => "", checkUpdate: () => setTimeout(() => window.__wpUpdate("available", "3.99"), 50), setReminders: (j) => { window.__rem = j; }, dayState: (d, w, st) => { window.__day = [d, w, st]; }, widgetData: (j) => { window.__widget = j; }, installUpdate: () => { window.__installed++; setTimeout(() => window.__wpUpdate("progress", "50"), 10); } }; });
  await pg.evaluate(() => localStorage.removeItem("kurs:updLast")); await pg.reload(); await pg.waitForTimeout(3200);
  check(await pg.isVisible("#updBanner") && /3\.99/.test(await pg.textContent("#updText")), "update banner shown when a newer release exists");
  await pg.click("#updInstall"); await pg.waitForTimeout(1500);
  check(await pg.evaluate(() => window.__installed) === 1 && /50 %/.test(await pg.textContent("#updText")), "install starts the download");
  await pg.click("#updLater"); await pg.reload(); await pg.waitForTimeout(800);
  await pg.evaluate(() => localStorage.removeItem("kurs:updLast")); await pg.reload(); await pg.waitForTimeout(3200);
  check(!(await pg.isVisible("#updBanner")), "'Später' hides the banner for that version");
  await openSettings(); await pg.click("#updCheck"); await pg.waitForTimeout(300);
  check(await pg.isVisible("#remBox"), "reminder settings shown in the real app");
  check(await pg.evaluate(() => [...document.querySelectorAll("#view-einstellungen > details")].filter((d) => !d.hidden).every((d) => { d.open = true; return [...d.children].some((c) => c.tagName !== "SUMMARY" && c.getBoundingClientRect().height > 0); })), "no settings box is empty in the real app");
  await pg.check("#remSteps"); await pg.fill("#remStepsT", "21:15"); await pg.dispatchEvent("#remStepsT", "change"); await pg.waitForTimeout(100);
  const rem = JSON.parse(await pg.evaluate(() => window.__rem || "{}"));
  check(rem.steps && rem.steps.on === true && rem.steps.time === "21:15" && rem.weigh && rem.weigh.on === false, "reminder settings sent to the app");
  check(JSON.stringify(await pg.evaluate(() => window.__day)) === JSON.stringify(["2026-11-04", false, false]), "today's state reported to the app");
  // 3.103: the home screen widget gets the numbers that Heute shows, one entry per day of the balance week, future days empty
  { const wd = JSON.parse(await pg.evaluate(() => window.__widget || "{}")), de = (n) => n.toLocaleString("de-DE"), bt = await pg.textContent("#balanceRow"), tod = (wd.days || []).findIndex((x) => x.d === "2026-11-04");
    check(wd.date === "2026-11-04" && de(wd.kin) === (await pg.textContent("#gKcal")) && bt.includes("Verbrauch gesamt" + de(wd.out) + " kcal") && wd.at > 0, "widget gets today's numbers (" + wd.kin + " / " + wd.out + ")");
    check((wd.days || []).length === 7 && tod >= 0 && wd.days[tod].bal === wd.kin - wd.out && wd.days[tod].l === "Mi" && wd.days.slice(tod + 1).every((x) => x.bal === null), "widget gets the week, future days empty (" + (wd.days || []).map((x) => x.l + ":" + x.bal).join(" ") + ")"); }
  check(await pg.isVisible("#updBanner") && /3\.99 ist verfügbar/.test(await pg.textContent("#updStatus")), "manual check in the profile shows the update");
  await pg.evaluate(() => { window.__reloaded = 0; window.WeightplanAndroid.reloadPage = () => { window.__reloaded++; }; window.__wpUpdate("page", "3.98"); }); await pg.waitForTimeout(100);
  check(/3\.98 ist geladen/.test(await pg.textContent("#updText")) && (await pg.textContent("#updInstall")) === "Jetzt neu laden", "page-only update offers a reload instead of an install");
  await pg.click("#updInstall"); await pg.waitForTimeout(800);
  check(await pg.evaluate(() => window.__reloaded) === 1, "reload button reloads the page");
  await pg.evaluate(() => window.__wpUpdate("error", "Keine Update-Info gefunden (404)."));
  check(/gerade veröffentlicht/.test(await pg.textContent("#updStatus")), "404 on the update check gets a clear message");
  // steps per incline: 0 % plus the profile's inclines, legacy fields stay filled
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  check(await pg.$("#steps_0") && await pg.$("#steps_9"), "step fields for 0 % and the profile incline");
  await pg.fill("#steps_9", "10000"); await pg.dispatchEvent("#steps_9", "change"); await pg.waitForTimeout(200);
  const sd = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(sd.steps && sd.steps["9"] === 10000 && sd.inclineSteps === 10000 && sd.flatSteps === (sd.steps["0"] || null), "incline steps saved per incline and as legacy fields");
  await openSettings(); await pg.waitForTimeout(150);
  await pg.fill("#pInclineAdd", "5"); await pg.click("#pInclineAddBtn"); await pg.waitForTimeout(100);
  check(/5 %/.test(await pg.textContent("#pInclines")), "incline added in the profile");
  check((await pg.textContent("#remWeighDay")) === "Dienstag", "weigh reminder names the weigh day");
  await pg.$eval("#profileForm", (f) => f.requestSubmit()); await pg.waitForTimeout(300);
  const pf = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile")));
  check(JSON.stringify(pf.inclines) === "[5,9]" && pf.inclinePct === 9, "incline list saved, legacy incline kept");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  check(await pg.$("#steps_5"), "new incline gets its own step field");
  // 3.66: a switched-off fixed entry stays off after a sync; before, the other side brought it back and both synced forever
  await pg.reload(); await pg.waitForTimeout(1500);
  remoteDocs = { "profile/days/2026-11-04": JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04"))) };
  check(remoteDocs["profile/days/2026-11-04"].meals.some((m) => m.id === "coffee"), "remote day has the coffee entry");
  let nPut = 0;
  await pg.route("https://api.github.com/repos/a/b/contents/**", (r) => { if (r.request().method() === "PUT" && !r.request().url().includes("/photos/")) nPut++; return r.fallback(); });
  await pg.click('#mealList li:has-text("Cappuccino") .x:not(.star)'); await pg.waitForTimeout(300);
  await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(4000);
  const putsAfter = nPut; await pg.waitForTimeout(3000);
  const offDay = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  check(!offDay.meals.some((m) => m.id === "coffee") && (offDay.fixedOff || []).includes("coffee"), "removed fixed entry stays removed after the sync");
  check(putsAfter >= 1 && nPut === putsAfter && putsAfter <= 3, "no endless sync after removing a fixed entry (" + putsAfter + " then " + nPut + " uploads)");
  // 3.85: phone steps and scale weight from the real app
  await pg.addInitScript(() => { window.__setup = []; Object.assign(window.WeightplanAndroid, { phoneSteps: () => "{}", phoneRefresh: () => {}, phoneSetup: (st, sc, ask) => { window.__setup.push([st, sc, ask]); }, phoneLog: () => JSON.stringify([{ t: "2026-11-03 22:00", day: "2026-11-03", n: 812, src: "abend" }, { t: "2026-11-04 10:51", day: "2026-11-04", n: 1654, src: "app" }]) }); });
  await pg.evaluate(() => localStorage.removeItem("kurs:phone")); await pg.reload(); await pg.waitForTimeout(1500);
  check(JSON.stringify(await pg.evaluate(() => window.__setup)) === "[[true,true,true]]", "phone steps and scale on by default, permissions asked the first time");
  const dayOf = async () => JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  const burnSteps = async () => pg.$eval("#balanceRow", (e) => { const c = [...e.children]; const i = c.findIndex((x) => x.textContent === "Durch Schritte"); return Number(c[i + 1].textContent.replace(/\D/g, "")); });
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  const bs0 = await burnSteps(), man0 = (await dayOf()).flatSteps || null;
  await pg.evaluate(() => window.__wpPhoneSteps(JSON.stringify({ "2026-11-04": 4321, "2026-11-05": 99 }))); await pg.waitForTimeout(300);
  const ph1 = await dayOf();
  check(ph1.phoneSteps === 4321 && (ph1.flatSteps || null) === man0 && !(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-05"))), "phone steps saved apart from the typed flat steps, no future days");
  check(await pg.inputValue("#steps_phone") === "4321" && /ohne Handy/.test(await pg.textContent('label[for="steps_0"]')), "day shows 'vom Handy' and 'ohne Handy'");
  check(await burnSteps() > bs0, "phone steps add to the burn (" + bs0 + " → " + await burnSteps() + ")");
  // 3.92: the phone value can be corrected; the correction is an offset, so steps the phone adds later still count
  await pg.fill("#steps_phone", "700"); await pg.$eval("#steps_phone", (e) => e.blur()); await pg.waitForTimeout(200);
  const pc1 = await dayOf();
  check(pc1.phoneSteps === 4321 && pc1.phoneAdj === -3621 && /Korrigiert/.test(await pg.textContent("#steps_phone_n")) && (await pg.textContent("#steps_phone_l")) === "Flach vom Handy" && !(await pg.$("#syncHdr")), "phone steps can be corrected by hand");
  await pg.evaluate(() => window.__wpPhoneSteps(JSON.stringify({ "2026-11-04": 4521 }))); await pg.waitForTimeout(300);
  check(await pg.inputValue("#steps_phone") === "900" && (await dayOf()).phoneSteps === 4521, "later phone steps add to the corrected value");
  await pg.fill("#steps_phone", ""); await pg.$eval("#steps_phone", (e) => e.blur()); await pg.waitForTimeout(200);
  check(!("phoneAdj" in (await dayOf())) && await pg.inputValue("#steps_phone") === "4521", "an empty field returns to the phone value");
  await pg.evaluate(() => window.__wpPhoneSteps(JSON.stringify({ "2026-11-04": 4321 }))); await pg.waitForTimeout(300);
  await pg.fill("#steps_0", "1000"); await pg.dispatchEvent("#steps_0", "change"); await pg.waitForTimeout(200);
  const ph2 = await dayOf();
  check(ph2.steps["0"] === 1000 && ph2.flatSteps === 1000 && ph2.phoneSteps === 4321 && await pg.inputValue("#steps_0") === "1000", "typed flat steps stay separate from the phone steps");
  await pg.evaluate(() => window.__wpScale(JSON.stringify({ "2026-11-03": { kg: 90.1, at: "07:00" }, "2026-11-04": { kg: 88.9, at: "07:12" } }))); await pg.waitForTimeout(300);
  const sc1 = await dayOf();
  check(sc1.weight === 88.9 && sc1.scale.kg === 88.9 && !(JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-03")) || "{}").scale), "scale weight fills an empty day, nothing before switching it on");
  check(await pg.isVisible("#scaleHint") && /Waage: 88,9 kg um 07:12/.test(await pg.textContent("#scaleHint")), "scale hint shown at the weight");
  await pg.fill("#weight", "89.5"); await pg.dispatchEvent("#weight", "change"); await pg.waitForTimeout(200);
  await pg.evaluate(() => window.__wpScale(JSON.stringify({ "2026-11-04": { kg: 88.7, at: "06:50" } }))); await pg.waitForTimeout(300);
  const sc2 = await dayOf();
  check(sc2.weight === 89.5 && sc2.scale.kg === 88.7 && /anderer Wert/.test(await pg.textContent("#scaleHint")), "a typed weight is never replaced by the scale");
  await pg.fill("#weight", ""); await pg.dispatchEvent("#weight", "change"); await pg.waitForTimeout(200);
  await pg.evaluate(() => window.__wpScale(JSON.stringify({ "2026-11-04": { kg: 88.7, at: "06:50" } }))); await pg.waitForTimeout(300);
  check(!(await dayOf()).weight, "a deleted weight does not come back from the scale");
  await openSettings();
  await pg.evaluate(() => { window.__wpHcInfo("Verbunden, letzte Wiegung 2026-11-04 06:50: 88.7 kg."); window.__wpPhoneInfo("Aktiv, heute bisher 4321 Schritte vom Handy."); });
  check(await pg.isVisible("#phoneBox") && /Health Connect: Verbunden/.test(await pg.textContent("#phScaleInfo")) && /4321/.test(await pg.textContent("#phStepsInfo")), "settings show the phone and Health Connect state (" + JSON.stringify([await pg.isVisible("#phoneBox"), await pg.textContent("#phScaleInfo"), await pg.textContent("#phStepsInfo")]) + ")");
  check(/04\.11\. 10:51 · app · \+1\.654 für 04\.11\./.test(await pg.textContent("#phStepsLog")) && /03\.11\. 22:00 · abend/.test(await pg.textContent("#phStepsLog")), "settings list the last step readings with time and day");
  await pg.uncheck("#phScaleOn"); await pg.waitForTimeout(100);
  check(JSON.stringify((await pg.evaluate(() => window.__setup)).slice(-1)) === "[[true,false,false]]", "switching the scale off reaches the app");
  await pg.reload(); await pg.waitForTimeout(1500);
  check(JSON.stringify(await pg.evaluate(() => window.__setup)) === "[[true,false,false]]", "after a restart the switches are sent without asking again");
  // 3.89: a corrected phone step count stays until the phone delivers a new value
  await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04", d = JSON.parse(localStorage.getItem(k)); d.phoneSteps = 5000; localStorage.setItem(k, JSON.stringify(d)); });
  await pg.reload(); await pg.waitForTimeout(1200);
  await pg.evaluate(() => window.__wpPhoneSteps(JSON.stringify({ "2026-11-04": 4321 }))); await pg.waitForTimeout(300);
  check((await dayOf()).phoneSteps === 5000, "a corrected phone step count is not overwritten by the same phone value");
  await pg.evaluate(() => window.__wpPhoneSteps(JSON.stringify({ "2026-11-04": 4400 }))); await pg.waitForTimeout(300);
  check((await dayOf()).phoneSteps === 4400, "a new phone value is taken over again");
  // 3.86: an answer from the sync is not undone by the still pending local copy of a newer day (phone steps saved in between)
  const rq = "2026-11-05T08:00:00.000Z";
  remoteDocs = { "profile/days/2026-11-05": { date: "2026-11-05", meals: [{ id: "p1", label: "Juit Curry", kcal: 520, protein: 38, reqAt: rq }, { id: "p2", label: "Skyr", kcal: 160, protein: 27, reqAt: rq }], updatedAt: "2026-11-05T09:00:00.000Z" } };
  await pg.evaluate((rq) => localStorage.setItem("kurs:data/users/local/profile/days/2026-11-05", JSON.stringify({ date: "2026-11-05", phoneSteps: 800, meals: [{ id: "p1", label: "Foto", kcal: 0, protein: 0, pending: true, reqAt: rq, request: "Foto" }, { id: "p2", label: "Skyr", kcal: 160, protein: 27, pending: true, reqAt: "2026-11-05T09:30:00.000Z", request: "Korrektur dieses Eintrags" }], updatedAt: "2026-11-05T10:00:00.000Z" })), rq);
  await pg.reload(); await pg.waitForTimeout(1500);
  await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(1500);
  const mg = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-05")));
  const mp = (id) => mg.meals.find((m) => m.id === id) || {};
  check(mp("p1").kcal === 520 && !mp("p1").pending && mg.phoneSteps === 800, "the answer wins over the pending copy of the same request");
  // 3.89: an unchanged file is not downloaded again (ETag, GitHub answers 304)
  { let ver = 1, g304 = 0, gFull = 0;
    const etRoute = (r) => {
      const u = r.request().url(), m = r.request().method();
      if (u.includes("/photos/")) return r.fallback();
      if (m === "PUT") { remoteDocs = JSON.parse(Buffer.from(JSON.parse(r.request().postData()).content, "base64").toString("utf8")).docs; ver++; return r.fulfill({ status: 200, body: "{}" }); }
      const et = '"e' + ver + '"';
      if (r.request().headers()["if-none-match"] === et) { g304++; return r.fulfill({ status: 304, headers: { etag: et, "access-control-expose-headers": "ETag" }, body: "" }); }
      gFull++; return r.fulfill({ status: 200, contentType: "application/json", headers: { etag: et, "access-control-expose-headers": "ETag" }, body: JSON.stringify(remoteFile(remoteDocs)) });
    };
    await pg.route("https://api.github.com/repos/a/b/contents/**", etRoute);
    for (let i = 0; i < 4; i++) { await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(1200); }
    check(gFull >= 1 && g304 >= 1 && /Synchronisiert/.test(await pg.textContent("#syncStatus")), "an unchanged sync file is answered with 304 and not downloaded again (" + gFull + "/" + g304 + ")");
    await pg.unroute("https://api.github.com/repos/a/b/contents/**", etRoute); }
  check(mp("p2").pending === true, "a newer correction request is kept over the older answer");
  // 3.87: a later correction on the server (meal stamp "at", field stamps "fAt") wins although the app saved its day later
  remoteDocs = { "profile/days/2026-11-06": { date: "2026-11-06", weight: 88.1, fAt: { weight: "2026-11-06T11:00:00.000Z" }, meals: [{ id: "q1", label: "2 Desperados", kcal: 440, protein: 2, at: "2026-11-06T11:00:00.000Z" }, { id: "q2", label: "Mac and Chicken", kcal: 838, protein: 45, at: "2026-11-06T08:00:00.000Z" }], updatedAt: "2026-11-06T11:00:00.000Z" } };
  await pg.evaluate(() => localStorage.setItem("kurs:data/users/local/profile/days/2026-11-06", JSON.stringify({ date: "2026-11-06", weight: 88.4, phoneSteps: 900, fAt: { weight: "2026-11-06T07:00:00.000Z", phoneSteps: "2026-11-06T12:00:00.000Z" }, meals: [{ id: "q1", label: "2 Desperados", kcal: 330, protein: 2, at: "2026-11-06T08:00:00.000Z" }, { id: "q2", label: "Mac and Chicken", kcal: 838, protein: 50, at: "2026-11-06T12:00:00.000Z" }], updatedAt: "2026-11-06T12:00:00.000Z" })));
  await pg.reload(); await pg.waitForTimeout(1500);
  await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(1500);
  const st = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-06")));
  const sm = (id) => st.meals.find((m) => m.id === id) || {};
  check(sm("q1").kcal === 440 && sm("q2").protein === 50 && st.weight === 88.1 && st.phoneSteps === 900, "per meal and per field the later change wins (" + JSON.stringify([sm("q1").kcal, sm("q2").protein, st.weight, st.phoneSteps]) + ")");
  check(putJson.docs["profile/days/2026-11-06"] && putJson.docs["profile/days/2026-11-06"].meals.find((m) => m.id === "q1").kcal === 440, "the merged day goes back to the server with the correction");
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  await pg.fill("#steps_9", "2000"); await pg.dispatchEvent("#steps_9", "change"); await pg.waitForTimeout(200);
  const own = JSON.parse(await pg.evaluate(() => localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")));
  // 3.88: a fixed entry changed through a request ("2 Portionen") stays, and no sync loop between the app and the server
  {
    const k4 = "kurs:data/users/local/profile/days/2026-11-04";
    const d4 = JSON.parse(await pg.evaluate((k) => localStorage.getItem(k), k4));
    d4.meals = d4.meals.filter((m) => m.id !== "coffee"); d4.fixedOff = [];
    d4.meals.unshift({ id: "coffee", label: "Cappuccino (2 Portionen)", kcal: 190, protein: 10, reqAt: "2026-11-04T08:00:00.000Z", at: "2026-11-04T09:00:00.000Z", auto: true });
    d4.updatedAt = "2026-11-04T09:00:00.000Z";
    remoteDocs = { "profile/days/2026-11-04": d4 };
    await pg.evaluate(([k, v]) => localStorage.setItem(k, v), [k4, JSON.stringify(d4)]);
    let puts = 0; await pg.route("https://api.github.com/repos/a/b/contents/**", (r) => { if (r.request().method() === "PUT" && !r.request().url().includes("/photos/")) puts++; return r.fallback(); });
    await pg.reload(); await pg.waitForTimeout(1500);
    await openSettings(); await pg.click("#syncNowBtn"); await pg.waitForTimeout(4000);
    const p0 = puts; await pg.waitForTimeout(8000);
    const c4 = JSON.parse(await pg.evaluate((k) => localStorage.getItem(k), k4)).meals.find((m) => m.id === "coffee");
    check(c4 && c4.kcal === 190 && c4.label === "Cappuccino (2 Portionen)", "a corrected fixed entry is not reset to the standard");
    check(puts === p0, "no sync loop after the correction (" + p0 + " uploads, then " + (puts - p0) + " more in 8 s)");
  }
  check(own.fAt && own.fAt.steps === own.updatedAt && own.fAt.inclineSteps === own.updatedAt, "own changes get a stamp per field (" + JSON.stringify(own.fAt) + ")");
  }],
  ["E-einstellungen", async ({ pg, errors, openSettings, check }) => {
  // settings tab: numbers with defaults (3.59)
  await openSettings();
  const prof0 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
  check(prof0.eventKcal === 3000 && prof0.kcalPerKg === 7000 && !prof0.baseKcalManual, "defaults stay as before");
  await pg.fill("#pEvent", "2500"); await pg.fill("#pKcalKg", "6000"); await pg.fill("#pBase", "2400"); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const prof1 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
  check(prof1.eventKcal === 2500 && prof1.kcalPerKg === 6000 && prof1.baseKcal === 2400 && prof1.baseKcalManual === 2400, "extended numbers can be set and are saved");
  await pg.fill("#pEvent", ""); await pg.fill("#pKcalKg", ""); await pg.fill("#pBase", ""); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const prof2 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
  check(prof2.eventKcal === 3000 && prof2.kcalPerKg === 7000 && !prof2.baseKcalManual && prof2.baseKcal !== 2400, "empty fields return to the defaults and the automatic base");
  // step goals editor (3.59)
  await openSettings();
  const goals0 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")).stepGoals || []);
  check((await pg.$$("#stepGoalList > div")).length === goals0.length, "step goal rows show the stored goals");
  await pg.click("#stepGoalAdd"); await pg.waitForTimeout(300); // the new row is saved at once and drawn again
  const rows = await pg.$$("#stepGoalList > div"), last = rows[rows.length - 1];
  const ins = await last.$$("input"); await ins[0].fill("2026-12-01"); await ins[1].fill("20000"); await ins[2].fill("12000");
  await pg.fill("#pFullDays", "4"); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const sg3 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
  check(sg3.stepGoals.some((g) => g.from === "2026-12-01" && g.steps === 20000 && g.min === 12000) && sg3.stepFullDays === 4, "step goal and full days per week are saved " + JSON.stringify([sg3.stepGoals, sg3.stepFullDays]));
  await pg.click("#stepGoalList > div:last-child button"); await pg.fill("#pFullDays", ""); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const sg4 = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
  check(sg4.stepGoals.length === goals0.length && sg4.stepFullDays === 5, "removing the row and clearing full days restores the standard");
  // 3.79: step goals are saved without "Speichern"; unsaved settings survive a profile update (sync)
  { const prof = () => pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
    await pg.fill("#pEvent", "3500");
    await pg.click("#stepGoalAdd"); await pg.waitForTimeout(300);
    const r2 = await pg.$$("#stepGoalList > div"), i2 = await r2[r2.length - 1].$$("input");
    await i2[0].fill("2026-12-07"); await i2[1].fill("17000"); await i2[1].press("Tab"); await pg.waitForTimeout(400);
    check((await prof()).stepGoals.some((g) => g.from === "2026-12-07" && g.steps === 17000), "a step goal is saved as soon as the field is left");
    check((await pg.inputValue("#pEvent")) === "3500" && /Ungespeicherte Änderungen/.test(await pg.textContent("#pStatus2")) && (await prof()).eventKcal === 3000, "unsaved settings are not reset by a profile update");
    await pg.fill("#pEvent", ""); await pg.click("#pSave2"); await pg.waitForTimeout(400);
    await pg.click("#stepGoalList > div:last-child button"); await pg.waitForTimeout(400);
    check((await prof()).stepGoals.length === goals0.length && (await prof()).eventKcal === 3000, "removing a step goal is saved right away"); }
  // fixed daily entries (3.59)
  await openSettings();
  const fxRows = await pg.$$eval("#fixedBox input[type=text]", (e) => e.map((x) => x.value));
  check(fxRows.includes("Cappuccino"), "existing coffee setting shows up as a fixed entry");
  const dayMeals = (d) => pg.evaluate((k) => (JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/" + k) || "{}").meals || []).map((m) => m.label), d);
  const before04 = await dayMeals("2026-11-04"), before03 = await dayMeals("2026-11-03");
  await pg.click("#fixedBox button.btn:first-of-type");
  const lastRow = (await pg.$$("#fixedBox > div.small"))[1];
  const fi = await lastRow.$$("input"); await fi[0].fill("Skyr Test"); await fi[1].fill("1"); await fi[2].fill("150"); await fi[3].fill("25");
  await pg.click("#pSave2"); await pg.waitForTimeout(400);
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(600);
  const after04 = await dayMeals("2026-11-04"), after03 = await dayMeals("2026-11-03");
  check(after04.filter((x) => x === "Skyr Test").length === 1, "a new fixed entry appears once on today");
  check(JSON.stringify(after03) === JSON.stringify(before03) && before04.every((x) => after04.includes(x)), "earlier days and existing entries stay untouched");
  await openSettings();
  await (await pg.$$("#fixedBox > div.small button.x"))[1].click(); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(600);
  check(!(await dayMeals("2026-11-04")).includes("Skyr Test"), "removing a fixed entry removes it from today");
  // day types (3.59)
  await openSettings();
  const optsBefore = await pg.$$eval("#dayType option", (o) => o.map((x) => x.value));
  await pg.click("#typeAdd");
  const trows = await pg.$$("#typeBox > div"); await (await trows[trows.length - 1].$("input")).fill("Urlaub");
  await pg.selectOption('#typeWeek select[aria-label="Sonntag"]', { label: "Urlaub" });
  await pg.click("#pSave2"); await pg.waitForTimeout(400);
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(500);
  const optsAfter = await pg.$$eval("#dayType option", (o) => o.map((x) => x.textContent));
  const sunType = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")).dayTypeWeek[6]);
  check(optsBefore.length === 4 && optsAfter.includes("Urlaub") && /^T\d/.test(sunType), "own day type is offered and can be the standard for a weekday");
  await openSettings();
  await (await (await pg.$$("#typeBox > div")).pop().$("button.x")).click(); await pg.click("#pSave2"); await pg.waitForTimeout(400);
  const profT = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile")));
  check((profT.dayTypes || []).every((x) => ["HO", "Büro", "WE", "Frei"].includes(x.id)) && profT.dayTypeWeek[6] === "WE", "removing an own day type resets the weekday standard");
  }],
  ["F-datensicherheit", async ({ pg, errors, openSettings, check }) => {
    await pg.fill("#mealText", "Testessen"); await pg.fill("#manKcal", "300"); await pg.fill("#manProt", "20"); await pg.click("#manAdd"); await pg.waitForTimeout(200);
  // data safety (3.57): journal, stale in-memory copy, restored preview
  await pg.click("nav.tabs a[data-tab=heute]"); await pg.waitForTimeout(150);
  const jr = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:journal") || "[]"));
  check(jr.some((x) => x.kind === "add" && /Testessen/.test(x.label)), "journal records every added entry");
  await pg.evaluate(() => { const k = "kurs:data/users/local/profile/days/2026-11-04", d = JSON.parse(localStorage.getItem(k)); d.meals.push({ id: "zz1", label: "Nur im Speicher", kcal: 111, protein: 7 }); localStorage.setItem(k, JSON.stringify(d)); });
  await pg.fill("#mealText", "Neuer Eintrag"); await pg.fill("#manKcal", "50"); await pg.fill("#manProt", "1"); await pg.click("#manAdd"); await pg.waitForTimeout(500);
  const stored = await pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")).meals.map((m) => m.label));
  check(stored.includes("Nur im Speicher") && stored.includes("Neuer Eintrag"), "saving never drops an entry that exists only in storage");
  await pg.evaluate(() => localStorage.setItem("kurs:pendingEst", JSON.stringify({ items: [{ label: "Wiederhergestellt Juit", kcal: 640, protein: 30 }], note: "", day: "2026-11-04" })));
  await pg.reload(); await pg.waitForTimeout(1200);
  check(await pg.$eval("#estPreview", (e) => !e.hidden) && /Wiederhergestellt Juit/.test(await pg.textContent("#estList")), "unaccepted estimate survives a restart");
  await pg.click("#estAccept"); await pg.waitForTimeout(500);
  const acc = await pg.evaluate(() => [JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/2026-11-04")).meals.map((m) => m.label), localStorage.getItem("kurs:pendingEst")]);
  check(acc[0].includes("Wiederhergestellt Juit") && acc[1] === null, "restored estimate is saved on accept and the copy is removed");
  // drafts survive a restart (3.58)
  await pg.fill("#mealText", "Entwurf bleibt"); await pg.fill("#manKcal", "123"); await pg.waitForTimeout(100);
  await pg.reload(); await pg.waitForTimeout(1200);
  check((await pg.inputValue("#mealText")) === "Entwurf bleibt" && (await pg.inputValue("#manKcal")) === "123", "typed draft survives a restart");
  await pg.fill("#mealText", ""); await pg.fill("#manKcal", ""); await pg.waitForTimeout(100);
  await pg.reload(); await pg.waitForTimeout(1200);
  check((await pg.inputValue("#mealText")) === "", "cleared field stays cleared after a restart");
  // failed upload: the entry stays marked as not uploaded
  await pg.evaluate(() => { localStorage.setItem("kurs:syncRepo", "x/y"); localStorage.setItem("kurs:syncToken", "t"); });
  await pg.reload(); await pg.waitForTimeout(1500);
  await pg.fill("#mealText", "Offline Eintrag"); await pg.fill("#manKcal", "20"); await pg.fill("#manProt", "1"); await pg.click("#manAdd"); await pg.waitForTimeout(2500);
  check(await pg.evaluate(() => !!localStorage.getItem("kurs:dirtyAt")), "entry stays marked as not uploaded after a failed upload");
  }],
  ["W-widget-peek", async ({ pg, check }) => {
    // 3.104: the widget opens the page unseen: it reads GitHub and the phone steps, reports the numbers and writes nothing
    const calls = [];
    const remote = { "profile/days/2026-11-04": { date: "2026-11-04", dayType: "HO", meals: [{ id: "r9", label: "Claude-Eintrag", kcal: 777, protein: 5 }], updatedAt: "2026-11-04T16:00:00.000Z" } };
    let status = 200;
    await pg.route("https://api.github.com/repos/a/b/contents/**", (r) => { calls.push(r.request().method());
      return r.fulfill(status === 200 ? { status, contentType: "application/json", body: JSON.stringify({ sha: "s1", content: Buffer.from(JSON.stringify({ app: "weightplan", docs: remote })).toString("base64") }) } : { status, body: "{}" }); });
    await pg.evaluate(() => { localStorage.setItem("kurs:syncRepo", "a/b"); localStorage.setItem("kurs:syncToken", "t"); localStorage.setItem("kurs:syncLast", "2026-11-04T08:00:00.000Z"); });
    const kin0 = Number((await pg.textContent("#gKcal")).replace(/\./g, ""));
    await pg.addInitScript(() => { if (sessionStorage.peekOff) return; window.__w = []; window.__done = 0; window.WeightplanAndroid = { peek: () => true, getVersion: () => "3.104", phoneSteps: () => JSON.stringify({ "2026-11-04": 4321 }), phoneSetup: () => {}, phoneRefresh: () => {}, widgetData: (j) => window.__w.push(JSON.parse(j)), peekDone: () => { window.__done++; } }; });
    const dump = () => pg.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
    const before = await dump();
    await pg.reload(); await pg.waitForFunction(() => window.__done > 0, null, { timeout: 8000 });
    const w = await pg.evaluate(() => window.__w[window.__w.length - 1]);
    check(w && w.kin === kin0 + 777, "unseen page counts the entry from GitHub (" + kin0 + " → " + (w && w.kin) + ")");
    check(w && w.steps >= 4321 && w.goal > 0 && w.days.find((x) => x.d === "2026-11-04").bal === w.kin - w.out, "unseen page counts the phone steps (" + (w && w.steps + " / " + w.goal) + ")");
    check(w && w.at === Date.parse("2026-11-04T17:00:00Z"), "numbers carry the time of the sync");
    await pg.waitForTimeout(1200);
    check(calls.length > 0 && calls.every((m) => m === "GET") && (await dump()) === before && await pg.evaluate(() => window.__done) === 1, "unseen page writes nothing, neither on the phone nor on GitHub (" + calls.join(",") + ")");
    // no connection: the stored numbers with the time of the last sync, and still an end
    status = 500; await pg.reload(); await pg.waitForFunction(() => window.__done > 0, null, { timeout: 8000 });
    const w2 = await pg.evaluate(() => window.__w[window.__w.length - 1]);
    check(w2 && w2.kin === kin0 && w2.at === Date.parse("2026-11-04T08:00:00Z") && (await dump()) === before, "without a connection: stored numbers, time of the last sync");
  }],
  ["X-normalmodus", async ({ pg, openSettings, check }) => {
    // 4.0: an invitation instead of an own key and GitHub; the app does the checks and weekly tasks itself
    const asks = [], code = "test-code-1234567", H = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    let limit = false, broken = false, foreign = 0;
    const json = (r, status, b) => r.fulfill({ status, headers: H, contentType: "application/json", body: JSON.stringify(b) });
    const claude = (r, o) => json(r, 200, { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(o) }] });
    await pg.route("https://api.anthropic.com/**", (r) => { foreign++; return r.abort(); });
    await pg.route("https://srv.example.workers.dev/**", (r) => {
      const q = r.request(), h = q.headers(); if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: H });
      if (h["x-invite"] !== code) return json(r, 401, { error: { type: "bad_code", message: "x" } });
      if (q.url().endsWith("/v1/status")) return json(r, 200, { name: "Anna", used: 3, limit: 10 });
      const content = JSON.parse(q.postData()), t = content[content.length - 1].text, kind = h["x-kind"];
      const what = /zweite, unabhängige Instanz/.test(t) ? "check" : /Korrigiere einen Eintrag/.test(t) ? "answer" : /Erledige ihren Wunsch/.test(t) ? "wish" : /passt den Wochen-Mahlzeitenplan/.test(t) ? "plan" : /Werte die folgende Woche aus/.test(t) ? "review" : /abgeschlossenen Tag/.test(t) ? "day" : "estimate";
      asks.push({ what, kind, t, images: content.length - 1, max: h["x-max-tokens"] });
      if (limit) return json(r, 429, { error: { type: "day_limit", message: "x" } });
      if (broken) return json(r, 200, { stop_reason: "end_turn", content: [{ type: "text", text: "kein json" }] });
      if (what === "check") return claude(r, { items: [{ nr: 1, kcal: 520, protein: 31 }, { nr: 2, kcal: 900, protein: 40, parts: [{ name: "Nudeln", grams: 200, kcal: 700, protein: 30 }], note: "Die Portion ist größer." }, { nr: 3, kcal: 50, protein: 1, note: "zu hoch", q: "Wie viel war es?" }, { nr: 99, kcal: 1, protein: 1 }] });
      if (what === "answer") return claude(r, { label: "Kuchen, 80 g", kcal: 280, protein: 4, note: "80 g gerechnet." });
      if (what === "wish") return claude(r, { status: "done", reply: "Ich habe den Kaffee nachgetragen.", change: [], add: [{ date: "2026-11-04", label: "Kaffee mit Milch", kcal: 40, protein: 2 }], remove: [], types: [{ date: "2026-11-03", type: "Büro" }, { date: "2026-11-02", type: "Unsinn" }], plan: "" });
      if (what === "plan") return claude(r, { summary: "ok", plan: { days: [{ date: "2026-11-05", meals: [{ slot: "Abend", name: "Linsencurry", detail: "80 g Linsen", kcal: 600, protein: 35, cook: true, parts: [] }] }], swaps: [] } });
      if (what === "review") return claude(r, { summary: "Gute Woche.", good: ["a"], notice: [], tips: ["b"] });
      if (what === "day") return claude(r, { summary: "Guter Tag.", tip: "Weiter so." });
      return claude(r, { seen: "", items: [{ label: "Apfel", kcal: 80, protein: 0 }], note: "" });
    });
    const day = (d) => pg.evaluate((k) => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/days/" + k) || "null"), d);
    const plan = () => pg.evaluate(() => JSON.parse(localStorage.getItem("kurs:data/users/local/profile/plans/2026-11-02") || "null"));
    // a new person: the profile tab opens with the invitation on top
    const saved = await pg.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } localStorage.clear(); return o; });
    await pg.reload(); await pg.waitForTimeout(500);
    check(await pg.isVisible("#inviteBox") && await pg.isVisible("#profileForm"), "a new person sees the invitation field and the profile form");
    await pg.fill("#inviteIn", "irgendwas"); await pg.click("#inviteSave");
    check(/keine vollständige Einladung/.test(await pg.textContent("#inviteStatus")), "an incomplete invitation is explained");
    await pg.fill("#inviteIn", "srv.example.workers.dev/falscher-code-1"); await pg.click("#inviteSave"); await pg.waitForTimeout(300);
    check(/kennt diesen Code nicht/.test(await pg.textContent("#inviteStatus")) && !(await pg.evaluate(() => localStorage.getItem("kurs:invite"))), "a wrong code is not stored");
    await pg.fill("#inviteIn", " https://srv.example.workers.dev/" + code + "/ "); await pg.click("#inviteSave"); await pg.waitForTimeout(400);
    check(!(await pg.isVisible("#inviteBox")) && /Verbunden als Anna/.test(await pg.textContent("#pStatus")), "the right invitation connects");
    await pg.waitForTimeout(300); check(asks.length === 0, "without a profile nothing is asked by itself");
    // with data: yesterday's entries are checked, week review and plan are made
    await pg.evaluate((o) => { const inv = localStorage.getItem("kurs:invite"); localStorage.clear(); for (const k in o) localStorage.setItem(k, o[k]); localStorage.setItem("kurs:invite", inv);
      localStorage.removeItem("kurs:data/users/local/profile/plans/2026-11-02");
      for (const x of ["2026-10-28", "2026-10-29", "2026-10-30"]) localStorage.setItem("kurs:data/users/local/profile/days/" + x, JSON.stringify({ date: x, dayType: "HO", updatedAt: x + "T20:00:00.000Z", meals: [{ id: "z" + x, label: "Essen", kcal: 1900, protein: 100 }] }));
      const px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      const est = { nutr: { fat: 10 }, parts: [{ name: "Nudeln", grams: 100, kcal: 300, protein: 10 }] };
      localStorage.setItem("kurs:data/users/local/profile/days/2026-11-03", JSON.stringify({ date: "2026-11-03", dayType: "HO", updatedAt: "2026-11-03T20:00:00.000Z", meals: [
        { id: "m1", label: "Brot", kcal: 500, protein: 30, ...est }, { id: "m2", label: "Pasta", kcal: 600, protein: 25, ...est, photo: px }, { id: "m3", label: "Kuchen", kcal: 400, protein: 5 }, { id: "m4", label: "Wartet", kcal: 0, protein: 0, pending: true }] })); }, saved);
    await pg.reload(); await pg.waitForTimeout(6500); const tm = await day("2026-11-03");
    const by = (id) => tm.meals.find((m) => m.id === id), q1 = asks.find((a) => a.what === "check");
    check(q1 && q1.images === 1 && !/Wartet/.test(q1.t) && asks.filter((a) => a.what === "check").length === 1, "yesterday's entries are checked once, with photo, without waiting ones");
    check(by("m1").kcal === 520 && !by("m1").qa && by("m1").parts[0].kcal === 312, "a difference below 7 % is adjusted without a note, parts follow");
    check(by("m2").kcal === 900 && /600 → 900 kcal\. Die Portion/.test(by("m2").qa.note) && by("m2").parts[0].grams === 200, "a larger difference is corrected and explained");
    check(by("m3").kcal === 400 && !by("m3").qa.note && by("m3").qa.q === "Wie viel war es?" && tm.qsAt, "own values stay, Claude only asks");
    check(asks.every((a) => a.kind === "auto") && (await plan()).days[0].meals[0].name === "Linsencurry", "the plan of the week is made, all by automatic requests (" + asks.map((a) => a.what).join(",") + ")");
    const revs = await pg.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("/days/") && JSON.parse(localStorage.getItem(k)).review).length);
    check(revs === 1 && asks.filter((a) => a.what === "review").length === 1, "last week has a review");
    const n1 = asks.length; await pg.reload(); await pg.waitForTimeout(5500); check(asks.length === n1, "nothing is asked twice after a restart");
    // answer to the question and a free wish are worked on right away
    await pg.click("nav.tabs a[data-tab=heute]"); await pg.click("#prevDay"); await pg.waitForTimeout(200);
    await pg.fill("#mealList .qain", "80 g"); await pg.click('#mealList [data-qa="send"]'); await pg.waitForTimeout(900);
    const m3 = (await day("2026-11-03")).meals.find((m) => m.id === "m3");
    check(m3.kcal === 280 && m3.label === "Kuchen, 80 g" && /Nach deiner Antwort „80 g“: 400 → 280/.test(m3.qa.note) && !m3.qa.q, "the answer corrects the entry");
    await pg.click("#wishBox > summary"); await pg.fill("#wishText", "Trag noch einen Kaffee nach"); await pg.click("#wishSend"); await pg.waitForTimeout(900);
    const td = await day("2026-11-04"); check(td.meals.filter((m) => m.label === "Kaffee mit Milch").length === 1 && td.wishes[0].status === "done" && /nachgetragen/.test(td.wishes[0].reply) && (await day("2026-11-03")).dayType === "Büro", "a wish is done and answered, a day type can be changed");
    check(asks[asks.length - 1].kind === "user", "a wish counts as an own request");
    // estimate, limit and an unusable answer
    await pg.click("#nextDay"); await pg.fill("#mealText", "Apfel"); await pg.click("#sendBtn"); await pg.waitForTimeout(500);
    check(await pg.isVisible("#estPreview") && asks[asks.length - 1].kind === "user", "the estimate goes through the server");
    limit = true; await pg.fill("#mealText", "Birne"); await pg.click("#sendBtn"); await pg.waitForTimeout(500);
    check(/Tageslimit/.test(await pg.textContent("#estStatus")) && await pg.inputValue("#mealText") === "Birne", "the day limit is explained and the text stays");
    limit = false; broken = true; await pg.fill("#wishText", "Kaputt"); await pg.click("#wishSend"); await pg.waitForTimeout(900);
    const nb = asks.length; check(/noch offen/.test(await pg.textContent("#wishStatus")) && (await day("2026-11-04")).wishes[1].status === "open", "a failed wish stays open and says so");
    await pg.waitForTimeout(1500); check(asks.length === nb, "a failed task is not repeated at once"); broken = false;
    await openSettings(); await pg.waitForTimeout(300);
    check(/Anna\. Heute 3 von 10/.test(await pg.textContent("#srvInfo")) && await pg.isChecked("#srvAuto"), "settings show the connection and the requests of the day");
    // admin: with GitHub or an own key the server is never used, even if an invitation is stored
    const n2 = asks.length; await pg.evaluate(() => { localStorage.setItem("kurs:syncRepo", "a/b"); localStorage.setItem("kurs:syncToken", "t"); localStorage.setItem("kurs:apiKey", "sk-test"); const k = "kurs:data/users/local/profile/days/2026-11-03", d = JSON.parse(localStorage.getItem(k)); delete d.qsAt; delete d.dayReport; localStorage.setItem(k, JSON.stringify(d)); });
    await pg.reload(); await pg.waitForTimeout(5500); await openSettings();
    check(asks.length === n2 && !(await pg.isVisible("#srvBox")) && await pg.isVisible("#syncRepo") && !(await day("2026-11-03")).qsAt, "admin mode: no server, no automatic check");
    check(foreign > 0 && await pg.evaluate(() => { location.hash = "#profil"; return new Promise((r) => setTimeout(() => r(document.getElementById("inviteBox").hidden), 200)); }), "admin mode uses the own key, no invitation field");
  }],
];

(async () => {
  const html = fs.readFileSync(file, "utf8");
  check(html.lastIndexOf("</script>") > html.lastIndexOf("<script>"), "script block is complete (file not truncated)");
  const b = await chromium.launch();
  // every group gets its own browser context (own storage) and fixture, groups run side by side
  const runGroup = async ([name, body]) => {
    const pg = await b.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    const gcheck = (ok, msg) => check(ok, "[" + name.split("-")[0] + "] " + msg);
    const openSettings = async () => { await pg.click("nav.tabs a[data-tab=einstellungen]"); await pg.waitForSelector("#view-einstellungen", { state: "visible", timeout: 3000 }); await pg.evaluate(() => document.querySelectorAll("#view-einstellungen details").forEach((d) => { d.open = true; })); };
    pg.on("pageerror", (e) => errors.push(e.message));
    pg.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await pg.route("https://api.github.com/**", (r) => r.fulfill({ status: 404, body: "{}" }));
    await pg.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
    await pg.clock.setFixedTime(new Date("2026-11-04T18:00:00+01:00"));
    await pg.goto("file://" + file);
    await pg.evaluate((d) => { for (const [k, v] of Object.entries(d)) localStorage.setItem("kurs:data/users/local/" + k, JSON.stringify(v)); }, fixture);
    await pg.reload(); await pg.waitForTimeout(1200);
    try { await body({ pg, errors, openSettings, check: gcheck }); }
    catch (e) { gcheck(false, "group crashed: " + String(e.message).split("\n").slice(0, 3).join(" ")); }
    gcheck(errors.length === 0, "no script errors" + (errors.length ? ": " + errors.join(" | ") : ""));
    await pg.close();
  };
  await Promise.all((quick ? groups.slice(0, 1) : groups).map(runGroup));
  await b.close();
  if (fails.length) { console.log(`\n${fails.length} check(s) failed`); process.exit(1); }
  console.log("\nall checks passed");
  // stamp for release.js: only a full run of the built page counts
  if (!process.argv.includes("--quick") && path.basename(file) === "kurs.html") {
    const h = require("crypto").createHash("sha256"); [file, __filename, path.join(__dirname, "fixture.json")].forEach((f) => h.update(fs.readFileSync(f)));
    fs.writeFileSync(path.join(__dirname, ".passed"), h.digest("hex"));
  }
})().catch((e) => { console.error(e); process.exit(1); });
