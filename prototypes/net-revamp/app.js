/* Shell de la maqueta NET: router de vistas, pila de diálogos, paleta Ctrl+K, toasts, banner de conexión,
   panel de estados de demostración y carga de módulos. Las vistas y diálogos se registran desde views/ y dialogs/. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const NET = (window.NET = {
    views: {}, dialogs: {}, cmds: [], demos: [],
    state: { view: "chat", session: "s1", tree: false, dev: false },
    D: window.NETDATA,
  });

  /** Crea un elemento. h("div.a.b#id",{k:v,onclick},...hijos). Texto vía textContent (sin innerHTML). */
  NET.h = function h(sel, attrs, ...kids) {
    const m = sel.match(/^([a-z0-9-]*)((?:[.#][\w-]+)*)$/i) || [];
    const el = document.createElement(m[1] || "div");
    (m[2] || "").replace(/([.#])([\w-]+)/g, (_, t, n) => (t === "." ? el.classList.add(n) : (el.id = n)));
    if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "class") v.split(" ").forEach((c) => c && el.classList.add(c));
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return el;
  };
  const h = NET.h;
  NET.clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  /** Registra una vista: NET.view("chat", {title, mount(root, ctx)}). */
  NET.view = (id, def) => { NET.views[id] = def; };
  /** Registra un diálogo: NET.dialog("rename", (props, api) => HTMLElement). */
  NET.dialog = (id, fn) => { NET.dialogs[id] = fn; };
  /** Registra un comando de paleta: {id,title,keys,group,run}. */
  NET.cmd = (c) => { NET.cmds = NET.cmds.filter((x) => x.id !== c.id); NET.cmds.push(c); };
  /** Registra un estado de demostración visible en el panel ESTADOS: {group,label,run}. */
  NET.demo = (group, label, run) => NET.demos.push({ group, label, run });

  /* ---------- vistas ---------- */
  const VIEWS = [
    ["chat", "Chat", "NET"], ["conversations", "Conversaciones", "NET"], ["usage", "Uso", "RAM"],
    ["docs", "Biblioteca", "NET"],
    ["settings", "Ajustes", "DECK"], ["appearance", "Apariencia", "DECK"], ["world", "Mundo", "DECK"],
  ];
  NET.go = function go(id, arg) {
    if (!NET.views[id]) { NET.toast("Vista «" + id + "» aún no disponible", { kind: "warn" }); return; }
    NET.state.view = id;
    const stage = NET.clear($("#stage"));
    stage.dataset.view = id;
    $("#crumb-view").textContent = (VIEWS.find((v) => v[0] === id) || [id, id])[1].toLowerCase();
    document.querySelectorAll("#nav button[data-v]").forEach((b) => b.setAttribute("aria-current", b.dataset.v === id ? "true" : "false"));
    try { NET.views[id].mount(stage, { arg, go: NET.go }); }
    catch (e) { stage.append(h("p.err", "Error al montar la vista: " + e.message)); console.error(e); }
    document.body.classList.toggle("is-world", id === "world");
    stage.focus({ preventScroll: true });
    history.replaceState(null, "", "#" + id);
  };

  function buildNav() {
    const nav = $("#nav");
    const mk = (id, label, extra) => h("button", { "data-v": id, "aria-current": "false", title: label, onclick: () => NET.go(id) }, label, extra);
    VIEWS.slice(0, 4).forEach(([id, l]) => nav.append(mk(id, l)));
    nav.append(h("span.sp"));
    VIEWS.slice(4).forEach(([id, l]) => nav.append(mk(id, l)));
    nav.append(h("button.alt", { title: "Instalación", onclick: () => NET.go("settings", "install") }, "Instalación"));
    nav.append(h("button.tg", { "aria-pressed": "false", id: "tree-btn", title: "Panel de sesiones (Alt+P)", onclick: () => NET.tree() }, "Sesiones"));
    nav.append(h("button.cm", { title: "Comandos (Ctrl+K)", onclick: () => NET.palette() }, "Comandos"));
  }
  NET.tree = function (force) {
    const on = force == null ? !NET.state.tree : !!force;
    NET.state.tree = on;
    $("#tree").hidden = !on;
    document.body.classList.toggle("tree-on", on);
    $("#tree-btn").setAttribute("aria-pressed", String(on));
    if (on && NET.onTree) NET.onTree($("#tree"));
  };

  /* ---------- diálogos en pila ---------- */
  const stack = [];
  NET.open = function open(id, props) {
    const fn = NET.dialogs[id];
    if (!fn) { NET.toast("Diálogo «" + id + "» aún no disponible", { kind: "warn" }); return; }
    const opener = document.activeElement;
    const api = { close: () => close(entry) };
    const body = fn(props || {}, api);
    const wrap = h("div.dlg-wrap", { "data-d": id });
    const box = h("div.dlg", { role: "dialog", "aria-modal": "true", tabindex: "-1", "aria-label": body.dataset && body.dataset.title || id }, body);
    const scrim = h("div.dlg-scrim", { onclick: () => close(entry) });
    wrap.append(scrim, box);
    $("#dlg-host").append(wrap);
    const entry = { wrap, opener, id };
    stack.push(entry);
    const f = box.querySelector("[autofocus],input,textarea,select,button") || box;
    f.focus();
    return api;
  };
  function close(entry) {
    const i = stack.indexOf(entry);
    if (i < 0) return;
    stack.splice(i, 1);
    entry.wrap.remove();
    if (entry.opener && entry.opener.focus) entry.opener.focus();
  }
  NET.closeTop = () => { if (stack.length) { close(stack[stack.length - 1]); return true; } return false; };

  /* ---------- toasts ---------- */
  NET.toast = function toast(msg, o = {}) {
    const t = h("div.toast." + (o.kind || "info"), { role: o.kind === "danger" ? "alert" : "status" },
      h("span", msg),
      o.action ? h("button", { onclick: () => { o.action.run && o.action.run(); t.remove(); } }, o.action.label) : null,
      h("button.x", { "aria-label": "Descartar", onclick: () => t.remove() }, "×"));
    $("#toasts").append(t);
    if (!o.sticky) setTimeout(() => t.remove(), 6000);
    return t;
  };

  /* ---------- banner de conexión ---------- */
  const BANNERS = {
    ok: null,
    offline: ["err", "Sin conexión con el servicio.", [["Reintentar"]]],
    restarting: ["warn", "El servicio se está reiniciando…", []],
    connecting: ["info", "Conectando…", []],
    reconnecting: ["warn", "Reconectando (intento 3)…", [["Reintentar"]]],
    updated: ["ok", "Actualizado: el servicio tiene una versión nueva.", [["Recargar"]]],
    recovered: ["ok", "Recuperado. 2 sesiones quedaron interrumpidas.", [["Ver sesiones"]]],
    persistent: ["err", "Fallo persistente al hablar con el servicio.", [["Reiniciar servicio", "restart"], ["Qué falta y qué hacer", "help"]]],
    degraded: ["warn", "Modo degradado: solo lectura de sesiones.", [["Comprobar de nuevo"]]],
    safe: ["warn", "Modo seguro: backends desactivados.", [["Qué falta y qué hacer", "help"]]],
    old: ["warn", "Servicio antiguo: algunas funciones no están disponibles.", [["Reiniciar servicio", "restart"]]],
  };
  NET.banners = Object.keys(BANNERS);
  NET.banner = function banner(kind) {
    const el = $("#banner"), b = BANNERS[kind];
    NET.state.link = kind;
    NET.clear(el);
    el.hidden = !b;
    document.body.classList.toggle("has-banner", !!b);
    if (b) {
      el.className = "layer " + b[0];
      el.append(h("span", b[1]), ...b[2].map(([l, a]) => h("button", { onclick: () => {
        if (a === "restart") NET.open("confirm", { title: "Reiniciar el servicio", text: "Las sesiones en marcha se interrumpirán.", ok: "Sí, reiniciar", danger: true });
        else if (a === "help") NET.open("confirm", { title: "Qué falta y qué hacer", text: "Falta el backend de Codex. Instálalo desde Instalación y pulsa «Comprobar de nuevo».", ok: "Comprobar de nuevo" });
        else NET.banner("ok");
      } }, l)));
    }
    NET.status();
  };

  /* ---------- barra de estado ---------- */
  const LINK = { ok: ["Conectado", "ok", "12 ms"], offline: ["Sin conexión", "err", ""], restarting: ["Reiniciando", "warn", ""], connecting: ["Conectando", "warn", ""],
    reconnecting: ["Reconectando", "warn", ""], updated: ["Conectado", "ok", "9 ms"], recovered: ["Conectado", "ok", "14 ms"], persistent: ["Sin conexión", "err", ""],
    degraded: ["Modo degradado", "warn", "240 ms"], safe: ["Modo seguro", "warn", ""], old: ["Servicio antiguo", "warn", "30 ms"] };
  NET.status = function status() {
    const el = NET.clear($("#status"));
    const l = LINK[NET.state.link || "ok"];
    const S = NET.D.sessions;
    const wait = S.filter((s) => s.st === "wait").length, work = S.filter((s) => s.st === "work").length;
    el.append(
      h("button.lk." + l[1], { title: "Clic reintenta la conexión", onclick: () => NET.banner("ok") }, h("i"), l[0], l[2] ? h("small", l[2]) : null),
      h("span." + (wait ? "e" : ""), wait ? wait + " te esperan" : work ? work + " trabajando" : "Todo en calma"),
      h("span", "Semana 41%"),
      h("span.tkw", h("span.tk", "relevo armado al 85% /// compactar a 200k /// ice en cola: 1 /// daemons enlazados: 4 /// ".repeat(6))),
      h("button.tw", { onclick: () => NET.go("world") }, "Modo Mundo"));
  };

  /* ---------- paleta Ctrl+K ---------- */
  NET.palette = function palette() {
    const host = $("#palette");
    if (!host.hidden) { host.hidden = true; return; }
    NET.clear(host); host.hidden = false;
    const opener = document.activeElement;
    let sel = 0, list = [];
    const out = h("ul", { role: "listbox", id: "pal-list" });
    const input = h("input", { role: "combobox", "aria-expanded": "true", "aria-controls": "pal-list", placeholder: "Escribe un comando", "aria-label": "Escribe un comando", autocomplete: "off" });
    const score = (q, s) => { q = q.toLowerCase(); s = s.toLowerCase(); let i = 0, sc = 0; for (const ch of s) { if (ch === q[i]) { i++; sc += 2; } } return i === q.length ? sc - s.length / 50 : -1; };
    const render = () => {
      const q = input.value.trim();
      list = NET.cmds.map((c) => [c, q ? score(q, c.title + " " + c.group) : 0]).filter((x) => x[1] >= 0).sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 14);
      sel = Math.min(sel, Math.max(0, list.length - 1));
      NET.clear(out);
      if (!list.length) out.append(h("li.none", "Sin resultados para esa búsqueda."));
      list.forEach((c, i) => out.append(h("li", { role: "option", "aria-selected": String(i === sel), onclick: () => run(c) }, h("span", c.title), h("small", c.group || ""), c.keys ? h("kbd", c.keys) : null)));
    };
    const shut = () => { host.hidden = true; if (opener && opener.focus) opener.focus(); };
    const run = (c) => { shut(); c.run && c.run(); };
    input.addEventListener("input", () => { sel = 0; render(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { sel = Math.min(list.length - 1, sel + 1); render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
      else if (e.key === "Enter" && list[sel]) run(list[sel]);
      else if (e.key === "Escape") { shut(); e.stopPropagation(); }
    });
    host.append(h("div.pal-scrim", { onclick: shut }), h("div.pal", { role: "dialog", "aria-modal": "true", "aria-label": "Paleta de comandos" }, input, out));
    render(); input.focus();
  };

  /* ---------- panel de estados de demostración ---------- */
  function buildDev() {
    const btn = $("#dev-btn"), panel = $("#dev");
    btn.addEventListener("click", () => {
      const on = panel.hidden;
      panel.hidden = !on; btn.setAttribute("aria-expanded", String(on));
      if (on) {
        NET.clear(panel);
        const groups = {};
        NET.demos.forEach((d) => (groups[d.group] = groups[d.group] || []).push(d));
        Object.entries(groups).forEach(([g, items]) => panel.append(h("div.dg", h("div.cap", g), ...items.map((d) => h("button", { onclick: () => d.run() }, d.label)))));
      }
    });
  }

  /* ---------- teclas globales ---------- */
  const KEYS = {
    "ctrl+k": () => NET.palette(), "alt+p": () => NET.tree(), "f1": () => NET.go("docs"),
    "alt+s": () => NET.go("settings"), "alt+t": () => NET.go("appearance"), "f2": () => NET.open("launcher"), "f10": () => NET.open("quit"),
    "ctrl+shift+r": () => location.reload(),
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { const p = $("#palette"); if (!p.hidden) { p.hidden = true; return; } if (NET.closeTop()) e.preventDefault(); return; }
    const k = [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.key.toLowerCase()].filter(Boolean).join("+");
    if (KEYS[k]) { e.preventDefault(); KEYS[k](); }
  });

  /* ---------- comandos base ---------- */
  VIEWS.forEach(([id, l]) => NET.cmd({ id: "view." + id, title: "Ir a " + l, group: "Vistas", run: () => NET.go(id) }));
  NET.cmd({ id: "config.install", title: "Abrir Instalación", group: "Ajustes", run: () => NET.go("settings", "install") });
  NET.cmd({ id: "config.permissions", title: "Abrir Permisos", group: "Ajustes", run: () => NET.go("settings", "permissions") });
  NET.cmd({ id: "tree.toggle", title: "Alternar panel de sesiones", group: "Sesiones", keys: "Alt+P", run: () => NET.tree() });
  NET.cmd({ id: "tab.new", title: "Nueva sesión", group: "Sesiones", keys: "F2", run: () => NET.open("launcher") });
  NET.cmd({ id: "app.quit", title: "Salir de DeskPilot", group: "Sistema", keys: "F10", run: () => NET.open("quit") });
  NET.cmd({ id: "ui.reload", title: "Recargar interfaz", group: "Sistema", keys: "Ctrl+Shift+R", run: () => location.reload() });
  NET.cmd({ id: "view.docs", title: "Ir a Biblioteca", group: "Vistas", keys: "F1", run: () => NET.go("docs") });
  NET.cmd({ id: "view.settings", title: "Ir a Ajustes", group: "Vistas", keys: "Alt+S", run: () => NET.go("settings") });
  NET.cmd({ id: "view.appearance", title: "Ir a Apariencia", group: "Vistas", keys: "Alt+T", run: () => NET.go("appearance") });
  NET.dialog("confirm", (p, api) => {
    const d = h("div.dlgb", { "data-title": p.title }, h("h2", p.title), h("p", p.text || ""),
      h("div.acts", h("button", { onclick: api.close }, "Cancelar"), h("button." + (p.danger ? "no" : "go"), { autofocus: true, onclick: () => { api.close(); p.onok && p.onok(); } }, p.ok || "Aceptar")));
    return d;
  });
  NET.demo("Conexión", "Banner: sin conexión", () => NET.banner("offline"));
  NET.banners.filter((k) => k !== "offline").forEach((k) => NET.demo("Conexión", "Banner: " + (k === "ok" ? "conectado" : k), () => NET.banner(k)));
  NET.demo("Avisos", "Toast de éxito", () => NET.toast("Sesión guardada", { kind: "ok" }));
  NET.demo("Avisos", "Toast de error (alert)", () => NET.toast("No se pudo guardar el archivo", { kind: "danger", action: { label: "Reintentar" } }));

  /* ---------- reloj (la pared Blackwall, la marca, RAM y el grafo viven en shell-v2.js) ---------- */
  function clock() { const t = () => ($("#clock").textContent = new Date().toTimeString().slice(0, 8)); t(); setInterval(t, 1000); }

  /* ---------- variantes ---------- */
  function variants() {
    $("#var").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-v]"); if (!b) return;
      document.documentElement.dataset.variant = b.dataset.v;
      $("#var").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    });
  }

  /* ---------- carga de módulos ---------- */
  const MODULES = ["views/tree.js", "views/chat.js", "views/side.js", "dialogs/chat-dialogs.js",
    "views/usage.js", "views/conversations.js", "views/library.js",
    "views/settings.js", "views/appearance.js", "views/world.js", "dialogs/session-dialogs.js", "dialogs/quickhacks.js"];
  const loadCss = (href) => new Promise((r) => { const l = h("link", { rel: "stylesheet", href }); l.onload = l.onerror = r; document.head.append(l); });
  const loadJs = (src) => new Promise((r) => { const s = h("script", { src }); s.onload = s.onerror = r; document.body.append(s); });
  async function boot() {
    buildNav(); buildDev(); variants(); clock();
    await Promise.all(MODULES.map((m) => loadCss(m.replace(/\.js$/, ".css"))));
    for (const m of MODULES) await loadJs(m);
    NET.status();
    const start = location.hash.slice(1);
    NET.go(NET.views[start] ? start : "chat");
    if (NET.onBoot) NET.onBoot();
  }
  boot();
})();
