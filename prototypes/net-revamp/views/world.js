/* Modo Mundo (DECK): ciudad isométrica en SVG (sin WebGL). Una torre por sesión; clic enfoca, clic al vacío aleja.
   Panel de sesión, conversación (Chat completo / Freecam), pie con chips y Ship it con cohete. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const D = NET.D;
  const NS = "http://www.w3.org/2000/svg";
  const RM = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Crea un elemento SVG; atributos on* se registran como listeners. */
  function s(tag, attrs, ...kids) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    kids.forEach((c) => c != null && e.append(c));
    return e;
  }

  const PHASE = { work: "Ejecutando", wait: "Esperando tu respuesta", idle: "En calma", err: "Falló", done: "Terminó" };
  const COLOR = { work: "var(--cy)", wait: "var(--warn)", idle: "var(--dim)", err: "var(--err)", done: "var(--ok)" };
  const HEIGHT = { work: 3.6, wait: 2.8, done: 3, err: 1.9, idle: 2.1 };
  const PITCHES = [["Bajo", 26], ["Medio", 42], ["Alto", 68]];
  const DW = 6.4, TW = 1.7;
  const W = { project: "all", focus: null, layout: "full", chatOpen: true, mode: "ok", phase: "ok", pitchI: 1, root: null, svg: null, raf: 0, size: [800, 520], logs: {}, lastErr: null,
    cam: { yaw: 0.6, pitch: 42, zoom: 1, tx: 0, ty: 0 }, tgt: { yaw: 0.6, pitch: 42, zoom: 1, tx: 0, ty: 0 }, items: [], drag: null };

  const sess = () => (NET.sessions ? NET.sessions.list() : D.sessions).filter((x) => W.project === "all" || x.project === W.project);
  const getS = (id) => D.sessions.find((x) => x.id === id) || null;
  const projName = (id) => (D.projects.find((p) => p.id === id) || { name: id }).name;

  /* ---------- geometría ---------- */
  /** Calcula el diseño: distritos por proyecto y posición de cada torre. */
  function layout() {
    const ps = D.projects.filter((p) => (W.project === "all" || p.id === W.project) && sess().some((x) => x.project === p.id));
    const towers = [], plates = [];
    ps.forEach((p, k) => {
      const cx = (k - (ps.length - 1) / 2) * DW, list = sess().filter((x) => x.project === p.id), rows = Math.ceil(list.length / 2);
      plates.push({ id: p.id, name: p.name, cx, w: 5.6, d: rows * 2.6 + 1.2 });
      list.forEach((x, i) => towers.push({ s: x, x: cx - 1.4 + (i % 2) * 2.8, y: (Math.floor(i / 2) - (rows - 1) / 2) * 2.6, h: HEIGHT[x.st] + (i % 3) * 0.45 }));
    });
    return { towers, plates, n: Math.max(ps.length, 1) };
  }
  function proj(x, y, z) {
    const c = W.cam, [w, hh] = W.size, L = W.L, base = Math.max(14, Math.min(w / (L.n * DW * 0.75 + 2), hh / 5.2)) * c.zoom;
    const dx = x - c.tx, dy = y - c.ty, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), p = (c.pitch * Math.PI) / 180;
    const xr = dx * cs - dy * sn, yr = dx * sn + dy * cs;
    return [w / 2 + xr * base, hh * 0.58 + (yr * Math.sin(p) - z * Math.cos(p)) * base, yr];
  }
  const poly = (pts, attrs) => s("polygon", { points: pts.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" "), ...attrs });
  const mix = (c, pct) => "color-mix(in srgb," + c + " " + pct + "%,#04050a)";

  /** Dibuja una caja (4 lados ordenados + tapa). */
  function box(g, o) {
    const hw = o.w / 2, cs = [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]].map(([a, b]) => [o.x + a, o.y + b]);
    const faces = [0, 1, 2, 3].map((i) => {
      const a = cs[i], b = cs[(i + 1) % 4];
      const pts = [proj(a[0], a[1], o.z0), proj(b[0], b[1], o.z0), proj(b[0], b[1], o.z0 + o.h), proj(a[0], a[1], o.z0 + o.h)];
      return { pts, depth: (pts[0][2] + pts[1][2]) / 2, i };
    }).sort((p, q) => p.depth - q.depth);
    faces.forEach((f, k) => {
      g.append(poly(f.pts, { fill: mix(o.c, k < 2 ? 10 : k === 2 ? 20 : 28), stroke: o.c, "stroke-width": "1", "stroke-opacity": ".75" }));
      if (o.lines) for (let n = 1; n <= o.lines; n++) {
        const t = n / (o.lines + 1), a = f.pts[0], b = f.pts[1], c2 = f.pts[3], d2 = f.pts[2];
        const l = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
        const p1 = l(a, c2), p2 = l(b, d2);
        g.append(s("line", { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stroke: o.c, "stroke-opacity": ".45", class: o.lit && n % 2 ? "lit" : null }));
      }
    });
    g.append(poly(cs.map(([a, b]) => proj(a, b, o.z0 + o.h)), { fill: mix(o.c, 42), stroke: o.c, "stroke-width": "1.4" }));
  }

  /** Dibuja la escena completa en el SVG y registra el techo de la torre enfocada. */
  function draw() {
    const svg = W.svg; if (!svg || !svg.isConnected) return;
    clear(svg);
    const L = (W.L = layout());
    svg.setAttribute("viewBox", "0 0 " + W.size[0] + " " + W.size[1]);
    L.plates.forEach((p) => {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => proj(p.cx + a * p.w / 2, b * p.d / 2, 0));
      svg.append(poly(c, { fill: "rgba(255,255,255,.03)", stroke: "var(--line)" }));
      for (let i = 1; i < Math.round(p.w); i++) { const a = proj(p.cx - p.w / 2 + i, -p.d / 2, 0), b = proj(p.cx - p.w / 2 + i, p.d / 2, 0); svg.append(s("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: "var(--line)", "stroke-opacity": ".5" })); }
      const lb = proj(p.cx, p.d / 2 + 0.5, 0);
      svg.append(s("text", { x: lb[0], y: lb[1] + 14, "text-anchor": "middle", class: "wd-pl" }, p.name.toUpperCase()));
    });
    const items = [];
    L.towers.forEach((t) => {
      const c = COLOR[t.s.st], lit = t.s.st === "work";
      items.push({ x: t.x, y: t.y, kind: "t", t, o: { x: t.x, y: t.y, z0: 0, w: TW, h: t.h, c, lines: 4, lit } });
      if (lit) D.daemons.filter((d) => d.st !== "idle").slice(0, 3).forEach((d, i) => {
        const a = i * 2.1 + 0.6;
        items.push({ x: t.x + Math.cos(a) * 1.35, y: t.y + Math.sin(a) * 1.35, kind: "p", o: { x: t.x + Math.cos(a) * 1.35, y: t.y + Math.sin(a) * 1.35, z0: 0, w: 0.5, h: 0.5, c: COLOR[d.st] } });
      });
    });
    items.sort((a, b) => proj(a.x, a.y, 0)[2] - proj(b.x, b.y, 0)[2]);
    W.hits = [];
    items.forEach((it) => {
      const g = s("g", it.kind === "t" ? { "data-id": it.t.s.id, class: "wd-t" + (W.focus === it.t.s.id ? " foc" : "") + (it.t.s.st === "err" ? " err" : "") } : { class: "wd-pk" });
      box(g, it.o);
      if (it.kind === "t") {
        const top = proj(it.t.x, it.t.y, it.t.h), st = it.t.s.st;
        if (st === "wait" || st === "err") g.append(s("text", { x: top[0], y: top[1] - 12, "text-anchor": "middle", class: "wd-m " + st }, st === "wait" ? "!" : "✕"));
        const fl = proj(it.t.x, it.t.y, 0);
        g.append(s("text", { x: fl[0], y: fl[1] + 28 * Math.min(W.cam.zoom, 1.6) * 0.6 + 12, "text-anchor": "middle", class: "wd-tt" }, it.t.s.title));
        if (W.focus === it.t.s.id) W.roof = top;
      }
      svg.append(g);
    });
    if (W.focus && !L.towers.some((t) => t.s.id === W.focus)) W.focus = null;
  }

  /* ---------- cámara ---------- */
  function ease() {
    cancelAnimationFrame(W.raf);
    const step = () => {
      if (!W.svg || !W.svg.isConnected) return;
      const c = W.cam, t = W.tgt, inst = RM() || W.mode === "static" || NET.state.motion === "none" || document.documentElement.dataset.motion === "none";
      let moving = false;
      for (const k of ["yaw", "pitch", "zoom", "tx", "ty"]) {
        const d = t[k] - c[k];
        if (inst || Math.abs(d) < 0.002) c[k] = t[k]; else { c[k] += d * 0.2; moving = true; }
      }
      draw();
      if (moving) W.raf = requestAnimationFrame(step);
    };
    step();
  }
  function focusOn(id) {
    W.focus = id;
    const t = W.L && W.L.towers.find((x) => x.s.id === id);
    if (t) { W.tgt.tx = t.x; W.tgt.ty = t.y; W.tgt.zoom = 2.6; if (NET.sessions && NET.state.session !== id) NET.sessions.select(id, true); }
    else { W.tgt.tx = 0; W.tgt.ty = 0; W.tgt.zoom = 1; }
    ease(); panel();
  }
  const zoomOut = () => focusOn(null);
  const turn = (d) => { W.tgt.yaw += d; ease(); };
  const zoomBy = (f) => { W.tgt.zoom = Math.max(0.6, Math.min(4, W.tgt.zoom * f)); ease(); };
  function angle() { W.pitchI = (W.pitchI + 1) % PITCHES.length; W.tgt.pitch = PITCHES[W.pitchI][1]; ease(); paintBar(); }

  /* ---------- pointer ---------- */
  function wire(svg) {
    svg.addEventListener("pointerdown", (e) => { W.drag = { x: e.clientX, y: e.clientY, yaw: W.tgt.yaw, moved: false }; svg.setPointerCapture(e.pointerId); });
    svg.addEventListener("pointermove", (e) => {
      const d = W.drag; if (!d) return;
      const dx = e.clientX - d.x;
      if (Math.abs(dx) > 5) d.moved = true;
      if (d.moved) { W.tgt.yaw = d.yaw + dx * 0.008; W.cam.yaw = W.tgt.yaw; draw(); }
    });
    svg.addEventListener("pointerup", (e) => {
      const d = W.drag; W.drag = null; if (!d || d.moved) return;
      const hit = document.elementFromPoint(e.clientX, e.clientY), g = hit && hit.closest && hit.closest("[data-id]");
      if (g) focusOn(g.dataset.id); else zoomOut();
    });
    svg.addEventListener("wheel", (e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 0.87); }, { passive: false });
    svg.addEventListener("keydown", (e) => {
      const k = e.key;
      if (k === "ArrowLeft") turn(-0.2); else if (k === "ArrowRight") turn(0.2); else if (k === "+" || k === "=") zoomBy(1.2); else if (k === "-") zoomBy(0.83); else if (k === "Escape" && W.focus) { zoomOut(); e.stopPropagation(); } else return;
      e.preventDefault();
    });
  }

  /* ---------- panel de sesión ---------- */
  function launchRocket() {
    const sc = W.root.querySelector(".wd-scene"), r = h("div.wd-rocket", { "aria-hidden": "true" });
    const roof = W.roof || [W.size[0] / 2, W.size[1] / 2];
    r.style.left = roof[0] - 14 + "px"; r.style.top = roof[1] - 40 + "px";
    r.append(s("svg", { viewBox: "0 0 20 40", width: "28", height: "56" }, s("path", { d: "M10 0 L16 14 V30 H4 V14 Z", fill: "var(--acc)" }), s("path", { d: "M4 22 L0 34 L4 30 Z M16 22 L20 34 L16 30 Z", fill: "var(--err)" }), s("circle", { cx: "10", cy: "14", r: "2.4", fill: "var(--bg)" }), s("path", { d: "M7 31 L10 40 L13 31 Z", fill: "var(--cy)" })));
    sc.append(r);
    const done = () => { r.remove(); NET.toast("Ship it: cambios listos para publicar", { kind: "ok" }); };
    if (RM() || document.documentElement.dataset.motion === "none") { setTimeout(done, 200); return; }
    r.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-" + Math.max(220, W.size[1]) + "px)", opacity: 0 }], { duration: document.documentElement.dataset.motion === "subtle" ? 400 : 1400, easing: "cubic-bezier(.5,0,.9,.5)", fill: "forwards" }).onfinish = done;
  }
  let allDaemons = false;
  function panel() {
    const box = W.root && W.root.querySelector(".wd-pan"); if (!box) return;
    clear(box);
    const x = getS(W.focus) || (NET.sessions && NET.sessions.current());
    box.append(h("h3.sec", "Panel de sesión"));
    if (!x) { box.append(h("p.empty", "Sin sesión activa"), h("p.hint", "Haz clic en una torre para enfocarla.")); return; }
    const ds = D.daemons, more = ds.length > 3 && !allDaemons;
    box.append(h("div.wd-sh", NET.agentMark(x.agent), h("div", h("b", x.title), h("small", projName(x.project) + " · " + D.agents[x.agent]))),
      h("p.wd-ph", h("span.cap", "Fase"), NET.statusMark(x.st), " ", PHASE[x.st]),
      x.st === "wait" || x.st === "err" ? h("div.wd-att", { role: "alert" }, h("b", x.st === "wait" ? "Requiere tu atención" : "Falló"), h("p", x.act || PHASE[x.st]), h("button.btn.go", { onclick: () => { NET.sessions.select(x.id); } }, "Ir al chat")) : h("p.hint", x.act || "Sin novedades."),
      h("p.cap", "Subagentes · " + ds.length),
      h("ul.wd-ds", (more ? ds.slice(0, 3) : ds).map((d) => h("li", h("span.id", d.id), NET.statusMark(d.st), h("span", d.name), h("small", d.task)))),
      more ? h("button.btn.mini", { onclick: () => { allDaemons = true; panel(); } }, "+" + (ds.length - 3) + " más") : "",
      h("div.acts", h("button.btn.go", { disabled: !W.focus, title: W.focus ? "Publicar desde el techo de la torre" : "Enfoca una torre primero", onclick: launchRocket }, "Ship it ↑"), h("button.btn", { onclick: () => NET.sessions.select(x.id) }, "Abrir chat")));
  }

  /* ---------- conversación ---------- */
  function convo() {
    const box = W.root && W.root.querySelector(".wd-chat"); if (!box) return;
    clear(box);
    const x = getS(W.focus) || (NET.sessions && NET.sessions.current());
    box.append(h("h3.sec", "Conversación", x ? " · " + x.title : ""));
    if (!x) { box.append(h("p.empty", "Elige una torre")); return; }
    const log = W.logs[x.id] || (W.logs[x.id] = [["u", "Revisa el refresco de tokens y deja tests."], ["a", "Leí src/auth/token.rs. El refresh no maneja la expiración exacta; lo ajusto y añado dos pruebas."], ["t", x.act || PHASE[x.st]]]);
    const list = h("div.wd-log", { role: "log", "aria-label": "Mensajes de " + x.title }, log.map(([r, t]) => h("div.wd-m-" + r, r === "t" ? [h("span.cap", "Herramienta"), " ", t] : t)));
    const inp = h("input.in", { placeholder: "Escribe a esta sesión…", "aria-label": "Mensaje a " + x.title, onkeydown: (e) => { if (e.key === "Enter" && inp.value.trim()) { log.push(["u", inp.value.trim()]); inp.value = ""; convo(); } } });
    box.append(list, inp);
    list.scrollTop = list.scrollHeight;
  }

  /* ---------- barra, pie, vista ---------- */
  function paintBar() {
    const b = W.root && W.root.querySelector(".wd-bar"); if (!b) return;
    clear(b);
    b.append(h("h2", "Mundo"), h("small", "DECK // FSN"),
      h("label.fld.wd-sel", "Proyecto", h("select", { onchange: (e) => { W.project = e.target.value; W.focus = null; Object.assign(W.tgt, { tx: 0, ty: 0, zoom: 1 }); mount2(); } },
        h("option", { value: "all", selected: W.project === "all" }, "Todos los proyectos"), D.projects.map((p) => h("option", { value: p.id, selected: W.project === p.id }, p.name)))),
      h("button.btn", { onclick: () => NET.open("projects", { mode: "manage" }) }, "Gestionar proyectos"),
      h("button.btn", { onclick: () => NET.open("launcher", { project: W.project === "all" ? null : W.project }) }, "+ Nueva sesión"),
      h("span.sp"),
      h("span.chip.cy", "Girar · zoom"),
      h("button.btn.mini", { "aria-label": "Girar a la izquierda", onclick: () => turn(-0.35) }, "↺"), h("button.btn.mini", { "aria-label": "Girar a la derecha", onclick: () => turn(0.35) }, "↻"),
      h("button.btn.mini", { "aria-label": "Acercar", onclick: () => zoomBy(1.25) }, "+"), h("button.btn.mini", { "aria-label": "Alejar", onclick: () => zoomBy(0.8) }, "−"),
      h("button.btn", { title: "Cambia la inclinación de la cámara", onclick: angle }, "Ángulo · " + PITCHES[W.pitchI][0]),
      h("button.btn", { "aria-pressed": String(W.layout === "full"), onclick: () => { W.layout = W.layout === "full" ? "free" : "full"; mount2(); } }, W.layout === "full" ? "Chat completo" : "Freecam"),
      h("button.btn", { onclick: () => { W.chatOpen = !W.chatOpen; mount2(); } }, W.chatOpen ? "Cerrar conversación" : "Abrir conversación"),
      h("button.btn.go", { onclick: () => NET.go("chat") }, "Modo ligero"));
  }
  function foot() {
    const f = W.root.querySelector(".wd-foot"); if (!f) return;
    clear(f);
    const list = sess();
    if (!list.length) { f.append(h("span.hint", "Sin chats en este proyecto.")); return; }
    list.forEach((x) => {
      const on = (W.focus || NET.state.session) === x.id;
      f.append(h("div.wd-chip" + (on ? ".on" : ""),
        h("button.wd-cb", { "aria-label": "Enfocar " + x.title + ": " + PHASE[x.st], "aria-current": on ? "true" : "false", onclick: () => focusOn(x.id) }, NET.statusMark(x.st), h("span", x.title), x.st === "wait" ? h("b.bang", "!") : null),
        on ? [h("button.btn.mini", { onclick: () => NET.open("rename", { id: x.id, session: x.id, name: x.title, title: x.title, value: x.title, agent: x.agent }) }, "Renombrar"),
          h("button.btn.mini.no", { onclick: () => NET.open("close", { id: x.id, session: x.id, name: x.title, title: x.title, value: x.title, agent: x.agent }) }, "Cerrar")] : null));
    });
  }
  function noThree() {
    const r = W.root.querySelector(".wd-scene"); clear(r);
    r.append(h("div.wd-fb", h("h3.sec", "Vista sin 3D"), h("p", "Este equipo no puede dibujar la escena. Las sesiones siguen disponibles como lista."),
      h("ul.wd-fl", sess().map((x) => h("li", NET.statusMark(x.st), h("b", x.title), h("small", projName(x.project) + " · " + PHASE[x.st]), h("button.btn.mini", { onclick: () => focusOn(x.id) }, "Elegir")))),
      h("div.acts", h("button.btn", { onclick: () => { W.mode = "ok"; mount2(); } }, "Reintentar 3D"), h("button.btn.go", { onclick: () => NET.go("chat") }, "Modo ligero"))));
  }
  function stage() {
    const sc = W.root.querySelector(".wd-scene"); clear(sc);
    if (W.phase === "loading") { sc.append(h("div.wd-fb", h("h3.sec", "Cargando el mundo…"), h("div.skel"), h("div.skel"), h("div.skel"))); return; }
    if (W.phase === "error") { sc.append(h("div.wd-fb", { role: "alert" }, h("h3.sec", "No se pudo leer el mundo"), h("p.err-t", "El servicio no respondió a la lista de sesiones."), h("div.acts", h("button.btn.go", { onclick: () => { W.phase = "ok"; mount2(); } }, "Reintentar")))); return; }
    if (W.mode === "no3d") { noThree(); return; }
    if (!sess().length) { sc.append(h("div.wd-fb", h("h3.sec", "Sin sesiones"), h("p", "Este proyecto no tiene torres todavía."), h("div.acts", h("button.btn.go", { onclick: () => NET.open("launcher", { project: W.project === "all" ? null : W.project }) }, "+ Nueva sesión")))); return; }
    const svg = s("svg", { class: "wd-svg", tabindex: "0", role: "group", "aria-label": "Mundo: una torre por sesión. Flechas giran, + y − acercan, Esc aleja." });
    W.svg = svg; wire(svg); sc.append(svg);
    if (W.mode === "static") sc.append(h("span.chip.warn.wd-st", "Vista estática"));
    const r = sc.getBoundingClientRect(); W.size = [Math.max(280, r.width), Math.max(260, r.height)];
    W.L = layout(); ease();
  }
  function mount2() {
    if (!W.root || !W.root.isConnected) return;
    const main = W.root.querySelector(".wd-main");
    main.className = "wd-main" + (W.layout === "full" && W.chatOpen ? " full" : "") + (W.chatOpen ? "" : " nochat");
    paintBar(); stage(); panel(); convo(); foot();
    const chat = W.root.querySelector(".wd-chat"); chat.hidden = !W.chatOpen;
  }

  NET.view("world", { mount(root, ctx) {
    clear(root);
    W.root = h("div.wd", h("div.wd-bar"), h("div.wd-main", h("div.wd-scene", { "aria-live": "polite" }), h("aside.wd-pan", { "aria-label": "Panel de sesión" }), h("aside.wd-chat", { "aria-label": "Conversación" })), h("div.wd-foot", { role: "toolbar", "aria-label": "Chats del mundo" }));
    root.append(W.root);
    if (ctx && ctx.arg && D.projects.some((p) => p.id === ctx.arg)) W.project = ctx.arg;
    if (!W.focus && NET.state.session) W.focus = null;
    mount2();
    if (typeof ResizeObserver === "function") {
      let t = 0;
      new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { const sc = W.root && W.root.querySelector(".wd-scene"); if (!sc || !W.svg || !W.svg.isConnected) return; const r = sc.getBoundingClientRect(); W.size = [Math.max(280, r.width), Math.max(260, r.height)]; ease(); }, 80); }).observe(W.root);
    }
  } });

  if (NET.sessions && NET.sessions.on) NET.sessions.on(() => { if (W.root && W.root.isConnected) { if (NET.state.view === "world") { foot(); panel(); convo(); if (W.svg && W.svg.isConnected) { if (!sess().length) stage(); else ease(); } } } });

  /* ---------- comandos y estados ---------- */
  NET.cmd({ id: "world.open", title: "Abrir Modo Mundo", group: "Mundo", run: () => NET.go("world") });
  NET.cmd({ id: "world.light", title: "Modo ligero (volver al chat)", group: "Mundo", run: () => NET.go("chat") });
  NET.cmd({ id: "world.angle", title: "Mundo: cambiar ángulo", group: "Mundo", run: () => { NET.go("world"); angle(); } });
  NET.cmd({ id: "world.out", title: "Mundo: alejar", group: "Mundo", run: () => { NET.go("world"); zoomOut(); } });
  const G = "Modo Mundo";
  const set = (p) => () => { Object.assign(W, { mode: "ok", phase: "ok" }, p); NET.go("world"); };
  NET.demo(G, "Mundo normal", set({}));
  NET.demo(G, "Cargando", set({ phase: "loading" }));
  NET.demo(G, "Error", set({ phase: "error" }));
  NET.demo(G, "Vista sin 3D", set({ mode: "no3d" }));
  NET.demo(G, "Vista estática", set({ mode: "static" }));
  NET.demo(G, "Freecam", set({ layout: "free", chatOpen: false }));
  NET.demo(G, "Chat completo", set({ layout: "full", chatOpen: true }));
  NET.demo(G, "Enfocar la sesión con espera", () => { set({})(); setTimeout(() => focusOn("s1"), 60); });
  NET.demo(G, "Proyecto sin sesiones", () => { D.projects.some((p) => p.id === "docs-site") && set({ project: "docs-site" })(); });
})();
