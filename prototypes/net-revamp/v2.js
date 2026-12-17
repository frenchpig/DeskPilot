/* NET v2: demo. Datos simulados; no hay conexión con el backend. */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (n) => Math.floor(Math.random() * n);
const GLY = "01ABCDEF<>/\\|=+*#%$";
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/* ---------- Blackwall: pared de glifos con horizonte y siluetas ---------- */
const cv = $("#wall"), cx = cv.getContext("2d");
let W = 0, H = 0, cols = [], rogues = [];
function sizeWall() {
  W = cv.width = innerWidth; H = cv.height = innerHeight;
  cols = Array.from({ length: Math.ceil(W / 18) }, () => ({ y: Math.random() * H, v: 0.4 + Math.random() * 1.4 }));
  rogues = W < 1100 ? [] : Array.from({ length: 3 }, (_, i) => ({ x: W * (0.46 + i * 0.09) + rnd(20), w: 40 + rnd(50), h: H * (0.22 + Math.random() * 0.14), ph: Math.random() * 6 }));
}
function drawWall(t) {
  const wc = css("--wall");
  cx.fillStyle = "rgba(4,5,10,0.22)"; cx.fillRect(0, 0, W, H);
  cx.font = "13px ui-monospace,monospace";
  cols.forEach((c, i) => {
    const x = i * 18;
    cx.fillStyle = `rgba(${wc},${0.10 + (c.y / H) * 0.22})`;
    cx.fillText(GLY[rnd(GLY.length)], x, c.y);
    c.y += c.v * 6; if (c.y > H) { c.y = -20; c.v = 0.4 + Math.random() * 1.4; }
  });
  const g = cx.createLinearGradient(0, H * 0.55, 0, H);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(${wc},0.28)`);
  cx.fillStyle = g; cx.fillRect(0, H * 0.55, W, H * 0.45);
  rogues.forEach((r) => {
    const j = Math.sin(t / 700 + r.ph) * 3;
    cx.strokeStyle = `rgba(${wc},0.35)`; cx.lineWidth = 1;
    cx.strokeRect(r.x + j, H - r.h, r.w, r.h);
    cx.fillStyle = `rgba(${wc},0.06)`; cx.fillRect(r.x + j, H - r.h, r.w, r.h);
    cx.fillStyle = `rgba(${wc},0.8)`; cx.fillRect(r.x + j + r.w * 0.25, H - r.h + 26, 6, 3); cx.fillRect(r.x + j + r.w * 0.6, H - r.h + 26, 6, 3);
  });
}
sizeWall(); addEventListener("resize", sizeWall);
cx.fillStyle = css("--bg") || "#04050a"; cx.fillRect(0, 0, W, H);
let last = 0;
function loop(t) { if (t - last > 55) { drawWall(t); last = t; } requestAnimationFrame(loop); }
if (reduce) { for (let i = 0; i < 40; i++) drawWall(i * 900); } else requestAnimationFrame(loop);

/* ---------- Texto con decodificado ---------- */
function decode(el, text, done) {
  if (reduce) { el.textContent = text; done && done(); return; }
  let i = 0;
  const id = setInterval(() => {
    i += 2;
    const rest = text.slice(i).replace(/\S/g, () => GLY[rnd(GLY.length)]).slice(0, 6);
    el.textContent = text.slice(0, i) + rest;
    if (i >= text.length) { clearInterval(id); el.textContent = text; done && done(); }
    feed.scrollTop = 1e6;
  }, 18);
}

/* ---------- Feed ---------- */
const feed = $("#feed");
function line(kind, tag, text, instant) {
  const d = document.createElement("div");
  d.className = "ln " + kind;
  d.innerHTML = (tag ? `<span class="tg">${tag}</span>` : "") + `<span class="tx"></span>`;
  feed.appendChild(d);
  const tx = d.querySelector(".tx");
  if (instant || kind === "t" || kind === "sys") tx.textContent = text; else decode(tx, text);
  feed.scrollTop = 1e6;
  return d;
}
function seed() {
  line("u", "TÚ", "Refactoriza el middleware de auth y deja los tests en verde.", true);
  line("a", "AGENTE // 0x01", "Reviso el middleware actual y propongo el cambio en tres pasos.", true);
  line("t", "", "leyendo src/auth.rs  ▮▮▮▮▮▮▮▮▮▮ ok", true);
  line("t", "", "buscando «verify_token»  ▮▮▮▮▮▮▮▮▮▮ 6 coincidencias", true);
  line("a", "AGENTE // 0x01", "El chequeo de expiración usa < en vez de <=. Lo corrijo y recompilo, pero necesito borrar dist/.", true);
  line("sys", "", "!! ICE detectado: el daemon CONSTRUCTOR pide ejecutar un comando de shell", true);
}

/* ---------- Grafo de daemons ---------- */
const NS = "http://www.w3.org/2000/svg";
const ME = [170, 150];
const DM = [
  { id: "CN", n: "CONSTRUCTOR", p: [58, 58], s: "w" },
  { id: "RV", n: "REVISOR", p: [284, 62], s: "w" },
  { id: "EX", n: "EXPLORADOR", p: [292, 244], s: "d" },
  { id: "AN", n: "ANALISTA", p: [48, 248], s: "e" },
];
const hex = (x, y, r) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i + Math.PI / 6; return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}`; }).join(" ");
const svg = $("#core svg");
const el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); (p || svg).appendChild(e); return e; };
let packets = [];
function drawGraph() {
  svg.innerHTML = "";
  packets = [];
  el("circle", { class: "ring", cx: 170, cy: 150, r: 62 });
  DM.forEach((d) => {
    const cls = d.s === "e" ? "lk bad" : d.s === "w" ? "lk on" : "lk";
    el("line", { class: cls, x1: ME[0], y1: ME[1], x2: d.p[0], y2: d.p[1] });
    if (d.s === "w") packets.push({ d, t: Math.random(), c: el("circle", { class: "pk", r: 3, cx: 0, cy: 0 }) });
    const g = el("g", { class: "nd " + d.s });
    el("polygon", { class: "hx", points: hex(d.p[0], d.p[1], 22) }, g);
    const t1 = el("text", { x: d.p[0], y: d.p[1] + 4 }, g); t1.textContent = d.id;
    const t2 = el("text", { x: d.p[0], y: d.p[1] + 40 }, g); t2.textContent = d.n;
    const t3 = el("text", { class: "st", x: d.p[0], y: d.p[1] + 54 }, g); t3.textContent = { w: "ACTIVO", d: "HECHO", e: "FLATLINE" }[d.s];
  });
  const me = el("g", { class: "me" });
  el("polygon", { class: "hx", points: hex(ME[0], ME[1], 34) }, me);
  el("path", { class: "eye", d: "M150 150 Q170 134 190 150 Q170 166 150 150Z" }, me);
  el("circle", { cx: 170, cy: 150, r: 5, fill: css("--bg") }, me);
}
function movePackets(t) {
  packets.forEach((k) => {
    const p = (t / 1600 + k.t) % 1;
    k.c.setAttribute("transform", `translate(${ME[0] + (k.d.p[0] - ME[0]) * p},${ME[1] + (k.d.p[1] - ME[1]) * p})`);
  });
  if (!reduce) requestAnimationFrame(movePackets);
}

