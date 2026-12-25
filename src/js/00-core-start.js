(() => {
  const $ = (id) => document.getElementById(id);
  // The widget of the Android app opens this page unseen in the background (bridge with peek()) to get fresh numbers.
  // Then everything works on a copy of the storage and nothing is written, neither here nor on GitHub: the open app stays the only writer.
  const PEEK = (() => { const A = window.WeightplanAndroid; try { return !!(A && typeof A.peek === "function" && A.peek()); } catch (e) { return false; } })();
  const localStorage = !PEEK ? (() => { try { return window.localStorage; } catch (e) { return null; } })() : (() => {
    const m = new Map(), w = window.localStorage; for (let i = 0; i < w.length; i++) m.set(w.key(i), w.getItem(w.key(i)));
    return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  })();
