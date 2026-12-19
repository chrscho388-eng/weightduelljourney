  // ---- kcal per ingredient in the plan: meal.parts [{t, kcal, protein}] beside the detail line, recipe ingredients carry kcal/protein ----
  // detail stays the source for the shopping list; parts: [] means "checked, nothing to split" (e.g. tips for eating out)
  const IK_WISH = "kcal je Zutat ergänzen";
  const cleanPlanParts = (list) => list.slice(0, 20).map((p) => ({ t: String(p.t || "").slice(0, 120), kcal: Math.max(0, Math.round(+p.kcal || 0)), protein: Math.max(0, Math.round(+p.protein || 0)) })).filter((p) => p.t);
  const ikNum = (v) => v != null && v !== "" && isFinite(+v) ? Math.max(0, Math.round(+v)) : null;
  const ikMissing = (m) => (m.detail && !Array.isArray(m.parts)) || ((m.recipe && m.recipe.ingredients) || []).some((i) => i.kcal == null);
  const ikMeals = (p) => [...(p.days || []).flatMap((d, di) => (d.meals || []).map((m, mi) => ["d" + di + ":" + mi, m])), ...(p.swaps || []).map((m, si) => ["s:" + si, m])];
  function partsHtml(m) {
    if (!Array.isArray(m.parts) || !m.parts.length) return m.detail ? `<div class="detail">${esc(m.detail)}</div>` : "";
    const sum = m.parts.reduce((a, p) => a + (p.kcal || 0), 0);
    const off = m.kcal > 0 && Math.abs(sum - m.kcal) > m.kcal * 0.1;
    return `<ul class="detail parts">${m.parts.map((p) => `<li><span>${esc(p.t)}</span><span class="num">${fmt(p.kcal)} kcal</span></li>`).join("")}</ul>`
      + (off ? `<div class="detail small"><span class="pill warn">Zutaten zusammen ${fmt(sum)} kcal</span> statt ${fmt(m.kcal)} kcal</div>` : "");
  }
  // kcal of a recipe ingredient for 1 or 2 people (pot recipes list the whole pot, so no doubling)
  const ingKcal = (i, r, n) => i.kcal == null ? "" : ` <span class="muted num">· ${fmt(n === 2 && !isPot(r) ? i.kcal * 2 : i.kcal)} kcal</span>`;
  function ikPrompt(p) {
    const meals = ikMeals(p).filter(([, m]) => ikMissing(m)).map(([ref, m]) => ({ ref, name: m.name, kcal: m.kcal, protein: m.protein, detail: m.detail || "", ...(m.recipe && (m.recipe.ingredients || []).length ? { recipe: m.recipe.ingredients.map((i) => [i.amount, i.item].filter(Boolean).join(" ")) } : {}) }));
    return `Ergänze für einen Wochen-Mahlzeitenplan Kalorien und Eiweiß je Zutat (${IK_WISH}). Ändere keine Mengen und keine Zutaten.
Mahlzeiten als JSON:
${JSON.stringify(meals)}
- parts: die Zutaten aus detail einzeln, in derselben Reihenfolge, t = der Zutatentext aus detail (z. B. "150 g Hähnchenbrust"), dazu kcal und protein für genau diese Menge. Ist detail keine Zutatenliste (z. B. Tipps fürs Essen auswärts, Kantine ohne Mengen), dann parts: [].
- ing: nur wenn recipe da ist, für jede Rezeptzutat in derselben Reihenfolge kcal und protein für die angegebene Menge.
- Ganze Zahlen, je EIN Mittelwert. Die Summe soll nah an den kcal der Mahlzeit liegen.
Antworte nur mit JSON in genau dieser Form:
{"meals":{"<ref>":{"parts":[{"t":"…","kcal":0,"protein":0}],"ing":[{"kcal":0,"protein":0}]}}}`;
  }
  function ikApply(next, ans) {
    const byRef = Object.fromEntries(ikMeals(next));
    let n = 0;
    Object.entries((ans && ans.meals) || {}).forEach(([ref, a]) => {
      const m = byRef[ref]; if (!m || !a) return;
      if (Array.isArray(a.parts)) { m.parts = cleanPlanParts(a.parts); n++; }
      const ings = m.recipe && m.recipe.ingredients;
      if (Array.isArray(a.ing) && ings && a.ing.length === ings.length && ++n) ings.forEach((i, k) => { const kc = ikNum(a.ing[k] && a.ing[k].kcal), pr = ikNum(a.ing[k] && a.ing[k].protein); if (kc != null) { i.kcal = kc; if (pr != null) i.protein = pr; } });
    });
    return n;
  }
  function ikBoxHtml(p) {
    const miss = ikMeals(p).filter(([, m]) => ikMissing(m)).length;
    if (!miss || String(p.planChange || "").includes(IK_WISH)) return "";
    if (!sample && !requestMode()) return "";
    return `<div class="small ikbox" style="margin-top:12px">Bei ${miss === 1 ? "einer Mahlzeit fehlen" : miss + " Mahlzeiten fehlen"} die kcal je Zutat. `
      + (sample ? `<button class="btn ghost" type="button" data-ik="now" style="padding:4px 10px;font-size:13px">Jetzt ergänzen</button> ` : "")
      + (requestMode() ? `<button class="btn ghost" type="button" data-ik="later" style="padding:4px 10px;font-size:13px">An Claude senden (später)</button>` : "")
      + `<span class="status small"></span></div>`;
  }
  async function ikFill(btn) {
    const week = curPlan, plan = plans[week]; if (!plan || !base) return;
    const st = btn.parentElement.querySelector(".status");
    btn.parentElement.querySelectorAll("button").forEach((b) => b.disabled = true); st.classList.remove("err");
    try {
      const next = JSON.parse(JSON.stringify(plan));
      if (btn.dataset.ik === "later") next.planChange = (next.planChange ? next.planChange + " | " : "") + IK_WISH + ": parts je Mahlzeit und kcal/protein je Rezeptzutat, sonst nichts ändern";
      else {
        st.textContent = "Claude rechnet die Zutaten …";
        const n = ikApply(next, await sample.json(ikPrompt(plan), { modelTier: "default", ...tok(8000) }));
        if (!n) throw new Error("empty");
      }
      next.updatedAt = new Date().toISOString();
      await base.collection("plans").doc(week).set(next); plans[week] = next; renderPlan();
    } catch (e) {
      st.textContent = "Das hat nicht geklappt. " + aiErr(e) + " Versuch es noch einmal."; st.classList.add("err");
      btn.parentElement.querySelectorAll("button").forEach((b) => b.disabled = false);
    }
  }
