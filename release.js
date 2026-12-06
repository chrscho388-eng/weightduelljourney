// Ein Schritt für ein Release: bauen, prüfen, testen, Kopie ins Projekt, committen, pushen.
// node release.js "Commit-Nachricht"        (Trailer wie Co-Authored-By über die Umgebungsvariable RELEASE_TRAILER)
// node release.js "Nachricht" --no-push     (alles außer dem Push)
const fs = require("fs"), cp = require("child_process");
const run = (cmd, args) => { const r = cp.spawnSync(cmd, args, { stdio: "inherit", cwd: __dirname }); if (r.status) { console.error("Abbruch bei: " + [cmd, ...args].join(" ")); process.exit(1); } };
const msg = process.argv[2];
if (!msg || msg.startsWith("--")) { console.error('Aufruf: node release.js "Nachricht" [--no-push]'); process.exit(1); }
run("node", ["build.js"]);
run("node", ["lint.js"]);
// the full smoke test leaves a stamp (hash of kurs.html + tests); the same files are not tested twice
const stamp = () => require("crypto").createHash("sha256").update(fs.readFileSync(__dirname + "/kurs.html")).update(fs.readFileSync(__dirname + "/tests/smoke.js")).update(fs.readFileSync(__dirname + "/tests/fixture.json")).digest("hex");
let passed = ""; try { passed = fs.readFileSync(__dirname + "/tests/.passed", "utf8").trim(); } catch (e) {}
if (passed === stamp()) console.log("Tests für genau diesen Stand schon bestanden, übersprungen.");
else run("node", ["tests/smoke.js", "kurs.html"]);
const copy = "/mnt/project-files/abnehmplan/app/kurs.html";
if (fs.existsSync(copy)) { fs.copyFileSync("kurs.html", copy); run("cmp", ["kurs.html", copy]); console.log("Kopie nach " + copy + " geprüft"); }
run("git", ["add", "-A"]);
run("git", ["commit", "-q", "-m", msg + (process.env.RELEASE_TRAILER ? "\n\n" + process.env.RELEASE_TRAILER : "")]);
if (!process.argv.includes("--no-push")) run("git", ["push", "-u", "origin", "HEAD:main"]);
console.log("Release fertig. Danach: Artifact veröffentlichen, CI-Lauf prüfen.");