/* ---------- RAM ---------- */
function ram(p) {
  const n = 24;
  $("#seg").innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < Math.round(p / 100 * n) ? (i >= 20 ? "crit" : i >= 17 ? "hot" : "on") : ""}"></i>`).join("");
  $("#ram-n").textContent = p + "%";
  $("#r-rel").textContent = p >= 85 ? "PURGA EN 10 s" : "ARMADO 85%";
}

/* ---------- Breach ---------- */
let seq = [], step = 0, grid = [], icePending = true;
const msg = (t, bad) => { const m = $("#bz-msg"); m.textContent = t; m.className = bad ? "bad" : ""; };
const CODES = ["1C", "55", "BD", "E9", "7A", "FF"];
function openBreach() {
  grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => CODES[rnd(6)]));
  const c1 = rnd(5), r2 = 1 + rnd(4); let c3 = rnd(5); if (c3 === c1) c3 = (c3 + 1) % 5;
  seq = [grid[0][c1], grid[r2][c1], grid[r2][c3]]; step = 0;
  $("#breach").hidden = false; $("#breach").classList.remove("off");
  paintBreach({ r: 0, c: null }); msg("elige una celda de la fila resaltada");
  $("#grid button.act")?.focus();
}
function paintBreach(from) {
  const used = paintBreach.used || (paintBreach.used = new Set());
  if (step === 0) used.clear();
  $("#grid").innerHTML = grid.map((row, r) => row.map((v, c) => {
    const act = step % 2 === 0 ? (r === from.r && step === 0 ? true : r === from.r) : c === from.c;
    const ok = (step === 0 ? r === 0 : step === 1 ? c === from.c : r === from.r) && !used.has(r + "," + c);
    return `<button data-r="${r}" data-c="${c}" class="${ok ? "act" : ""} ${used.has(r + "," + c) ? "used" : ""}" ${ok ? "" : "disabled"}>${v}</button>`;
  }).join("")).join("");
  $("#slots").innerHTML = seq.map((_, i) => `<span class="${i < step ? "f" : ""}">${i < step ? seq[i] : ""}</span>`).join("");
  $("#seq").innerHTML = seq.map((s, i) => `<div class="${i < step ? "ok" : i === step ? "cu" : ""}"><i>${s}</i><span class="d">${["abrir canal", "romper ICE", "inyectar permiso"][i]}</span></div>`).join("");
}
/** ¿Se puede completar la secuencia desde el paso `s` con la última celda en (r, c)? */
function canFinish(s, r, c, used) {
  if (s >= seq.length) return true;
  for (let i = 0; i < 5; i++) {
    const rr = s % 2 === 0 ? r : i, cc = s % 2 === 0 ? i : c;
    if (grid[rr][cc] !== seq[s] || used.has(rr + "," + cc)) continue;
    if (canFinish(s + 1, rr, cc, new Set(used).add(rr + "," + cc))) return true;
  }
  return false;
}
$("#grid").addEventListener("click", (e) => {
  const b = e.target.closest("button.act"); if (!b) return;
  const r = +b.dataset.r, c = +b.dataset.c, v = grid[r][c];
  if (v !== seq[step]) { $("#bz").classList.remove("shake"); void $("#bz").offsetWidth; $("#bz").classList.add("shake"); step = 0; paintBreach({ r: 0, c: null }); msg("código incorrecto: secuencia reiniciada", true); $("#grid button.act")?.focus(); return; }
  paintBreach.used.add(r + "," + c); step++;
  if (step >= seq.length) { resolve("y"); return; }
  if (!canFinish(step, r, c, paintBreach.used)) {
    step = 0; paintBreach({ r: 0, c: null }); msg("ruta sin salida: secuencia reiniciada", true); $("#grid button.act")?.focus(); return;
  }
  paintBreach({ r, c }); msg(step === 1 ? "ahora elige en la misma columna" : "ahora elige en la misma fila"); $("#grid button.act")?.focus();
});

