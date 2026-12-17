/* Capa de personalidad v2 sobre el shell de la maqueta: pared Blackwall con siluetas, glitch de la marca,
   barra RAM vertical (contexto de la sesión activa) y mini grafo de daemons en el chat con el panel lateral cerrado.
   No toca vistas ni diálogos: solo observa el DOM y llama a NET.go / NET.open. */
(function () {
  "use strict";
  const NET = window.NET;
  if (!NET) return;
  const { h } = NET;
  const $ = (s) => document.querySelector(s);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = (n) => Math.floor(Math.random() * n);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const GLY = "01ABCDEF<>/\\|=+*#%$";
  const WIDE = 1100;

  /* ---------- Blackwall: columnas de glifos, horizonte y siluetas rogue ---------- */
  const cv = $("#wall"), cx = cv.getContext("2d");
  let W = 0, H = 0, cols = [], rogues = [];

  /** Convierte un color #rrggbb en "r,g,b"; devuelve el fondo oscuro por defecto si no es hexadecimal. */
  function bgRgb() {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css("--bg"));
    return m ? m.slice(1).map((x) => parseInt(x, 16)).join(",") : "4,5,10";
  }
  function sizeWall() {
    W = cv.width = innerWidth; H = cv.height = innerHeight;
    cols = Array.from({ length: Math.ceil(W / 18) }, () => ({ y: Math.random() * H, v: 0.4 + Math.random() * 1.4 }));
    rogues = W < WIDE ? [] : Array.from({ length: 3 }, (_, i) => ({ x: W * (0.46 + i * 0.09) + rnd(20), w: 40 + rnd(50), h: H * (0.22 + Math.random() * 0.14), ph: Math.random() * 6 }));
    cx.fillStyle = "rgb(" + bgRgb() + ")"; cx.fillRect(0, 0, W, H);
  }
  function drawWall(t) {
    const wc = css("--wall");
    cx.fillStyle = "rgba(" + bgRgb() + ",0.22)"; cx.fillRect(0, 0, W, H);
    cx.font = "13px ui-monospace,monospace";
    cols.forEach((c, i) => {
      cx.fillStyle = "rgba(" + wc + "," + (0.12 + (c.y / H) * 0.24) + ")";
      cx.fillText(GLY[rnd(GLY.length)], i * 18, c.y);
      c.y += c.v * 6; if (c.y > H) { c.y = -20; c.v = 0.4 + Math.random() * 1.4; }
    });
    const g = cx.createLinearGradient(0, H * 0.55, 0, H);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(" + wc + ",0.28)");
    cx.fillStyle = g; cx.fillRect(0, H * 0.55, W, H * 0.45);
    rogues.forEach((r) => {
      const j = Math.sin(t / 700 + r.ph) * 3;
      cx.strokeStyle = "rgba(" + wc + ",0.4)"; cx.lineWidth = 1;
      cx.strokeRect(r.x + j, H - r.h, r.w, r.h);
      cx.fillStyle = "rgba(" + wc + ",0.07)"; cx.fillRect(r.x + j, H - r.h, r.w, r.h);
      cx.fillStyle = "rgba(" + wc + ",0.8)"; cx.fillRect(r.x + j + r.w * 0.25, H - r.h + 26, 6, 3); cx.fillRect(r.x + j + r.w * 0.6, H - r.h + 26, 6, 3);
    });
  }
  let last = 0;
  function loop(t) { if (t - last > 55) { drawWall(t); last = t; } requestAnimationFrame(loop); }
  function startWall() {
    sizeWall();
    if (reduce) { for (let i = 0; i < 40; i++) drawWall(i * 900); } else requestAnimationFrame(loop);
  }
  let rz = 0;
  addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { sizeWall(); if (reduce) for (let i = 0; i < 40; i++) drawWall(i * 900); }, 120); });
  startWall();
  new MutationObserver(() => { if (reduce) { sizeWall(); for (let i = 0; i < 40; i++) drawWall(i * 900); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-variant"] });

  /* ---------- Glitch ocasional de la marca (solo transform/opacity por pseudo-elementos) ---------- */
  const brand = $("#brand");
  function glitch() {
    brand.classList.add("run");
    setTimeout(() => brand.classList.remove("run"), 500);
    setTimeout(glitch, 7000 + rnd(6000));
  }
  if (!reduce) setTimeout(glitch, 3500);

  /* ---------- RAM vertical: contexto de la sesión activa ---------- */
  const ram = $("#ram"), seg = $("#seg"), ramN = $("#ram-n");
  const SEGS = 24;
  seg.append(...Array.from({ length: SEGS }, () => h("i")));
  let ramLast = -1;

  /** Porcentaje de contexto de la sesión activa; si no hay sesión, el de Claude en los datos de uso. */
  function ctxPct() {
    const st = NET.chat && NET.chat.cur ? NET.chat.cur() : null;
    const v = st && typeof st.ctx === "number" ? st.ctx : NET.D.usage.claude.ctx;
    return Math.max(0, Math.min(100, Math.round(v)));
  }
  function paintRam() {
    const p = ctxPct();
    if (p === ramLast) return;
    ramLast = p;
    const lit = Math.round((p / 100) * SEGS);
    [...seg.children].forEach((el, i) => { el.className = i < lit ? (i >= 20 ? "crit" : i >= 17 ? "hot" : "on") : ""; });
    ramN.textContent = p + "%";
    ram.setAttribute("aria-label", "RAM: contexto de la sesión al " + p + " %. Abrir Uso");
  }
  ram.addEventListener("click", () => NET.go("usage"));

  /* ---------- Mini grafo de daemons (solo chat con el panel lateral cerrado) ---------- */
  const core = $("#core"), svg = $("#core svg");
  const NS = "http://www.w3.org/2000/svg";
  const ME = [170, 150];
  const POS = { CN: [64, 58], RV: [270, 62], EX: [276, 244], AN: [64, 248] };
  const CLS = { work: "w", done: "d", err: "e" };
  const LBL = { work: "ACTIVO", done: "HECHO", err: "FLATLINE" };
  let packets = [], coreSig = "", raf = 0;

  const hex = (x, y, r) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i + Math.PI / 6; return (x + r * Math.cos(a)).toFixed(1) + "," + (y + r * Math.sin(a)).toFixed(1); }).join(" ");
  function sv(name, attrs, parent, text) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    (parent || svg).appendChild(e);
    return e;
  }
  /** Sesión cuyos daemons se inspeccionan: la activa si los tiene, si no la de demostración s2. */
  function daemonSession() {
    const sid = NET.state.session;
    return NET.chatData && NET.chatData.daemons(sid).length ? sid : "s2";
  }
  function openDaemon(d) { NET.open("agent", { id: d.id, sid: daemonSession() }); }

  function drawCore() {
    const list = NET.D.daemons.filter((d) => POS[d.id]);
    const sig = list.map((d) => d.id + d.st).join("|");
    if (sig === coreSig) return;
    coreSig = sig;
    NET.clear(svg);
    packets = [];
    sv("circle", { class: "ring", cx: ME[0], cy: ME[1], r: 62 });
    list.forEach((d) => {
      const p = POS[d.id], s = CLS[d.st] || "d";
      sv("line", { class: s === "e" ? "lk bad" : s === "w" ? "lk on" : "lk", x1: ME[0], y1: ME[1], x2: p[0], y2: p[1] });
      if (s === "w") packets.push({ p, t: Math.random(), c: sv("circle", { class: "pk", r: 3, cx: 0, cy: 0 }) });
    });
    list.forEach((d) => {
      const p = POS[d.id], s = CLS[d.st] || "d";
      const g = sv("g", { class: "nd " + s, role: "button", tabindex: "0", "aria-label": d.id + " " + d.name + ": " + d.task + ". Inspeccionar" });
      g.addEventListener("click", () => openDaemon(d));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDaemon(d); } });
      sv("polygon", { class: "hx", points: hex(p[0], p[1], 24) }, g);
      sv("text", { class: "id", x: p[0], y: p[1] + 4 }, g, d.id);
      sv("text", { class: "nm", x: p[0], y: p[1] + 44 }, g, d.name.toUpperCase());
      sv("text", { class: "st", x: p[0], y: p[1] + 60 }, g, LBL[d.st] || "");
    });
    const me = sv("g", { class: "me" });
    sv("polygon", { class: "hx", points: hex(ME[0], ME[1], 34) }, me);
    sv("path", { class: "eye", d: "M150 150 Q170 134 190 150 Q170 166 150 150Z" }, me);
    sv("circle", { class: "pupil", cx: ME[0], cy: ME[1], r: 5 }, me);
  }
  function movePackets(t) {
    packets.forEach((k) => {
      const q = (t / 1600 + k.t) % 1;
      k.c.setAttribute("transform", "translate(" + (ME[0] + (k.p[0] - ME[0]) * q).toFixed(1) + "," + (ME[1] + (k.p[1] - ME[1]) * q).toFixed(1) + ")");
    });
    raf = core.hidden || reduce ? 0 : requestAnimationFrame(movePackets);
  }
  function syncCore() {
    const on = innerWidth > WIDE && NET.state.view === "chat" && !!$("#stage .cv.side-off:not([data-lay=zen])");
    document.body.classList.toggle("has-core", on);
    if (core.hidden === !on) return;
    core.hidden = !on;
    if (on) { drawCore(); if (!raf) raf = requestAnimationFrame(movePackets); }
  }

  /* ---------- Sincronización ---------- */
  let pend = 0;
  function sync() { pend = 0; paintRam(); syncCore(); }
  const queue = () => { if (!pend) pend = requestAnimationFrame(sync); };
  new MutationObserver(queue).observe($("#stage"), { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "data-view", "data-lay"] });
  addEventListener("resize", queue);
  setInterval(queue, 1000);
  const go = NET.go;
  NET.go = function (id, arg) { const r = go.call(NET, id, arg); queue(); return r; };
  queue();
})();
