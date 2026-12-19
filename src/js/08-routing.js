  // ---- routing ----
  const VIEWS = ["heute", "woche", "verlauf", "plan", "profil", "einstellungen"];
  let shownView = null;
  // route() also runs when the profile changes or a sync reloads the data; the page only jumps to the top when the tab really changes
  function route() {
    let v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "heute";
    if (profileKnown && !hasProfile) v = "profil";
    document.querySelectorAll("[data-view]").forEach((s) => s.hidden = s.id !== "view-" + v);
    document.querySelectorAll("nav.tabs a").forEach((a) => { if (a.dataset.tab === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    // entering the plan tab: only today open again
    if (v === "plan" && typeof dayOpen === "object") { dayOpen = {}; document.querySelectorAll("details.planday").forEach((d) => { d.open = d.dataset.date === todayStr(); }); }
    if (v === "einstellungen") calibInfo();
    if (v !== "verlauf") clearCursor(); // the day line in the history charts goes away with the tab
    if (v !== shownView) window.scrollTo(0, 0);
    shownView = v;
  }
  window.addEventListener("hashchange", route);

