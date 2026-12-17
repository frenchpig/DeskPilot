/* Demo de la piel «net». Datos simulados; nada se conecta al backend. */
const $ = (s) => document.querySelector(s);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

const TREE = [
  ["g", "Proyectos"],
  ["p", "api-core", "w", true],
  ["p", "landing", "ok"],
  ["p", "infra", "e"],
  ["g", "Sesiones · api-core"],
  ["s", "sesión 1 · refactor auth", "p", true],
  ["s", "sesión 2 · tests", "ok"],
  ["g", "Misiones"],
  ["s", "breach: migrar esquema", "w"],
];
const DAEMONS = [
  ["CN", "CONSTRUCTOR", "bash: pnpm build", "w", "ACTIVO"],
  ["RV", "REVISOR", "Read: src/auth.rs", "w", "ACTIVO"],
  ["EX", "EXPLORADOR", "listo · 14 archivos", "d", "HECHO"],
  ["AN", "ANALISTA", "turn_error: sin salida", "e", "FLATLINE"],
];
const BUF = [["ok", "E1"], ["ok", "E2"], ["cur", "E3"], ["", "E4"], ["", "E5"], ["", "E6"], ["", "E7"]];
const LOG = [
  ["u", "tú", "Refactoriza el middleware de auth y deja los tests en verde."],
  ["a", "agente", "Reviso el middleware actual y propongo el cambio en tres pasos."],
  ["t", "Read src/auth.rs"],
  ["t", "Grep «verify_token» · 6 coincidencias"],
  ["a", "agente", "El chequeo de expiración usa `<` en vez de `<=`. Lo corrijo y recompilo."],
];

function clock() { $("#clock").textContent = new Date().toTimeString().slice(0, 8); }
setInterval(clock, 1000); clock();

function renderTree() {
  $("#tree-l").innerHTML = TREE.map(([k, t, st, on]) =>
    k === "g" ? `<li class="g">${t}</li>`
      : `<li class="${on ? "on" : ""}"><i class="dot ${st || ""}"></i>${t}</li>`).join("");
}

function renderLog() {
  $("#log").innerHTML = LOG.map(([k, a, b]) => k === "t"
    ? `<div class="tool"><b>✔</b>${a}</div>`
    : `<div class="m ${k}"><div class="who">${a}</div><div>${b.replace(/`([^`]+)`/g, "<code>$1</code>")}</div></div>`).join("");
}

function renderDaemons() {
  $("#dm").innerHTML = DAEMONS.map(([i, n, t, s, st]) =>
    `<li class="${s}"><span class="ini">${i}</span><span><b>${n}</b><br><span class="lt">${t}</span></span><span class="st">${st}</span></li>`).join("");
  $("#daemonbar").innerHTML = '<span>DAEMONS</span>' + DAEMONS.map(([i, , , s]) => `<span class="c ${s}">${i}</span>`).join("");
  $("#dm-n").textContent = DAEMONS.filter((d) => d[3] === "w").length + " activos";
}

function renderBuf() {
  $("#buf").innerHTML = BUF.map(([c, t]) => `<span class="${c}">${t}</span>`).join("");
}

function renderRam(p) {
  $("#seg").innerHTML = Array.from({ length: 20 }, (_, i) => {
    const on = i < Math.round(p / 5);
    const cls = !on ? "" : i >= 17 ? "crit" : i >= 14 ? "hot" : "on";
    return `<i class="${cls}"></i>`;
  }).join("");
  $("#ram-big").textContent = p + "%";
  $("#ram-n").textContent = p + "%";
}

function glitch(el) {
  if (reduce) return;
  el.classList.remove("run"); void el.offsetWidth; el.classList.add("run");
}

function resolveIce(a) {
  const ice = $("#ice");
  if (ice.hidden) return;
  ice.classList.add("done");
  const ok = a !== "n";
  LOG.push(["t", ok ? "Bash: pnpm build · hackeo concedido" + (a === "s" ? " (regla de sesión)" : a === "a" ? " (regla permanente)" : "") : "Bash abortado por la persona"]);
  setTimeout(() => { ice.hidden = true; ice.classList.remove("done"); renderLog(); $("#log").scrollTop = 1e6; }, reduce ? 0 : 260);
  $("#rail-badge").hidden = true;
  const first = DAEMONS[0];
  if (!ok) { first[3] = "e"; first[2] = "abortado"; first[4] = "ABORTADO"; } else { first[2] = "build en curso"; }
  renderDaemons();
}

function setVariant(v) {
  document.documentElement.dataset.variant = v;
  document.querySelectorAll("#top .v button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  glitch($("#top b"));
}

function boot() {
  const lines = ["> jack-in…", "> enlace NET establecido", "> daemons: 4 registrados", "> ICE: 1 intrusión pendiente", "> listo."];
  const t = $("#boot-t"); let i = 0;
  if (reduce) { $("#boot").classList.add("off"); return; }
  const id = setInterval(() => {
    t.textContent += lines[i++] + "\n";
    if (i >= lines.length) { clearInterval(id); setTimeout(() => { $("#boot").classList.add("off"); glitch($("#top b")); }, 260); }
  }, 140);
}

document.querySelectorAll("#top .v button").forEach((b) => b.addEventListener("click", () => setVariant(b.dataset.v)));
document.querySelectorAll("#ice [data-a]").forEach((b) => b.addEventListener("click", () => resolveIce(b.dataset.a)));
document.querySelectorAll("#rail button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#rail button").forEach((x) => x.removeAttribute("aria-current"));
  b.setAttribute("aria-current", "true");
  const names = { net: "NETRUN // api-core / sesión 1", daemons: "DAEMONS // procesos activos", quick: "QUICKHACKS // macros", black: "BLACKWALL // intrusiones pendientes", ram: "RAM // contexto y cuota", deck: "CYBERDECK // apariencia" };
  $("#view-t").textContent = names[b.dataset.d];
}));
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if ("ysan".includes(k) && !e.ctrlKey && !e.metaKey && !e.altKey) resolveIce(k);
  if (k === "r") { const p = 60 + Math.floor(Math.random() * 35); renderRam(p); $("#purge").textContent = p >= 85 ? "purga de RAM en 10 s" : "relevo armado a 85%"; }
});

$("#tk").textContent = ["NET estable", "4 daemons registrados", "1 intrusión en cola", "relevo armado a 85%", "modo: pedir"].join("   ///   ").repeat(2);
renderTree(); renderLog(); renderDaemons(); renderBuf(); renderRam(62);
$("#ice").hidden = false;
boot();