function resolve(a) {
  if ($("#breach").hidden) return;
  $("#breach").classList.add("off");
  setTimeout(() => { $("#breach").hidden = true; }, reduce ? 0 : 260);
  icePending = false; $("#in").focus();
  const ok = a !== "n";
  line("t", "", ok ? `shell concedido${a === "s" ? " (regla de sesión)" : ""} · pnpm build en curso  ▮▮▮▮▯▯▯▯▯▯` : "shell abortado por la persona", true);
  if (!ok) line("a", "AGENTE // 0x01", "Entendido, no toco dist/. Intento compilar sin limpiar.");
  else setTimeout(() => line("a", "AGENTE // 0x01", "Build limpio. Los tests pasan. El fallo era el `<` del chequeo de expiración."), 900);
  DM[0].s = ok ? "w" : "e"; drawGraph();
  $("#r-ice").textContent = "0"; $("#r-ice").className = "k"; $("#bdg").hidden = true;
  glitch($("#brand"));
}
$$("#bz [data-a]").forEach((b) => b.addEventListener("click", () => resolve(b.dataset.a)));

/* ---------- Quickhacks, input y varios ---------- */
const QH = {
  1: () => { ram(Math.max(20, 62 - 25)); line("sys", "", ">> defrag: contexto compactado", true); },
  2: () => { glitch($("#brand")); line("sys", "", ">> reboot: sesión reiniciada con resumen del relevo", true); ram(18); },
  3: () => { line("t", "", "escaneando proyecto  ▮▮▮▮▮▮▮▮▮▮ 114 archivos", true); },
  4: () => { feed.innerHTML = ""; line("sys", "", ">> purga: historial visible limpiado (no se borra de disco)", true); },
};
$$("#qh button").forEach((b) => b.addEventListener("click", () => QH[b.dataset.q]()));
const REPLIES = ["Recibido. Lo reviso y te cuento qué encuentro.", "Eso toca tres archivos. ¿Lo hago en un worktree aparte?", "Hecho. Dejé los cambios sin commitear."];
$("#cmd").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#in").value.trim(); if (!v) return;
  line("u", "TÚ", v, true); $("#in").value = "";
  setTimeout(() => line("a", "AGENTE // 0x01", REPLIES[rnd(REPLIES.length)]), 400);
});
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const inBreach = !$("#breach").hidden;
  const k = e.key.toLowerCase();
  if (inBreach && "ysn".includes(k)) resolve(k);
  else if (inBreach && k === "escape") resolve("n");
  else if (!inBreach && document.activeElement.tagName !== "INPUT") {
    if ("1234".includes(k) && k) QH[k]();
    if (k === "r") ram(60 + rnd(35));
  }
});
const DOM = { net: "net", daemons: "daemons", quick: "quickhacks", black: "blackwall", ram: "ram", deck: "cyberdeck" };
$$("#nav button").forEach((b) => b.addEventListener("click", () => {
  $$("#nav button").forEach((x) => x.removeAttribute("aria-current"));
  b.setAttribute("aria-current", "true");
  const d = b.dataset.d; $("#dom").textContent = DOM[d];
  if (d === "black") { if (icePending) openBreach(); else line("sys", "", ">> blackwall: sin intrusiones pendientes", true); }
  else if (d === "ram") line("sys", "", ">> ram: " + $("#ram-n").textContent + " del contexto · relevo automático a 85%", true);
  else if (d === "daemons") line("sys", "", ">> daemons: " + DM.map((x) => x.id + "=" + x.s).join(" · "), true);
  else if (d === "quick") line("sys", "", ">> quickhacks: 1 defrag · 2 reboot · 3 escanear · 4 purgar", true);
}));
$$("#var button").forEach((b) => b.addEventListener("click", () => {
  document.documentElement.dataset.variant = b.dataset.v;
  $$("#var button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  glitch($("#brand")); if (!reduce) { cx.fillStyle = css("--bg"); cx.fillRect(0, 0, W, H); }
}));
function glitch(e) { if (reduce) return; e.classList.remove("run"); void e.offsetWidth; e.classList.add("run"); }
const clock = () => { $("#clock").textContent = new Date().toTimeString().slice(0, 8); };
setInterval(clock, 1000); clock();
$("#tk").textContent = ["NET estable", "4 daemons enlazados", "1 intrusión en cola", "relevo armado a 85%", "modo: pedir permiso"].join("   ///   ").concat("   ///   ").repeat(3);

function boot() {
  const L = ["> jack-in…", "> enlace NET establecido", "> daemons: 4 registrados", "> ICE: 1 intrusión pendiente"];
  const t = $("#boot-t"); let i = 0;
  if (reduce) { $("#boot").classList.add("off"); openBreach(); return; }
  const id = setInterval(() => {
    t.textContent += L[i++] + "\n";
    if (i >= L.length) { clearInterval(id); setTimeout(() => { $("#boot").classList.add("off"); glitch($("#brand")); setTimeout(openBreach, 1400); }, 240); }
  }, 150);
}
drawGraph(); movePackets(0); ram(62); seed(); boot();
