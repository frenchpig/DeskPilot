/* Vista Chat de la maqueta NET: AgentBar, feed (Marcos/Zen/Original), tarjetas de decisión (ICE), composer,
   bandeja (swarm/cola/terminal/macros) y búsqueda. Dueño de NET.chat y NET.chatData (swarm, worktrees). */
(function () {
  "use strict";
  const { h, clear } = NET;
  const $ = (s, r = document) => r.querySelector(s);
  const D = NET.D;

  /* ---------- constantes ---------- */
  const FILES = ["src/auth/token.rs", "src/auth/mod.rs", "src/main.rs", "Cargo.toml", "README.md", "tests/auth_test.rs", "docs/auth.md", "web/src/App.svelte"];
  const MODELS = { claude: D.models, codex: ["gpt-5", "gpt-5-mini", "o4-mini"], cursor: ["auto", "composer-1", "sonnet-5.5"] };
  const MODES = {
    claude: ["Preguntar", "Plan", "Aceptar ediciones", "Auto", "Sin permisos"],
    codex: ["A petición", "Solo de confianza", "Si falla", "Nunca"],
    cursor: ["Preguntar", "Plan", "Automático"],
  };
  const LAYOUTS = [["marcos", "Marcos"], ["zen", "Zen"], ["orig", "Original"]];
  const SLASH = [
    ["/export", "Exportar la conversación", 1], ["/worktrees", "Ver worktrees", 1], ["/permissions", "Abrir Permisos", 1],
    ["/compact", "Compactar el contexto", 1], ["/review", "Revisar los cambios", 0], ["/init", "Crear el archivo de contexto", 0],
    ["/clear", "Limpiar la conversación", 0], ["/model", "Cambiar de modelo", 0],
  ];
  const WARN_AT = 70, CRIT_AT = 90;
  const SHIP = [["prep", "Preparando"], ["check", "Comprobando"], ["engines", "Motores encendidos"], ["done", "Despliegue confirmado"]];
  const DICT_LABEL = { idle: "Dictar", opening: "Abriendo el micrófono…", downloading: "Descargando el motor…", rec: "Terminar", trans: "Transcribiendo…" };

  /* ---------- constructores de mensajes ---------- */
  let uid = 0;
  const mid = () => "m" + ++uid;
  const U = (text, att) => ({ id: mid(), t: "user", text, att });
  const A = (text, x) => Object.assign({ id: mid(), t: "asst", text }, x);
  const T = (name, arg, st, dur, detail, spawn) => ({ id: mid(), t: "tool", name, arg, st, dur, detail, spawn });
  const TH = (text, live) => ({ id: mid(), t: "think", text, live });
  const N = (text) => ({ id: mid(), t: "note", text });
  const E = (text) => ({ id: mid(), t: "err", text });
  const G = (items) => ({ id: mid(), t: "steps", items });

  const DIFF = [["@", "@@ src/auth/token.rs · verify_token @@"], [" ", "pub fn verify_token(tok: &str, keys: &KeySet) -> Result<Claims> {"],
    ["-", "    let key = &KEY;"], ["+", "    let kid = header(tok)?.kid.ok_or(AuthError::MissingKid)?;"], ["+", "    let key = keys.get(&kid)?;"], [" ", "    decode(tok, key)"]];

  function seed(id) {
    const s = NET.sessions.get(id);
    const base = { msgs: [], older: 0, load: "ok", busy: false, ended: null, pend: [], queue: [], paused: false, relay: null, att: [], draft: "", open: new Set(), sel: null, ctx: 18, size: "" };
    if (!s) return base;
    base.model = MODELS[s.agent][0];
    base.mode = MODES[s.agent][0];
    base.collab = "Normal";
    base.term = { open: false, lines: [], running: false };
    if (id === "s1") {
      Object.assign(base, { ctx: 62, older: 2,
        msgs: [
          U("Refactoriza la validación de tokens para que rote las claves y rechace tokens sin `kid`."),
          TH("El módulo auth/token.rs valida con una clave fija. Necesito localizar los puntos de verificación y los tests antes de editar.", false),
          G([T("Grep", "verify_token", "ok", "0.4 s", { sections: [["Entrada", "verify_token"], ["Salida", "src/auth/token.rs:42\nsrc/auth/mod.rs:17\ntests/auth_test.rs:9"]] }),
            T("Read", "src/auth/token.rs", "ok", "0.1 s", { sections: [["Salida", "pub fn verify_token(tok: &str) -> Result<Claims> {\n    let key = &KEY;\n    decode(tok, key)\n}"]] }),
            T("Read", "tests/auth_test.rs", "ok", "0.1 s", { sections: [["Salida", "#[test]\nfn rejects_expired() { /* … */ }"]] })]),
          A("Encontré tres puntos de verificación. Voy a introducir un `KeySet` con rotación y exigir `kid` en la cabecera:\n\n- `verify_token` consulta el `KeySet`.\n- Los tokens sin `kid` devuelven `AuthError::MissingKid`.\n- Se añaden tests de rotación.\n\nPrimero edito el módulo y después limpio el build anterior."),
          T("Edit", "src/auth/token.rs", "ok", "0.3 s", { diff: DIFF, sections: [["Resumen", "+2 −1 en 1 archivo"]] }),
          T("Bash", "cargo test auth", "ok", "8.2 s", { sections: [["Entrada", "cargo test auth"], ["Salida", "running 6 tests\ntest auth::rotates_keys ... ok\ntest auth::rejects_missing_kid ... ok\ntest result: ok. 6 passed; 0 failed"]] }),
          N("Contexto al 62 % · límite de 5 h al 62 %"),
        ],
        pend: [
          { k: "perm", tool: "Bash", kind: "cmd", cmd: "rm -rf ./dist", why: "Limpiar el build anterior antes de recompilar." },
          { k: "perm", tool: "Edit", kind: "diff", path: "src/auth/mod.rs", diff: [["@", "@@ src/auth/mod.rs @@"], ["-", "pub use token::verify_token;"], ["+", "pub use token::{verify_token, KeySet};"]] },
        ] });
    } else if (id === "s2") {
      Object.assign(base, { ctx: 34, busy: true, startedAt: Date.now() - 41000,
        msgs: [
          U("Divide `auth` en `token` y `session` y migra los tests."),
          TH("Reviso qué símbolos comparten estado antes de dividir el módulo. Lanzo un revisor y un constructor en paralelo.", false),
          T("Spawn", "revisor + constructor", "ok", "0.2 s", { sections: [["Salida", "2 subagentes lanzados"]] }, ["RV", "CN"]),
          T("Edit", "src/auth/token.rs", "run", "", null),
          A("Voy dividiendo el módulo: primero `token.rs` con la emisión y la validación; después `session.rs`", { streaming: true }),
        ],
        queue: [{ id: "q1", text: "Cuando termines, corre `cargo clippy` y arregla los avisos.", doubt: false }, { id: "q2", text: "Actualiza docs/auth.md con la nueva estructura.", doubt: true }] });
    } else if (id === "s3") {
      Object.assign(base, { ctx: 12,
        msgs: [U("Añade paginación a la tabla de pedidos."), A("Listo: la tabla pagina de 25 en 25 y conserva el orden al cambiar de página.\n\nNo toqué la API; usa los parámetros `page` y `size` que ya existían."), T("Edit", "web/src/Orders.tsx", "ok", "0.4 s", { diff: DIFF.slice(0, 1).concat([["-", "  const rows = data;"], ["+", "  const rows = data.slice(page * size, (page + 1) * size);"]]) })] });
    } else if (id === "s4") {
      Object.assign(base, { ctx: 88, relay: "done", ended: "terminada",
        msgs: [U("Migra los componentes a Svelte 5 con runas."), A("Migración terminada: 14 componentes usan `$state` y `$derived`. El contexto está casi lleno, así que preparé el relevo a una sesión nueva con un resumen.")] });
    } else if (id === "s5") {
      Object.assign(base, { ctx: 45, ended: "terminada",
        msgs: [U("Arregla el pipeline de CI."), T("Bash", "cargo test", "fail", "12.4 s", { sections: [["Entrada", "cargo test"], ["Salida", "error[E0432]: unresolved import `crate::auth::KeySet`\n --> tests/it.rs:3:5"]], fail: false }),
          E("El comando `cargo test` falló con código 101. El agente terminó sin resolver el error.")] });
    }
    return base;
  }

  const STATES = {};
  const getSt = (id) => (id ? STATES[id] || (STATES[id] = seed(id)) : null);
  const cur = () => getSt(NET.state.session);
  const curSess = () => NET.sessions.current();

  /* ---------- datos de swarm y worktrees (compartidos con side.js y los diálogos) ---------- */
  const EVT = (n, base) => [
    { k: "think", t: "0:01", txt: "Antes de actuar reviso el contexto de «" + base + "»." },
    { k: "tool", t: "0:03", txt: "Grep verify_token", detail: "src/auth/token.rs:42\nsrc/auth/mod.rs:17" },
    { k: "tool", t: "0:07", txt: "Read src/auth/token.rs", detail: "pub fn verify_token(tok: &str) -> Result<Claims> { … }" },
    { k: "text", t: "0:14", txt: "Dos funciones comparten el estado de las claves; conviene moverlas juntas." },
    { k: "tool", t: "0:21", txt: "Bash cargo check", detail: "Checking api-core v0.4.1\nFinished dev [unoptimized] in 6.1s" },
    { k: "text", t: "0:" + (25 + n), txt: "Resumen preparado para el agente principal." },
  ];
  const DAEMONS = [
    { id: "EX", name: "explorador", st: "done", round: 1, s: 0, e: 38, task: "Mapa de src/auth", files: ["src/auth/mod.rs", "src/auth/token.rs"], result: "Mapa de 6 módulos y 3 puntos de verificación." },
    { id: "AN", name: "analista", st: "err", round: 1, s: 12, e: 70, task: "Timeout al leer lockfile", files: ["Cargo.lock"], result: "Falló: timeout al leer Cargo.lock (30 s)." },
    { id: "RV", name: "revisor", st: "work", round: 2, s: 30, e: 100, task: "Revisando diff de token.rs", files: ["src/auth/token.rs"], msg: "Comparando el diff con los tests existentes…" },
    { id: "CN", name: "constructor", st: "work", round: 2, s: 8, e: 100, task: "Implementando refresh de token", files: ["src/auth/session.rs", "src/auth/token.rs"], msg: "Escribiendo `refresh_token` con rotación." },
  ].map((d, i) => Object.assign(d, { events: EVT(i, d.task.toLowerCase()), log: ["lanzado por el agente principal", "lee " + d.files[0], "estado: " + d.st] }));

  NET.chatData = {
    force: null,
    daemons(sid) { return sid === "s2" || sid === this.force ? DAEMONS : sid === "s1" ? DAEMONS.slice(0, 2).map((d) => Object.assign({}, d, { st: "done" })) : []; },
    rounds(sid) {
      const ds = this.daemons(sid);
      return [1, 2].map((n) => ({ n, daemons: ds.filter((d) => d.round === n) })).filter((r) => r.daemons.length);
    },
    live: (sid) => NET.chatData.daemons(sid).filter((d) => d.st === "work"),
    worktrees(sid) {
      const s = NET.sessions.get(sid), p = D.projects.find((x) => x.id === (s && s.project)) || D.projects[0];
      return [
        { cur: true, branch: p.branch, changes: "+3 ~2 ?1", ahead: "↑2 ↓0", last: "a1b2c3d · hace 4 min", path: p.path },
        { cur: false, branch: p.branch + "-tests", changes: "~1", ahead: "↑0 ↓3", last: "9f8e7d6 · ayer", path: p.path + "-tests" },
        { cur: false, branch: "spike/keyset", changes: "+8 ~4 ! 2", ahead: "↑5 ↓1", last: "44ab12c · hace 3 d", path: p.path + "-spike" },
      ];
    },
  };

  /* ---------- utilidades ---------- */
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isOff = () => ["offline", "persistent"].includes(NET.state.link);
  const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

  function inline(txt) {
    const out = [], re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
    let last = 0, m;
    while ((m = re.exec(txt))) {
      if (m.index > last) out.push(txt.slice(last, m.index));
      const s = m[0];
      out.push(s[0] === "`" ? h("code", s.slice(1, -1)) : h("strong", s.slice(2, -2)));
      last = m.index + s.length;
    }
    if (last < txt.length) out.push(txt.slice(last));
    return out;
  }
  /** Markdown mínimo y seguro (párrafos, listas, `código`, **negrita**, bloques ```), solo por nodos. */
  function md(text) {
    const root = h("div.md");
    text.split("```").forEach((part, i) => {
      if (i % 2) { root.append(h("pre.code", h("code", part.slice(part.indexOf("\n") + 1).replace(/\n$/, "")))); return; }
      part.split(/\n{2,}/).forEach((par) => {
        if (!par.trim()) return;
        const lines = par.split("\n");
        if (lines.every((l) => /^\s*[-•]\s/.test(l))) root.append(h("ul", lines.map((l) => h("li", inline(l.replace(/^\s*[-•]\s/, ""))))));
        else root.append(h("p", inline(par.replace(/\n/g, " "))));
      });
    });
    return root;
  }
  function copyText(t) {
    const ok = () => NET.toast("Copiado al portapapeles", { kind: "ok" });
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => NET.toast("No se pudo copiar: el navegador lo bloqueó", { kind: "warn" }));
    else NET.toast("No se pudo copiar en este entorno", { kind: "warn" });
  }
  const plain = (m) => (m.t === "steps" ? m.items.map((x) => x.name + " " + x.arg).join("\n") : m.t === "tool" ? m.name + " " + (m.arg || "") : m.text || "");

  /* ---------- popovers y menús ---------- */
  let popCur = null;
  function closePop() {
    if (!popCur) return;
    popCur.el.remove();
    popCur.btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", popCur.out, true);
    document.removeEventListener("keydown", popCur.key, true);
    const b = popCur.btn;
    popCur = null;
    if (b.isConnected) b.focus({ preventScroll: true });
  }
  /** Muestra un popover anclado a `btn`; segundo clic en el mismo botón lo cierra. */
  function pop(btn, content, cls, role) {
    if (popCur && popCur.btn === btn) { closePop(); return; }
    closePop();
    const el = h("div.cv-pop" + (cls ? "." + cls : ""), { role: role || "menu" }, content);
    document.body.append(el);
    const r = btn.getBoundingClientRect();
    const w = Math.min(el.offsetWidth || 260, innerWidth - 12);
    el.style.left = Math.max(6, Math.min(r.left, innerWidth - w - 6)) + "px";
    const down = r.bottom + el.offsetHeight + 8 < innerHeight || r.top < el.offsetHeight + 8;
    el.style.top = (down ? r.bottom + 4 : Math.max(6, r.top - el.offsetHeight - 4)) + "px";
    btn.setAttribute("aria-expanded", "true");
    const out = (e) => { if (!el.contains(e.target) && !btn.contains(e.target)) closePop(); };
    const key = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); closePop(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...el.querySelectorAll("button:not([disabled])")];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    };
    document.addEventListener("mousedown", out, true);
    document.addEventListener("keydown", key, true);
    popCur = { el, btn, out, key };
    const f = el.querySelector("button:not([disabled])");
    if (f) f.focus({ preventScroll: true });
  }
  /** Menú de acciones: items [{label, hint, on, kbd, disabled, run}]. */
  function menu(btn, items, label) {
    pop(btn, [label ? h("div.cap.mh", label) : null, items.map((it) => h("button.mi", { role: "menuitem", disabled: it.disabled, "aria-checked": it.on == null ? null : String(!!it.on), onclick: () => { closePop(); it.run && it.run(); } },
      h("span.mk", it.on ? "◆" : ""), h("span.ml", it.label), it.hint ? h("small", it.hint) : null, it.kbd ? h("kbd", it.kbd) : null))]);
  }

  /* ---------- referencias de la vista montada ---------- */
  let V = null;
  const live = () => !!(V && V.root.isConnected && NET.state.view === "chat");
  const OLDER = () => [U("Hola, necesito endurecer la autenticación del servicio."), A("Claro. Empiezo revisando cómo se emiten y validan los tokens.")];
  const mkQuestion = () => ({ k: "q", i: 0, min: false, ans: [], steps: [
    { q: "¿Qué estrategia de rotación de claves prefieres?", multi: false, other: true, opts: [
      { l: "Rotación automática cada 24 h", d: "Genera una clave nueva a diario y conserva la anterior.", prev: "keys.rotate_every(Duration::hours(24));" },
      { l: "Rotación manual", d: "Solo cuando un administrador lo pide.", prev: "keys.rotate_on_demand();" },
      { l: "Por evento de seguridad", d: "Rota al detectar un uso anómalo.", prev: "keys.rotate_on(Event::Anomaly);" }] },
    { q: "¿Qué archivos debo tocar?", multi: true, other: true, opts: [{ l: "src/auth/token.rs" }, { l: "src/auth/mod.rs" }, { l: "tests/auth_test.rs" }] },
    { q: "Token de la API de despliegue", secret: true, opts: [], other: true }] });
  const mkPlan = () => ({ k: "plan", title: "Plan propuesto · rotación de claves", steps: ["Crear KeySet con rotación y caché de claves", "Exigir kid en la cabecera y devolver MissingKid", "Migrar verify_token y los 3 puntos de llamada", "Añadir tests de rotación y de kid ausente", "Compilar y correr cargo test auth"] });

  /** Refresca partes de la vista montada: bar, note, feed, dock, tray, comp, side. */
  function refresh(parts) {
    if (!live()) return;
    const all = !parts;
    const has = (p) => all || parts.includes(p);
    if (has("bar")) renderBar();
    if (has("note")) renderNote();
    if (has("feed")) renderFeed();
    if (has("dock")) renderDock();
    if (has("tray")) renderTray();
    if (has("comp")) renderComp();
    if (has("side") && NET.side) NET.side.refresh();
  }

  /* ---------- feed ---------- */
  function toolIcon(st) { return h("span.ti." + st, { role: "img", "aria-label": st === "run" ? "en curso" : st === "ok" ? "listo" : "falló" }, st === "run" ? "◐" : st === "ok" ? "✓" : "✕"); }

  function detailBody(m, st) {
    if (m.dstate === "loading") return h("div.td", h("p.dim", "Cargando el detalle…"), h("div.skel"), h("div.skel"));
    if (m.dstate === "error") return h("div.td", h("p.err", "No se pudo cargar el detalle."), h("button.btn", { onclick: () => { m.detail.fail = false; loadDetail(m, st); } }, "Reintentar"));
    const d = m.detail;
    if (!d) return h("div.td", h("p.dim", "Sin salida todavía."));
    return h("div.td",
      (d.sections || []).map(([k, v]) => h("div.ds", h("div.cap", k), h("pre", v))),
      d.diff ? h("div.df", { role: "group", "aria-label": "Diff" }, d.diff.map(([s, l]) => h("div.dl" + (s === "+" ? ".add" : s === "-" ? ".del" : s === "@" ? ".hk" : ""), h("i", s === " " ? "" : s), h("span", l)))) : null);
  }
  function loadDetail(m, st) {
    m.dstate = "loading";
    refresh(["feed"]);
    setTimeout(() => { m.dstate = m.detail && m.detail.fail ? "error" : "ok"; refresh(["feed"]); }, reduce ? 0 : 450);
  }

  function toolRow(m, st) {
    const open = st.open.has(m.id);
    const daemons = (m.spawn || []).map((id) => NET.chatData.daemons(NET.state.session).find((d) => d.id === id)).filter(Boolean);
    return h("div.tool." + m.st, { "data-id": m.id },
      h("button.tool-h", { "aria-expanded": String(open), onclick: () => {
        if (open) st.open.delete(m.id); else { st.open.add(m.id); if (!m.dstate && m.detail) loadDetail(m, st); }
        refresh(["feed"]);
      } }, toolIcon(m.st), h("b", m.name), h("span.arg", m.arg || ""), m.dur ? h("small", m.dur) : null,
        h("span.chip." + (m.st === "ok" ? "ok" : m.st === "fail" ? "err" : "cy"), m.st === "ok" ? "Listo" : m.st === "fail" ? "Falló" : "En curso")),
      daemons.length ? h("div.subs", daemons.map((d) => h("span.sub." + d.st, h("i", d.id), d.name, h("button", { onclick: () => NET.open("agent", { id: d.id, sid: NET.state.session }) }, "Ver actividad"))),
        h("button.lnk", { onclick: () => NET.open("swarm", { sid: NET.state.session }) }, "Ver el historial del swarm")) : null,
      open ? detailBody(m, st) : null);
  }

  function stepGroup(m, st) {
    const open = st.open.has(m.id);
    const fail = m.items.some((x) => x.st === "fail");
    return h("div.steps", { "data-id": m.id },
      h("button.steps-h", { "aria-expanded": String(open), onclick: () => { open ? st.open.delete(m.id) : st.open.add(m.id); refresh(["feed"]); } },
        h("i", { "aria-hidden": "true" }, open ? "▾" : "▸"), "Pasos", h("small", m.items.length + " herramientas"), toolIcon(fail ? "fail" : "ok")),
      open ? h("div.steps-b", m.items.map((x) => toolRow(x, st))) : null);
  }

  function thinkRow(m, st) {
    if (m.live) return h("div.think.live", { "data-id": m.id }, h("span.dots", { "aria-hidden": "true" }, "···"), h("b", "Pensando"), h("span.el", { "data-since": st.startedAt || Date.now() }, ""));
    const open = st.open.has(m.id);
    return h("div.think", { "data-id": m.id },
      h("button.steps-h", { "aria-expanded": String(open), onclick: () => { open ? st.open.delete(m.id) : st.open.add(m.id); refresh(["feed"]); } }, h("i", { "aria-hidden": "true" }, open ? "▾" : "▸"), "Razonamiento"),
      open ? h("p.tx", m.text) : null);
  }

  function msgEl(m, st) {
    const sess = curSess();
    let body, tag, cls;
    if (m.t === "user") { cls = "u"; tag = "TÚ"; body = [m.att ? h("div.att-r", m.att.map((a) => h("span.chip", a))) : null, h("p", m.text.split("`").map((x, i) => (i % 2 ? h("code", x) : x)))]; }
    else if (m.t === "asst") { cls = "a"; tag = (D.agents[sess.agent] || "Agente").toUpperCase(); body = [md(m.text), m.streaming ? h("span.cur", { "aria-label": "escribiendo" }) : null]; }
    else if (m.t === "tool") { cls = "t"; tag = null; body = toolRow(m, st); }
    else if (m.t === "steps") { cls = "t"; tag = null; body = stepGroup(m, st); }
    else if (m.t === "think") { cls = "k"; tag = null; body = thinkRow(m, st); }
    else if (m.t === "err") { cls = "e"; tag = "ERROR"; body = h("p", m.text); }
    else { cls = "n"; tag = null; body = h("p", m.text); }
    const sel = st.sel;
    const copiable = ["user", "asst", "err", "note"].includes(m.t);
    return h("article.m." + cls, { "data-id": m.id, "data-sel": sel && sel.has(m.id) ? "1" : null },
      sel ? h("input.sc", { type: "checkbox", checked: sel.has(m.id), "aria-label": "Seleccionar mensaje", onchange: (e) => { e.target.checked ? sel.add(m.id) : sel.delete(m.id); renderSelBar(); } }) : null,
      tag ? h("span.tg", tag) : null, h("div.mb", body),
      copiable && !sel ? h("button.cp", { title: "Copiar mensaje", "aria-label": "Copiar mensaje", onclick: () => copyText(plain(m)) }, "Copiar") : null);
  }

  function feedState(st) {
    if (st.load === "skel" || st.load === "slow") return h("div.fs", { role: "status" }, h("div.cap", "Cargando el chat…"), [1, 2, 3, 4, 5].map(() => h("div.skel")), st.load === "slow" ? h("p.warn", "Tardando más de lo normal…") : null);
    if (st.load === "error") return h("div.fs.bad", { role: "alert" }, h("h3", "No se pudo cargar este chat"), h("p", "El servicio no respondió a tiempo."), h("button.btn.go", { onclick: () => { st.load = "skel"; refresh(["feed"]); setTimeout(() => { st.load = "ok"; refresh(["feed"]); }, reduce ? 0 : 700); } }, "Reintentar"));
    return null;
  }

  function renderFeed() {
    const st = cur(), f = V.feed;
    const atBottom = f.scrollHeight - f.scrollTop - f.clientHeight < 60, top = f.scrollTop, fresh = V.fed !== NET.state.session;
    V.fed = NET.state.session;
    clear(f);
    f.setAttribute("aria-busy", String(st.load !== "ok"));
    const ph = feedState(st);
    if (ph) f.append(ph);
    else if (!st.msgs.length) f.append(h("div.fs.empty", h("div.cap", "Canal vacío"), h("p", "Aún no hay mensajes. Escribe una orden abajo para empezar.")));
    else {
      if (st.load === "updating") f.append(h("div.upd", { role: "status" }, "Actualizando…"));
      if (st.older) f.append(st.loadingOlder ? h("div.older", { role: "status" }, "Cargando historia anterior…") : h("button.older", { onclick: () => loadOlder(st) }, "Cargar historia anterior"));
      st.msgs.forEach((m) => f.append(msgEl(m, st)));
      if (st.busy && !st.msgs.some((m) => m.streaming) && !st.msgs.some((m) => m.t === "think" && m.live)) f.append(h("div.working", { role: "status" }, h("span.dots", { "aria-hidden": "true" }, "···"), "Trabajando…"));
    }
    f.scrollTop = fresh || atBottom ? f.scrollHeight : top;
    if (V.search) applySearch(true);
    tickPills();
  }
  function loadOlder(st) {
    st.loadingOlder = true;
    refresh(["feed"]);
    setTimeout(() => { st.msgs.unshift(...OLDER()); st.older = 0; st.loadingOlder = false; refresh(["feed"]); }, reduce ? 0 : 700);
  }

  /* ---------- tarjetas de decisión (ICE) ---------- */
  const pendingCount = (id) => { const s = STATES[id] || (NET.sessions.get(id) ? getSt(id) : null); return s ? s.pend.length : 0; };

  function settle(st, id, outcome) {
    refresh(["dock", "feed", "bar"]);
    if (st.pend.length) return;
    NET.sessions.update(id, { st: outcome === "deny" ? "idle" : "work", act: outcome === "deny" ? "" : "Reanudando…" });
    if (outcome !== "deny") setTimeout(() => { if (!st.pend.length && NET.sessions.get(id)) NET.sessions.update(id, { st: "idle", act: "" }); }, reduce ? 0 : 1600);
  }

  function decidePerm(kind, reason) {
    const id = NET.state.session, st = cur(), p = st && st.pend[0];
    if (!p || p.k !== "perm") return;
    if (kind === "reason" && reason == null) { NET.open("deny", { id }); return; }
    st.pend.shift();
    const what = p.tool + " " + (p.cmd || p.path || "");
    const label = { allow: "Permiso concedido", session: "Permitido en esta sesión", always: "Permitido siempre aquí", deny: "Permiso denegado", reason: "Permiso denegado con motivo", self: "Ejecutarás tú el comando" }[kind];
    st.msgs.push(N(label + ": " + what + (reason ? " — «" + reason + "»" : "")));
    if (["allow", "session", "always"].includes(kind)) st.msgs.push(T(p.tool, p.cmd || p.path, "ok", "0.6 s", { sections: [["Salida", "(sin salida)"]] }));
    settle(st, id, kind === "deny" || kind === "reason" ? "deny" : "go");
  }

  function diffEl(rows) { return h("div.df", { role: "group", "aria-label": "Diff propuesto" }, rows.map(([s, l]) => h("div.dl" + (s === "+" ? ".add" : s === "-" ? ".del" : s === "@" ? ".hk" : ""), h("i", s === " " ? "" : s), h("span", l)))); }
  const btnK = (label, key, cls, run, extra) => h("button.btn" + (cls ? "." + cls : ""), Object.assign({ onclick: run }, extra || {}), label, key ? h("kbd", key) : null);

  function permCard(p, st) {
    return h("section.card.ice", { role: "alertdialog", "aria-label": "Permiso para usar " + p.tool },
      h("header", h("span.ice", "ICE // BLACKWALL"), h("h3", "Permiso para usar " + p.tool)),
      p.kind === "cmd" ? h("pre.code.cmd", h("code", "$ " + p.cmd)) : p.kind === "diff" ? [h("p.dim", p.path), diffEl(p.diff)] : h("pre.code", h("code", JSON.stringify(p.data || {}, null, 2))),
      p.why ? h("p.dim", p.why) : null,
      h("div.acts", btnK("Permitir", "Y", "go", () => decidePerm("allow")), btnK("En esta sesión", "S", "", () => decidePerm("session")), btnK("Siempre aquí", "A", "", () => decidePerm("always")),
        btnK("Denegar", "N", "no", () => decidePerm("deny")), btnK("Denegar con motivo", "D", "no", () => decidePerm("reason")),
        p.kind === "cmd" ? btnK("Ejecutar yo", "E", "", () => decidePerm("self")) : null));
  }

  function planDecide(kind) {
    const id = NET.state.session, st = cur(), p = st && st.pend[0];
    if (!p || p.k !== "plan") return;
    st.pend.shift();
    const label = { ok: "Plan aprobado", edits: "Plan aprobado · aceptar ediciones", manual: "Plan aprobado · manual", changes: "Cambios solicitados al plan", no: "Plan rechazado" }[kind];
    st.msgs.push(N(label));
    if (kind === "edits") st.mode = MODES[curSess().agent].find((x) => /edici/i.test(x)) || st.mode;
    settle(st, id, kind === "no" || kind === "changes" ? "deny" : "go");
  }
  function planCard(p) {
    return h("section.card.ice", { role: "alertdialog", "aria-label": "Plan propuesto" },
      h("header", h("span.ice", "ICE // PLAN"), h("h3", "Plan propuesto")),
      h("p.dim", p.title), h("ol.plan", p.steps.map((s) => h("li", s))),
      h("div.acts", btnK("Aprobar", "", "go", () => planDecide("ok")), btnK("Aprobar · aceptar ediciones", "E", "", () => planDecide("edits")), btnK("Aprobar · manual", "M", "", () => planDecide("manual")),
        btnK("Pedir cambios", "D", "", () => planDecide("changes")), btnK("Rechazar", "N", "no", () => planDecide("no"))));
  }

  function questionSend(st, id, p) {
    st.pend.shift();
    st.msgs.push(N("Respondiste al agente: " + p.steps.map((s, i) => { const a = p.ans[i] || {}; return s.secret ? "••••" : [...(a.sel || [])].map((k) => s.opts[k].l).concat(a.other ? [a.other] : []).join(", ") || "—"; }).join(" · ")));
    settle(st, id, "go");
  }
  function questionCard(p, st) {
    const id = NET.state.session, s = p.steps[p.i], a = (p.ans[p.i] = p.ans[p.i] || { sel: new Set(), other: "" });
    const last = p.i === p.steps.length - 1;
    const prevOpt = [...a.sel].length ? s.opts[[...a.sel].pop()] : null;
    const choose = (k) => { if (s.multi) { a.sel.has(k) ? a.sel.delete(k) : a.sel.add(k); } else { a.sel = new Set([k]); } refresh(["dock"]); };
    return h("section.card.ice.q", { role: "dialog", "aria-label": "El agente necesita una decisión" },
      h("header", h("span.ice", "ICE // DECISIÓN"), h("h3", "El agente necesita una decisión"), h("small", "Paso " + (p.i + 1) + " de " + p.steps.length)),
      h("p.qq", s.q),
      h("div.qgrid",
        h("div.opts", { role: s.multi ? "group" : "radiogroup", "aria-label": s.q },
          s.opts.map((o, k) => h("label.opt" + (a.sel.has(k) ? ".on" : ""), h("kbd", String(k + 1)),
            h("input", { type: s.multi ? "checkbox" : "radio", name: "q" + p.i, checked: a.sel.has(k), onchange: () => choose(k) }), h("span", h("b", o.l), o.d ? h("small", o.d) : null))),
          s.other ? h("label.opt.oth", h("span", s.secret ? "Valor secreto" : "Otra"), h("input.in", { type: s.secret ? "password" : "text", "aria-label": s.secret ? "Valor secreto" : "Otra respuesta", autocomplete: "off", value: a.other, placeholder: s.secret ? "No se guarda en el historial" : "Escribe tu respuesta", oninput: (e) => { a.other = e.target.value; } })) : null),
        prevOpt && prevOpt.prev ? h("div.qprev", h("div.cap", "Vista previa"), h("pre.code", h("code", prevOpt.prev))) : null),
      h("div.acts", btnK("Minimizar", "Esc", "", () => { p.min = true; refresh(["dock"]); }), btnK("Descartar", "", "no", () => { st.pend.shift(); st.msgs.push(N("Pregunta descartada")); settle(st, id, "deny"); }),
        h("span.sp"), btnK("Anterior", "", "", () => { p.i--; refresh(["dock"]); }, { disabled: p.i === 0 }),
        last ? btnK("Enviar", "", "go", () => questionSend(st, id, p)) : btnK("Siguiente", "", "go", () => { p.i++; refresh(["dock"]); })));
  }

  function renderDock() {
    const st = cur(), d = V.dock;
    clear(d);
    const p = st && st.pend[0];
    d.hidden = !p;
    if (!p) return;
    if (p.k === "q" && p.min) d.append(h("div.qmin", h("span.ice", "ICE // DECISIÓN"), "Pregunta pendiente del agente", h("button.btn.go", { onclick: () => { p.min = false; refresh(["dock"]); } }, "Abrir")));
    else d.append(p.k === "perm" ? permCard(p, st) : p.k === "plan" ? planCard(p) : questionCard(p, st));
    if (st.pend.length > 1) d.append(h("p.more", st.pend.length - 1 + " más en espera"));
  }

  /* ---------- aviso de relevo y franjas ---------- */
  function renderNote() {
    const st = cur(), n = V.note;
    clear(n);
    n.hidden = true;
    if (!st) return;
    const add = (cls, ...k) => { n.hidden = false; n.append(h("div.strip." + cls, { role: "status" }, ...k)); };
    if (st.relay) {
      const set = (v, msg) => { st.relay = v; if (msg) st.msgs.push(N(msg)); refresh(["note", "feed"]); };
      const keep = btnK("Quedarme aquí", "", "", () => set(null, "Te quedaste en esta sesión"));
      const drop = btnK("Descartar", "", "", () => set(null));
      if (st.relay === "pending") add("cy", h("b", "Relevo en curso"), "RAM al " + st.ctx + " %: preparando una sesión nueva con el resumen…");
      else if (st.relay === "error") add("err", h("b", "No se pudo relevar"), "El relevo falló y la sesión sigue aquí.", btnK("Reintentar", "", "go", () => { st.relay = "pending"; refresh(["note"]); setTimeout(() => { st.relay = "done"; NET.sessions.update(NET.state.session, { relay: true }); refresh(["note"]); }, reduce ? 0 : 1200); }), keep, drop);
      else add("warn", h("b", "Sesión relevada"), "RAM al " + st.ctx + " %: el trabajo continúa en una sesión nueva.", keep, btnK("Reintentar", "", "", () => { st.relay = "pending"; refresh(["note"]); setTimeout(() => { st.relay = "done"; refresh(["note"]); }, reduce ? 0 : 1200); }), drop);
    }
    if (st.load === "updating") add("cy", "Actualizando…");
  }

  /* ---------- AgentBar ---------- */
  const usage = (ag) => D.usage[ag] || {};
  function ctxPopover(st, ag) {
    const u = usage(ag), lim = (l, v) => h("div.lim", h("span", l), v == null ? h("small", "sin datos") : [h("div.bar" + (v >= CRIT_AT ? ".hot" : v >= WARN_AT ? ".warn" : ""), h("i", { style: "width:" + v + "%" })), h("b", v + " %")]);
    return h("div.ctxp", h("div.cap", "RAM · contexto"),
      h("div.bar.big" + (st.ctx >= CRIT_AT ? ".hot" : st.ctx >= WARN_AT ? ".warn" : ""), h("i", { style: "width:" + st.ctx + "%" }), h("em.mk", { style: "left:" + WARN_AT + "%" }, "Aviso"), h("em.mk.c", { style: "left:" + CRIT_AT + "%" }, "Crítico")),
      h("p", h("b", st.ctx + " %"), " de la ventana en uso" + (st.ctx >= CRIT_AT ? ": crítico, compacta o releva ya." : st.ctx >= WARN_AT ? ": en zona de aviso." : ".")),
      h("div.cap", "Límites de uso"), lim("5 h", u.five), lim("Semana", u.week));
  }

  function renderBar() {
    const st = cur(), s = curSess(), b = V.bar;
    clear(b);
    b.hidden = !s;
    if (!s) return;
    const ag = s.agent, p = D.projects.find((x) => x.id === s.project) || D.projects[0];
    const thought = st.busy ? (s.act || "Pensando…") : p.path + " · " + p.branch;
    const ctxCls = st.ctx >= CRIT_AT ? "crit" : st.ctx >= WARN_AT ? "warn" : "";
    V.btnModel = h("button.ab-b", { "aria-haspopup": "menu", "aria-expanded": "false", title: "Modelo (F7)", onclick: (e) => menu(e.currentTarget, MODELS[ag].map((m) => ({ label: m, on: m === st.model, hint: m === st.model ? "en uso" : "", run: () => { st.model = m; st.msgs.push(N("Modelo: " + m)); refresh(["bar", "feed"]); } })), "Modelo") }, h("span.k", "Modelo"), st.model, h("kbd", "F7"));
    V.btnMode = h("button.ab-b", { "aria-haspopup": "menu", "aria-expanded": "false", title: "Modo de permisos (Shift+Tab)", onclick: (e) => menu(e.currentTarget, MODES[ag].map((m) => ({ label: m, on: m === st.mode, run: () => { st.mode = m; refresh(["bar"]); } })), "Modo de permisos") }, h("span.k", "Permisos"), st.mode, h("kbd", "⇧Tab"));
    V.btnMore = h("button.ab-b.mini", { "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "Más acciones", title: "Más acciones", onclick: (e) => menu(e.currentTarget, moreItems(), "Más acciones") }, "⋯");
    const ctxBtn = h("button.ab-b.ctx." + ctxCls, { "aria-haspopup": "dialog", "aria-expanded": "false", title: "Contexto", onclick: (e) => pop(e.currentTarget, ctxPopover(st, ag), "wide", "dialog") },
      h("span.k", "Ctx"), h("b", st.ctx + " %"), h("span.seg", { "aria-hidden": "true" }, Array.from({ length: 10 }, (_, i) => h("i" + (st.ctx > i * 10 ? (i * 10 >= CRIT_AT - 10 ? ".c" : i * 10 >= WARN_AT - 10 ? ".w" : ".on") : "")))));
    b.append(h("div.ab-l", NET.statusMark(s.st), NET.agentMark(ag),
      h("div.ab-t", h("button.ab-title", { title: "Renombrar la sesión (Ctrl+R)", onclick: () => NET.open("rename", { id: s.id, title: s.title }) }, s.title), h("small", { title: thought }, thought))),
      h("div.ab-r", V.btnModel, V.btnMode,
        ag === "codex" ? h("button.ab-b", { "aria-haspopup": "menu", "aria-expanded": "false", onclick: (e) => menu(e.currentTarget, ["Normal", "Plan"].map((m) => ({ label: m, on: m === st.collab, run: () => { st.collab = m; refresh(["bar"]); } })), "Colaboración") }, h("span.k", "Colaboración"), st.collab) : null,
        ctxBtn,
        st.busy ? h("button.ab-b.stop", { onclick: interrupt }, "Interrumpir", h("kbd", "Ctrl+C")) : null,
        st.ended && !st.busy ? h("button.ab-b.go", { onclick: restart }, "Reiniciar", h("kbd", "F4")) : null,
        V.btnMore));
  }

  function moreItems() {
    const st = cur(), id = NET.state.session;
    return [
      { label: "Buscar", kbd: "Ctrl+F", run: () => toggleSearch(true) },
      { label: st.term.open ? "Cerrar terminal" : "Abrir terminal", run: () => { st.term.open = !st.term.open; refresh(["tray"]); } },
      { label: "Exportar a Markdown", run: () => NET.open("export", { id }) },
      { label: "Disposición: " + LAYOUTS[NET.state.layout][1], kbd: "F3", run: () => cycleLayout() },
      { label: st.sel ? "Salir del modo selección" : "Seleccionar mensajes", kbd: "F9", run: () => toggleSel() },
      { label: "Compactar el contexto", run: compact },
      { label: "Relevar a una sesión nueva", run: relayNow },
    ];
  }
  function compact() {
    const st = cur();
    NET.open("confirm", { title: "Compactar el contexto", text: "Se resumirá la conversación para liberar RAM. El historial completo se conserva.", ok: "Compactar", onok: () => { st.ctx = 18; st.msgs.push(N("Contexto compactado: RAM al 18 %")); refresh(["bar", "feed"]); } });
  }
  function relayNow() {
    const st = cur(), id = NET.state.session;
    NET.open("confirm", { title: "Relevar a una sesión nueva", text: "Se abrirá una sesión con un resumen de esta y el trabajo seguirá allí.", ok: "Relevar", onok: () => {
      st.relay = "pending"; refresh(["note"]);
      setTimeout(() => { st.relay = "done"; NET.sessions.update(id, { relay: true }); refresh(["note", "bar"]); }, reduce ? 0 : 1500);
    } });
  }
  function interrupt() {
    const st = cur(), id = NET.state.session;
    if (!st || !st.busy) return;
    clearInterval(st.stream);
    st.busy = false; st.ended = "interrumpida";
    st.msgs.forEach((m) => { m.streaming = false; if (m.t === "tool" && m.st === "run") m.st = "fail"; });
    st.msgs.push(N("Interrumpido por ti"));
    NET.sessions.update(id, { st: "idle", act: "" });
    refresh(["bar", "feed", "tray"]);
  }
  function restart() {
    const st = cur(), id = NET.state.session;
    if (!st || !st.ended || st.busy) return;
    st.ended = null; st.msgs.push(N("Sesión reiniciada"));
    NET.sessions.update(id, { st: "idle", act: "" });
    refresh(["bar", "feed"]);
  }
  function cycleLayout(to) {
    NET.state.layout = to == null ? (NET.state.layout + 1) % LAYOUTS.length : to;
    if (V) V.cv.dataset.lay = LAYOUTS[NET.state.layout][0];
    NET.toast("Disposición: " + LAYOUTS[NET.state.layout][1], { kind: "info" });
    refresh(["bar"]);
  }

  /* ---------- bandeja: swarm, cola, terminal, macros ---------- */
  const TERM_MAX = 60;
  function termPrint(st, kind, text) {
    const t = st.term;
    t.lines.push([kind, text]);
    if (t.lines.length > TERM_MAX) { t.lines.splice(0, t.lines.length - TERM_MAX); t.trim = true; }
    paintTerm(st);
  }
  function paintTerm(st) {
    const t = st.term;
    if (!t.el) return;
    const out = t.el.querySelector(".tm-out");
    clear(out);
    if (t.trim) out.append(h("div.tm-trim", "Salida recortada"));
    t.lines.forEach(([k, x]) => out.append(h("div." + k, x)));
    out.scrollTop = out.scrollHeight;
    t.el.querySelector(".tm-cancel").hidden = !t.running;
  }
  function termTimed(st, lines, fail) {
    const t = st.term;
    t.running = true; t.timers = [];
    lines.forEach(([k, x], i) => t.timers.push(setTimeout(() => { termPrint(st, k, x); if (i === lines.length - 1) { t.running = false; paintTerm(st); } }, reduce ? 0 : 500 * (i + 1))));
    paintTerm(st);
  }
  function termRun(st, raw) {
    const t = st.term, cmd = raw.trim();
    if (!cmd || t.running) return;
    termPrint(st, "in", "$ " + cmd);
    const [c, ...a] = cmd.split(/\s+/);
    if (c === "clear") { t.lines = []; t.trim = false; paintTerm(st); }
    else if (c === "ls") termPrint(st, "out", FILES.map((f) => f.split("/")[0]).filter((v, i, x) => x.indexOf(v) === i).join("  "));
    else if (cmd === "git status") ["En la rama feat/auth", "Cambios sin preparar:", "  modificado:   src/auth/token.rs", "Archivos sin seguimiento:", "  src/auth/keyset.rs"].forEach((l) => termPrint(st, "out", l));
    else if (c === "echo") termPrint(st, "out", a.join(" "));
    else if (c === "seq") { const n = Math.min(400, Math.max(1, parseInt(a[0], 10) || 10)); for (let i = 1; i <= n; i++) termPrint(st, "out", String(i)); }
    else if (cmd.startsWith("cargo test")) termTimed(st, [["out", "running 6 tests"], ["out", "test auth::rotates_keys ... ok"], ["err", "warning: unused import: `std::fmt`"], ["out", "test result: ok. 6 passed; 0 failed"]]);
    else if (c === "sleep") termTimed(st, [["out", "listo tras dormir"]]);
    else termPrint(st, "err", "bash: " + c + ": orden no encontrada");
  }
  function termCancel(st) {
    const t = st.term;
    (t.timers || []).forEach(clearTimeout);
    t.running = false; t.timers = [];
    termPrint(st, "err", "^C cancelado");
  }
  function buildTerm(st) {
    const s = curSess(), p = D.projects.find((x) => x.id === s.project) || D.projects[0];
    const input = h("input.in", { "aria-label": "Comando en la carpeta del proyecto", autocomplete: "off", spellcheck: "false", placeholder: "Comando en la carpeta del proyecto · Enter ejecuta · Esc cierra" });
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); st.term.open = false; refresh(["tray"]); } });
    st.term.el = h("section.term", { "aria-label": "Terminal del proyecto" },
      h("header", h("span.cap", "Terminal · " + p.path), h("span.sp"), h("button.btn.tm-cancel", { hidden: true, onclick: () => termCancel(st) }, "Cancelar"), h("button.btn", { onclick: () => { st.term.open = false; refresh(["tray"]); } }, "Cerrar")),
      h("div.tm-out", { role: "log", tabindex: "0", "aria-label": "Salida del terminal" }),
      h("form.tm-in", { onsubmit: (e) => { e.preventDefault(); termRun(st, input.value); input.value = ""; } }, h("span", "$"), input));
    paintTerm(st);
    return st.term.el;
  }

  function swarmLive(st, sid) {
    const ds = NET.chatData.live(sid);
    if (!ds.length) return null;
    return h("section.swl", { "aria-label": "Subagentes activos" },
      h("header", h("span.cap", "Daemons activos · " + ds.length), h("span.av", ds.map((d) => h("i." + d.st, { title: d.name }, d.id))), h("span.sp"),
        h("button.lnk", { onclick: () => NET.open("swarm", { sid }) }, "Ver todos"),
        h("button.lnk", { "aria-expanded": String(!st.swFold), onclick: () => { st.swFold = !st.swFold; refresh(["tray"]); } }, st.swFold ? "Mostrar tablero" : "Plegar tablero")),
      st.swFold ? null : h("div.swb", ds.map((d) => h("article.dc", h("header", h("i." + d.st, d.id), h("b", d.name), NET.statusMark(d.st)), h("p", d.task),
        h("code", "› " + (d.msg || d.log[d.log.length - 1])),
        h("div.dact", h("button.lnk", { onclick: () => { NET.side && NET.side.show("ahora"); } }, "Abrir en «Ahora»"), h("button.lnk", { onclick: () => NET.open("agent", { id: d.id, sid }) }, "Inspeccionar"))))));
  }

  function queueStrip(st) {
    if (!st.queue.length) return null;
    const mv = (i, d) => { const j = i + d; if (j < 0 || j >= st.queue.length) return; [st.queue[i], st.queue[j]] = [st.queue[j], st.queue[i]]; refresh(["tray"]); };
    return h("section.qs", { "aria-label": "Cola de órdenes" },
      h("header", h("span.cap", "En cola (" + st.queue.length + ")"), st.paused ? h("span.chip.warn", "En pausa") : null, h("span.sp"),
        h("button.btn", { onclick: () => { st.paused = !st.paused; refresh(["tray"]); if (!st.paused) drain(st); } }, st.paused ? "Reanudar" : "Pausar")),
      h("ol", st.queue.map((q, i) => h("li", q.edit ? h("input.in", { value: q.text, "aria-label": "Editar orden en cola", onkeydown: (e) => { if (e.key === "Enter") { q.text = e.target.value.trim() || q.text; q.edit = false; refresh(["tray"]); } else if (e.key === "Escape") { e.stopPropagation(); q.edit = false; refresh(["tray"]); } } })
        : h("span.qt", q.text), q.doubt ? h("span.chip.warn", { title: "No se pudo confirmar que el agente la recibiera" }, "entrega dudosa") : null,
        h("span.qa", h("button", { "aria-label": "Editar", title: "Editar", onclick: () => { q.edit = true; refresh(["tray"]); } }, "✎"), h("button", { "aria-label": "Subir", title: "Subir", disabled: i === 0, onclick: () => mv(i, -1) }, "↑"),
          h("button", { "aria-label": "Bajar", title: "Bajar", disabled: i === st.queue.length - 1, onclick: () => mv(i, 1) }, "↓"), h("button.x", { "aria-label": "Descartar", title: "Descartar", onclick: () => { st.queue.splice(i, 1); refresh(["tray"]); } }, "×"))))));
  }

  function renderTray() {
    const st = cur(), s = curSess(), t = V.tray;
    const keep = st && st.term && st.term.el && st.term.el.contains(document.activeElement);
    clear(t);
    t.hidden = !st;
    if (!st) return;
    t.append(...[swarmLive(st, NET.state.session), queueStrip(st), st.term.open ? (st.term.el || buildTerm(st)) : null].filter(Boolean),
      h("div.mb-row", h("button.chip.cy", { onclick: () => NET.open("macro-list", { sid: NET.state.session }), title: "Macros (quickhacks)" }, "Macros"),
        h("button.chip" + (st.term.open ? ".acc" : ""), { "aria-pressed": String(st.term.open), onclick: () => { st.term.open = !st.term.open; refresh(["tray"]); } }, "Terminal"),
        h("button.chip", { onclick: () => NET.palette(), title: "Paleta de comandos" }, "Quickhacks ", h("kbd", "Ctrl+K")), h("span.sp"),
        st.busy ? h("span.pill", { role: "status" }, h("i", { "aria-hidden": "true" }), h("span", { "data-pill": "" }, ""), h("kbd", "Ctrl+C")) : null));
    if (keep) { const i = st.term.el.querySelector("input"); if (i) i.focus(); }
    tickPills();
  }
  function tickPills() {
    if (!live()) return;
    const st = cur(), s = curSess();
    if (!st || !s) return;
    const since = st.startedAt || Date.now();
    document.querySelectorAll("[data-pill]").forEach((e) => { e.textContent = D.agents[s.agent] + " trabajando · " + clock(Date.now() - since); });
    document.querySelectorAll(".think.live .el").forEach((e) => { e.textContent = clock(Date.now() - since); });
  }

  /* ---------- composer ---------- */
  const dict = { phase: "idle", t0: 0, got: false, timers: [] };
  const ship = { phase: null, timers: [] };
  const rocket = () => h("svg.rk", { viewBox: "0 0 24 24", width: "18", height: "18", "aria-hidden": "true" }, h("path", { d: "M12 2c3 3 4 7 4 11l-4 3-4-3c0-4 1-8 4-11zM8 14l-3 4 4-1M16 14l3 4-4-1M12 17v5", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linejoin": "round" }), h("circle", { cx: "12", cy: "9", r: "1.6", fill: "currentColor" }));

  function setDict(phase) {
    dict.timers.forEach(clearTimeout); dict.timers = [];
    dict.phase = phase;
    if (phase === "rec") dict.t0 = Date.now();
    if (phase === "opening") dict.timers.push(setTimeout(() => setDict(dict.got ? "rec" : "downloading"), reduce ? 0 : 700));
    if (phase === "downloading") dict.timers.push(setTimeout(() => { dict.got = true; setDict("rec"); }, reduce ? 0 : 1400));
    if (phase === "trans") dict.timers.push(setTimeout(() => {
      dict.phase = "idle";
      if (V && V.ta) { V.ta.value += (V.ta.value ? " " : "") + "Revisa los tests que fallan en auth y propón un arreglo."; V.ta.dispatchEvent(new Event("input")); }
      renderComp();
    }, reduce ? 0 : 900));
    renderComp();
  }
  function dictToggle() { if (dict.phase === "idle") setDict("opening"); else if (dict.phase === "rec") setDict("trans"); }

  function setShip(phase, fail) {
    ship.timers.forEach(clearTimeout); ship.timers = [];
    ship.phase = phase;
    renderComp();
    if (!phase) return;
    const i = SHIP.findIndex((x) => x[0] === phase);
    if (i >= 0 && i < SHIP.length - 1) ship.timers.push(setTimeout(() => setShip(fail && SHIP[i + 1][0] === "engines" ? "fail" : SHIP[i + 1][0], fail), reduce ? 0 : 1000));
  }

  function addAtt(list) {
    const st = cur();
    const ok = list.filter((f) => /^image\//.test(f.type) || f.type === "application/pdf");
    if (list.length !== ok.length) NET.toast("Solo se pueden adjuntar imágenes o PDF", { kind: "warn" });
    ok.forEach((f) => st.att.push({ name: f.name, kind: f.type === "application/pdf" ? "PDF" : "img", size: f.size ? Math.max(1, Math.round(f.size / 1024)) + " KB" : "" }));
    renderComp();
  }

  function renderComp() {
    if (!live()) return;
    const st = cur(), m = V.cmeta, s = curSess();
    if (!st || !s) return;
    clear(m);
    if (st.att.length) m.append(h("div.strip-att", { role: "list", "aria-label": "Adjuntos" }, st.att.map((a, i) => h("span.chip.cy", { role: "listitem" }, a.kind + " · " + a.name, a.size ? h("small", a.size) : null, h("button", { "aria-label": "Quitar " + a.name, onclick: () => { st.att.splice(i, 1); renderComp(); } }, "×")))));
    if (isOff()) m.append(h("p.offl", { role: "status" }, "Sin conexión con el servicio. Tu texto se conserva y se podrá enviar al volver."));
    if (st.sendError) m.append(h("p.senderr", { role: "alert" }, st.sendError, h("button.btn", { onclick: () => { st.sendError = null; send(); } }, "Reintentar")));
    if (dict.phase === "rec") m.append(h("p.dictl", { role: "status" }, h("i", { "aria-hidden": "true" }), "Escuchando… ", h("b", { "data-dict": "" }, "0:00")));
    if (ship.phase) {
      const idx = SHIP.findIndex((x) => x[0] === ship.phase);
      const label = ship.phase === "fail" ? "No pudo despegar" : ship.phase === "confirm" ? "Falta confirmar" : SHIP[idx][1];
      m.append(h("div.shipst." + ship.phase, { role: "status" }, rocket(), h("b", label), h("span.steps4", { "aria-hidden": "true" }, SHIP.map((x, i) => h("i" + (i <= idx ? ".on" : "")))),
        ship.phase === "fail" || ship.phase === "confirm" ? h("button.btn", { onclick: () => setShip("prep") }, "Reintentar") : null,
        ship.phase === "done" ? h("button.btn", { onclick: () => setShip(null) }, "Nuevo lanzamiento") : null));
    }
    const b = V.crow;
    clear(b);
    const off = isOff();
    b.append(h("button.cb", { onclick: () => V.file.click(), title: "Adjuntar imagen o PDF (Alt+V pega)" }, "Adjuntar"),
      h("button.cb" + (dict.phase !== "idle" ? ".on" : ""), { "aria-pressed": String(dict.phase === "rec"), disabled: dict.phase === "opening" || dict.phase === "downloading" || dict.phase === "trans", onclick: dictToggle }, DICT_LABEL[dict.phase], dict.phase === "idle" ? h("kbd", "Alt+H") : null),
      h("button.cb.ship", { title: "Ship it", onclick: () => setShip("prep"), disabled: !!ship.phase && ship.phase !== "done" && ship.phase !== "fail" }, rocket(), "Ship it"),
      h("span.sp"),
      h("button.btn.go", { onclick: send, disabled: off && false, "aria-label": st.busy ? "Encolar" : "Enviar" }, st.busy ? "Encolar" : "Enviar", h("kbd", "Enter")));
    V.ta.placeholder = "Escribe una orden · / comandos · @ archivos";
    V.ta.disabled = false;
    tickDict();
  }
  function tickDict() { document.querySelectorAll("[data-dict]").forEach((e) => { e.textContent = clock(Date.now() - dict.t0); }); }

  /* sugerencias / y @ */
  function suggestions() {
    const ta = V.ta, pos = ta.selectionStart, before = ta.value.slice(0, pos);
    const sl = before.match(/^\/(\S*)$/), at = before.match(/(?:^|\s)@(\S*)$/);
    if (sl) return { kind: "/", items: SLASH.filter((x) => x[0].startsWith("/" + sl[1])).map((x) => ({ v: x[0], d: x[1], tag: x[2] ? "local" : "agente" })), start: 0 };
    if (at) return { kind: "@", items: FILES.filter((f) => f.toLowerCase().includes(at[1].toLowerCase())).map((f) => ({ v: "@" + f, d: "", tag: "archivo" })), start: pos - at[1].length - 1 };
    return null;
  }
  function renderSug() {
    const sg = V.sug, box = V.sugEl;
    clear(box);
    box.hidden = !sg || !sg.items.length;
    V.ta.setAttribute("aria-expanded", String(!box.hidden));
    if (box.hidden) return;
    sg.items.forEach((it, i) => box.append(h("button", { role: "option", id: "sg" + i, "aria-selected": String(i === sg.i), onmousedown: (e) => { e.preventDefault(); acceptSug(i); } }, h("b", it.v), h("small", it.d), h("span.chip", it.tag))));
    V.ta.setAttribute("aria-activedescendant", "sg" + sg.i);
  }
  function updateSug() { const s = suggestions(); V.sug = s ? Object.assign(s, { i: Math.min(V.sug && V.sug.i || 0, Math.max(0, s.items.length - 1)) }) : null; renderSug(); }
  function acceptSug(i) {
    const sg = V.sug, ta = V.ta;
    if (!sg || !sg.items[i]) return;
    const pos = ta.selectionStart;
    ta.value = ta.value.slice(0, sg.start) + sg.items[i].v + " " + ta.value.slice(pos);
    ta.selectionStart = ta.selectionEnd = sg.start + sg.items[i].v.length + 1;
    V.sug = null; renderSug(); ta.focus();
    const st = cur(); st.draft = ta.value;
  }

  /* envío y simulación de ejecución */
  function localSlash(text) {
    const id = NET.state.session, c = text.trim().split(/\s+/)[0];
    if (c === "/export") NET.open("export", { id });
    else if (c === "/worktrees") NET.open("worktrees", { id });
    else if (c === "/permissions") NET.go("settings", "permissions");
    else if (c === "/compact") compact();
    else return false;
    return true;
  }
  function send() {
    const st = cur();
    if (!st) return;
    const text = V.ta.value.trim();
    if (!text && !st.att.length) return;
    if (isOff()) { renderComp(); NET.toast("Sin conexión: tu texto se conserva", { kind: "warn" }); return; }
    if (text.startsWith("/") && localSlash(text)) { V.ta.value = ""; st.draft = ""; V.sug = null; renderSug(); return; }
    const att = st.att.map((a) => a.name);
    V.ta.value = ""; st.draft = ""; st.att = []; V.sug = null; renderSug();
    if (st.busy) { st.queue.push({ id: mid(), text, doubt: false }); refresh(["tray", "comp"]); return; }
    startRun(st, text, att.length ? att : null);
    renderComp();
  }
  function startRun(st, text, att) {
    const id = NET.state.session;
    st.msgs.push(U(text, att));
    st.busy = true; st.ended = null; st.startedAt = Date.now();
    NET.sessions.update(id, { st: "work", act: "Pensando…" });
    const th = TH("", true);
    st.msgs.push(th);
    refresh(["feed", "bar", "tray"]);
    st.timer = setTimeout(() => {
      th.live = false; th.text = "Reviso el contexto del proyecto antes de responder.";
      const a = A("", { streaming: true });
      st.msgs.push(a);
      const full = "Entendido. Tomo la orden «" + text.slice(0, 60) + "» y empiezo por localizar los archivos implicados.\n\n- Primero leo el código existente.\n- Después propongo el cambio mínimo.";
      let i = 0;
      st.stream = setInterval(() => {
        i += 5; a.text = full.slice(0, i);
        if (i >= full.length) {
          clearInterval(st.stream); a.streaming = false; st.busy = false;
          NET.sessions.update(id, { st: "idle", act: "" });
          refresh(["bar", "tray"]); drain(st);
        }
        refresh(["feed"]);
      }, reduce ? 1 : 70);
    }, reduce ? 0 : 900);
  }
  function drain(st) {
    if (st.busy || st.paused || !st.queue.length) return;
    const q = st.queue.shift();
    setTimeout(() => { if (!st.busy) { startRun(st, q.text); refresh(["tray"]); } }, reduce ? 0 : 500);
  }

  /* ---------- búsqueda (Ctrl+F) y selección (F9) ---------- */
  function clearMarks() {
    V.feed.querySelectorAll("mark.hit").forEach((mk) => mk.replaceWith(document.createTextNode(mk.textContent)));
    V.feed.normalize();
  }
  function applySearch(keep) {
    const S = V.search;
    if (!S) return;
    clearMarks();
    S.hits = [];
    const q = S.q.trim().toLowerCase();
    if (q) {
      const nodes = [], w = document.createTreeWalker(V.feed, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const n = w.currentNode; if (n.parentElement && !n.parentElement.closest("button,mark,.cp,.sc") && n.nodeValue.toLowerCase().includes(q)) nodes.push(n); }
      nodes.forEach((n) => {
        const txt = n.nodeValue, low = txt.toLowerCase(), frag = document.createDocumentFragment();
        let last = 0, idx = low.indexOf(q);
        while (idx >= 0) { frag.append(txt.slice(last, idx)); const mk = h("mark.hit", txt.slice(idx, idx + q.length)); frag.append(mk); S.hits.push(mk); last = idx + q.length; idx = low.indexOf(q, last); }
        frag.append(txt.slice(last));
        n.replaceWith(frag);
      });
    }
    if (!keep) S.i = 0;
    S.i = Math.min(S.i, Math.max(0, S.hits.length - 1));
    const c = S.hits[S.i];
    S.hits.forEach((x) => x.classList.toggle("cur", x === c));
    if (c && !keep) c.scrollIntoView({ block: "center" });
    V.scount.textContent = !q ? "" : S.hits.length ? S.i + 1 + " de " + S.hits.length : "Sin coincidencias";
  }
  function searchStep(d) {
    const S = V.search;
    if (!S || !S.hits.length) return;
    S.i = (S.i + d + S.hits.length) % S.hits.length;
    S.hits.forEach((x, i) => x.classList.toggle("cur", i === S.i));
    S.hits[S.i].scrollIntoView({ block: "center" });
    V.scount.textContent = S.i + 1 + " de " + S.hits.length;
  }
  function toggleSearch(on) {
    const open = on == null ? !V.search : on;
    if (!open) { if (V.search) { clearMarks(); V.search = null; } V.sbar.hidden = true; V.ta && V.ta.focus(); return; }
    V.search = V.search || { q: "", i: 0, hits: [] };
    V.sbar.hidden = false; V.sin.focus(); V.sin.select();
  }
  function toggleSel() {
    const st = cur();
    st.sel = st.sel ? null : new Set();
    renderFeed(); renderSelBar();
  }
  function renderSelBar() {
    const st = cur(), b = V.selbar;
    clear(b);
    b.hidden = !st.sel;
    if (!st.sel) return;
    b.append(h("b", st.sel.size + " seleccionados"), h("button.btn", { disabled: !st.sel.size, onclick: () => copyText(st.msgs.filter((m) => st.sel.has(m.id)).map(plain).join("\n\n")) }, "Copiar selección"), h("button.btn", { onclick: toggleSel }, "Salir del modo selección"));
  }

  /* ---------- estados sin sesión ---------- */
  function firstRun() {
    const noProj = NET.chat.noProjects;
    return h("section.fr", { "aria-labelledby": "fr-t" },
      h("div.cap", "NET // sin enlace de sesión"),
      h("h2#fr-t", noProj ? "Añade tu primer proyecto" : "Ninguna sesión abierta"),
      h("ol.frs",
        h("li", h("b", "Añade un proyecto"), h("span", "Una carpeta local o un repositorio de GitHub."), h("button.btn" + (noProj ? ".go" : ""), { onclick: () => NET.open("projects") }, "Proyectos")),
        h("li", h("b", "Abre una sesión"), h("span", "Elige agente (Claude, Codex o Cursor), modelo y permisos."), h("button.btn" + (noProj ? "" : ".go"), { onclick: () => NET.open("launcher") }, "Nueva sesión")),
        h("li", h("b", "Da una orden"), h("span", "Escribe en el composer; usa / para comandos y @ para archivos."))),
      h("p.hint", h("kbd", "F2"), " nueva sesión · ", h("kbd", "Ctrl+K"), " paleta de comandos"));
  }
  function noChatsView() {
    return h("section.fr.bad", { role: "alert" }, h("div.cap", "BLACKWALL // servicio"), h("h2", "Este servicio no puede alojar chats"),
      h("p", "El servicio conectado es de solo lectura o una versión sin soporte de chat. Las sesiones no se pueden abrir desde aquí."),
      h("div.acts", h("button.btn.go", { onclick: () => NET.banner("old") }, "Qué falta y qué hacer"), h("button.btn", { onclick: () => { NET.chat.noChats = false; NET.go("chat"); } }, "Comprobar de nuevo")));
  }

  /* ---------- montaje ---------- */
  NET.state.layout = NET.state.layout || 0;
  NET.view("chat", { title: "Chat", mount(root) {
    V = null;
    root.classList.add("cvroot");
    const sid = NET.state.session;
    if (NET.chat.noChats) { root.append(noChatsView()); return; }
    if (!sid || !NET.sessions.get(sid)) { root.append(firstRun()); return; }
    const st = getSt(sid);
    const file = h("input", { type: "file", accept: "image/*,application/pdf", multiple: true, hidden: true, "aria-label": "Adjuntar archivos", onchange: (e) => { addAtt([...e.target.files]); e.target.value = ""; } });
    const ta = h("textarea", { rows: "2", "aria-label": "Escribe una orden", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", placeholder: "Escribe una orden · / comandos · @ archivos", spellcheck: "false" });
    ta.value = st.draft || "";
    ta.addEventListener("input", () => { st.draft = ta.value; ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 160) + "px"; updateSug(); });
    ta.addEventListener("click", updateSug);
    ta.addEventListener("keydown", (e) => {
      const sg = V.sug && V.sug.items.length ? V.sug : null;
      if (sg && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); sg.i = (sg.i + (e.key === "ArrowDown" ? 1 : -1) + sg.items.length) % sg.items.length; renderSug(); }
      else if (sg && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && ta.value.trim() !== sg.items[sg.i].v))) { e.preventDefault(); acceptSug(sg.i); }
      else if (sg && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); V.sug = null; renderSug(); }
      else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    const sin = h("input.in", { type: "search", "aria-label": "Buscar en la conversación", placeholder: "Buscar en la conversación", autocomplete: "off" });
    const scount = h("span.sc-n", { role: "status" });
    sin.addEventListener("input", () => { V.search.q = sin.value; applySearch(); });
    sin.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); searchStep(e.shiftKey ? -1 : 1); } else if (e.key === "Escape") { e.stopPropagation(); toggleSearch(false); } });
    const sbar = h("div.sbar", { hidden: true, role: "search" }, sin, scount, h("button.btn", { "aria-label": "Anterior", onclick: () => searchStep(-1) }, "↑"), h("button.btn", { "aria-label": "Siguiente", onclick: () => searchStep(1) }, "↓"), h("button.btn", { "aria-label": "Cerrar búsqueda", onclick: () => toggleSearch(false) }, "×"));
    const feed = h("div.cv-feed", { role: "log", "aria-live": "polite", "aria-label": "Conversación", tabindex: "0" });
    const dz = h("div.dz", { hidden: true, "aria-hidden": "true" }, h("b", "Suelta imágenes o PDF para adjuntarlos"));
    const sugEl = h("div.sug", { role: "listbox", "aria-label": "Sugerencias", hidden: true });
    const cmeta = h("div.cmeta"), crow = h("div.crow");
    V = { root, ta, sin, scount, sbar, feed, file, sugEl, cmeta, crow, search: null, sug: null, fed: null,
      cv: h("div.cv", { "data-lay": LAYOUTS[NET.state.layout][0] }), bar: h("header.cv-bar"), note: h("div.cv-note"), dock: h("div.cv-dock"), tray: h("div.cv-tray"), selbar: h("div.selbar", { hidden: true }) };
    const comp = h("div.cv-comp", cmeta, h("div.cbox", sugEl, h("span.pr", { "aria-hidden": "true" }, "›"), ta, file), crow);
    const drop = { n: 0 };
    V.cv.addEventListener("dragenter", (e) => { e.preventDefault(); drop.n++; dz.hidden = false; });
    V.cv.addEventListener("dragover", (e) => e.preventDefault());
    V.cv.addEventListener("dragleave", () => { if (--drop.n <= 0) { drop.n = 0; dz.hidden = true; } });
    V.cv.addEventListener("drop", (e) => { e.preventDefault(); drop.n = 0; dz.hidden = true; addAtt([...(e.dataTransfer ? e.dataTransfer.files : [])]); });
    const side = h("aside.cv-side#side", { "aria-label": "Panel lateral" });
    V.cv.append(h("div.cv-main", V.bar, V.note, h("div.cv-feedw", sbar, V.selbar, feed, dz), V.dock, V.tray, comp), side, h("div.cv-scrim", { onclick: () => NET.side && NET.side.toggle(false) }));
    root.append(V.cv);
    if (NET.side) NET.side.mount(side);
    refresh();
    renderSelBar();
    ta.dispatchEvent(new Event("input"));
    if (st.pend.length === 0) ta.focus({ preventScroll: true });
  } });

  setInterval(() => { tickPills(); tickDict(); }, 1000);

  /* ---------- teclado del chat ---------- */
  const modalOpen = () => !!document.querySelector("#dlg-host .dlg-wrap") || !$("#palette").hidden;
  function cycleMode() {
    const st = cur(), list = MODES[curSess().agent];
    st.mode = list[(list.indexOf(st.mode) + 1) % list.length];
    NET.toast("Modo de permisos: " + st.mode, { kind: "info" });
    refresh(["bar"]);
  }
  function copyLast() {
    const m = cur().msgs.slice().reverse().find((x) => x.t === "asst" && x.text);
    if (m) copyText(m.text); else NET.toast("No hay respuestas que copiar", { kind: "warn" });
  }
  function pasteImage() { addAtt([{ name: "captura-" + (Date.now() % 1000) + ".png", type: "image/png", size: 48000 }]); }
  const CARD_KEYS = {
    perm: { y: "allow", s: "session", a: "always", n: "deny", d: "reason", e: "self" },
    plan: { e: "edits", m: "manual", d: "changes", n: "no" },
  };
  document.addEventListener("keydown", (e) => {
    if (!live() || modalOpen() || e.isComposing) return;
    const st = cur();
    if (!st) return;
    const k = e.key, lk = k.toLowerCase(), field = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName), p = st.pend[0];
    const used = () => e.preventDefault();
    if (k === "F3") { cycleLayout(); used(); }
    else if (k === "F4") { restart(); used(); }
    else if (k === "F7") { V.btnModel && V.btnModel.click(); used(); }
    else if (k === "F9") { toggleSel(); used(); }
    else if (e.ctrlKey && !e.shiftKey && lk === "f") { toggleSearch(true); used(); }
    else if (e.ctrlKey && !e.shiftKey && lk === "c") { if (st.busy && !String(getSelection())) { interrupt(); used(); } }
    else if (e.shiftKey && k === "Tab" && !e.altKey && (e.target === V.ta || e.target === document.body || e.target.id === "stage")) { cycleMode(); used(); }
    else if (e.altKey && lk === "c") { copyLast(); used(); }
    else if (e.altKey && lk === "v") { pasteImage(); used(); }
    else if (e.altKey && lk === "h") { dictToggle(); used(); }
    else if (e.altKey && lk === "y") { decidePerm("allow"); used(); }
    else if (e.altKey && lk === "d") { decidePerm("deny"); used(); }
    else if ((k === "PageUp" || k === "PageDown") && !e.altKey && (!field || e.target === V.ta)) { V.feed.scrollBy({ top: (k === "PageUp" ? -1 : 1) * V.feed.clientHeight * 0.85 }); used(); }
    else if (k === "Escape" && p && p.k === "q" && !p.min && !popCur) { p.min = true; refresh(["dock"]); }
    else if (!field && p && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (p.k === "q" && /^[1-9]$/.test(k) && !p.min) { const s = p.steps[p.i], o = +k - 1; if (s.opts[o]) { const a = (p.ans[p.i] = p.ans[p.i] || { sel: new Set(), other: "" }); if (s.multi) { a.sel.has(o) ? a.sel.delete(o) : a.sel.add(o); } else a.sel = new Set([o]); refresh(["dock"]); used(); } }
      else if (p.k === "perm" && CARD_KEYS.perm[lk] && (lk !== "e" || p.kind === "cmd")) { decidePerm(CARD_KEYS.perm[lk]); used(); }
      else if (p.k === "plan" && CARD_KEYS.plan[lk]) { planDecide(CARD_KEYS.plan[lk]); used(); }
    }
  });

  /* ---------- API pública del módulo ---------- */
  function ensure(fn) {
    return () => {
      if (!NET.state.session && NET.sessions.visible()[0]) NET.state.session = NET.sessions.visible()[0].id;
      if (!live()) NET.go("chat");
      if (live()) fn();
    };
  }
  function addPending(kind) {
    const st = cur(), id = NET.state.session;
    if (!st) return;
    st.pend.push(kind === "plan" ? mkPlan() : kind === "q" ? mkQuestion()
      : kind === "diff" ? { k: "perm", tool: "Edit", kind: "diff", path: "src/auth/token.rs", diff: DIFF }
        : kind === "data" ? { k: "perm", tool: "WebFetch", kind: "data", data: { url: "https://docs.rs/jsonwebtoken", prompt: "Cómo rotar claves" } }
          : { k: "perm", tool: "Bash", kind: "cmd", cmd: "cargo test --all", why: "Comprobar que todo compila tras el cambio." });
    NET.sessions.update(id, { st: "wait", act: "Esperando tu decisión" });
    refresh();
  }
  const ctxSet = (v) => ensure(() => { const st = cur(); st.ctx = v; refresh(["bar"]); })();
  const setLoad = (v) => ensure(() => { cur().load = v; refresh(["feed", "note"]); })();

  NET.chat = { noChats: false, noProjects: false, st: getSt, cur, pendingCount, refresh,
    denyWithReason: (id, reason) => { if (NET.state.session === id) decidePerm("reason", (reason || "").trim() || "sin motivo"); },
    interrupt, restart, cycleLayout, toggleSearch: (o) => ensure(() => toggleSearch(o))(), compact, relayNow,
    toggleSelection: () => ensure(toggleSel)() };

  NET.sessions.on(() => { if (live()) { refresh(["bar", "note"]); } });
  const ob = NET.banner;
  NET.banner = function (kind) { ob.call(NET, kind); refresh(["comp"]); };

  /* ---------- paleta ---------- */
  const C = (id, title, keys, run) => NET.cmd({ id: "chat." + id, title, group: "Chat", keys, run: ensure(run) });
  C("layout", "Cambiar disposición del chat", "F3", () => cycleLayout());
  C("interrupt", "Interrumpir al agente", "Ctrl+C", interrupt);
  C("restart", "Reiniciar la sesión", "F4", restart);
  C("model", "Cambiar modelo", "F7", () => V.btnModel && V.btnModel.click());
  C("mode", "Ciclar modo de permisos", "Shift+Tab", cycleMode);
  C("search", "Buscar en la conversación", "Ctrl+F", () => toggleSearch(true));
  C("select", "Modo selección de mensajes", "F9", toggleSel);
  C("copylast", "Copiar la última respuesta", "Alt+C", copyLast);
  C("paste", "Pegar imagen", "Alt+V", pasteImage);
  C("dictate", "Dictar", "Alt+H", dictToggle);
  C("terminal", "Abrir o cerrar terminal", "", () => { const st = cur(); st.term.open = !st.term.open; refresh(["tray"]); });
  C("export", "Exportar a Markdown", "", () => NET.open("export", { id: NET.state.session }));
  C("compact", "Compactar el contexto", "", compact);
  C("relay", "Relevar a una sesión nueva", "", relayNow);
  C("allow", "Permitir la acción pendiente", "Alt+Y", () => decidePerm("allow"));
  C("deny", "Denegar la acción pendiente", "Alt+D", () => decidePerm("deny"));
  C("shipit", "Ship it", "", () => setShip("prep"));

  /* ---------- estados de demostración ---------- */
  const G1 = "Chat · carga";
  NET.demo(G1, "Cargando (esqueleto)", () => setLoad("skel"));
  NET.demo(G1, "Cargando lento", () => setLoad("slow"));
  NET.demo(G1, "Actualizando…", () => setLoad("updating"));
  NET.demo(G1, "Error al cargar", () => setLoad("error"));
  NET.demo(G1, "Chat vacío", ensure(() => { const st = cur(); st.load = "ok"; st.demoMsgs = st.msgs; st.msgs = []; st.older = 0; refresh(); }));
  NET.demo(G1, "Chat normal", ensure(() => { const st = cur(); st.load = "ok"; if (st.demoMsgs) { st.msgs = st.demoMsgs; st.demoMsgs = null; } refresh(); }));
  NET.demo(G1, "Historia anterior", ensure(() => { const st = cur(); st.older = 2; refresh(["feed"]); }));
  NET.demo(G1, "Servicio sin chats", () => { NET.chat.noChats = true; NET.go("chat"); });
  NET.demo(G1, "FirstRun: sin sesión", () => { NET.chat.noChats = false; NET.sessions.setEmpty(true); });
  NET.demo(G1, "FirstRun: sin proyectos", () => { NET.chat.noChats = false; NET.chat.noProjects = true; NET.sessions.setEmpty(true); });
  NET.demo(G1, "Restaurar sesiones", () => { NET.chat.noChats = false; NET.chat.noProjects = false; NET.sessions.setEmpty(false); NET.go("chat"); });
  const G2 = "Chat · decisiones (ICE)";
  NET.demo(G2, "Permiso: comando", ensure(() => addPending("cmd")));
  NET.demo(G2, "Permiso: diff", ensure(() => addPending("diff")));
  NET.demo(G2, "Permiso: datos", ensure(() => addPending("data")));
  NET.demo(G2, "Plan propuesto", ensure(() => addPending("plan")));
  NET.demo(G2, "Pregunta al usuario", ensure(() => addPending("q")));
  NET.demo(G2, "Limpiar pendientes", ensure(() => { cur().pend = []; NET.sessions.update(NET.state.session, { st: "idle", act: "" }); refresh(); }));
  const G3 = "Chat · RAM y relevo";
  NET.demo(G3, "Contexto 45 %", () => ctxSet(45));
  NET.demo(G3, "Contexto 75 % (aviso)", () => ctxSet(75));
  NET.demo(G3, "Contexto 95 % (crítico)", () => ctxSet(95));
  NET.demo(G3, "Relevo en curso", ensure(() => { cur().relay = "pending"; refresh(["note"]); }));
  NET.demo(G3, "Relevo con error", ensure(() => { cur().relay = "error"; refresh(["note"]); }));
  NET.demo(G3, "Relevo hecho", ensure(() => { cur().relay = "done"; refresh(["note"]); }));
  const G4 = "Chat · composer y bandeja";
  NET.demo(G4, "Error de envío", ensure(() => { cur().sendError = "No se pudo enviar el mensaje."; renderComp(); }));
  NET.demo(G4, "Dictado: abriendo", ensure(() => setDict("opening")));
  NET.demo(G4, "Dictado: descargando motor", ensure(() => setDict("downloading")));
  NET.demo(G4, "Dictado: grabando", ensure(() => setDict("rec")));
  NET.demo(G4, "Dictado: transcribiendo", ensure(() => setDict("trans")));
  NET.demo(G4, "Ship it: lanzar", ensure(() => setShip("prep")));
  NET.demo(G4, "Ship it: no pudo despegar", ensure(() => setShip("prep", true)));
  NET.demo(G4, "Ship it: falta confirmar", ensure(() => setShip("confirm")));
  NET.demo(G4, "Cola con entrega dudosa", ensure(() => { const st = cur(); st.queue.push({ id: mid(), text: "Revisa los warnings de clippy.", doubt: true }); st.paused = true; refresh(["tray"]); }));
  NET.demo(G4, "Terminal abierta", ensure(() => { cur().term.open = true; refresh(["tray"]); }));
  NET.demo(G4, "Daemons en vivo (esta sesión)", ensure(() => { NET.chatData.force = NET.state.session; refresh(["tray", "side"]); }));
  const G5 = "Chat · mensajes";
  NET.demo(G5, "Error en el chat", ensure(() => { cur().msgs.push(E("La herramienta Bash terminó con código 1.")); refresh(["feed"]); }));
  NET.demo(G5, "Pensando en vivo", ensure(() => { const st = cur(); st.busy = true; st.startedAt = Date.now(); st.msgs.push(TH("", true)); NET.sessions.update(NET.state.session, { st: "work", act: "Pensando…" }); refresh(); }));
  NET.demo(G5, "Detalle de herramienta falla", ensure(() => { const st = cur(); const t = T("Read", "src/main.rs", "ok", "0.1 s", { sections: [["Salida", "fn main() {}"]], fail: true }); st.msgs.push(t); st.open.add(t.id); loadDetail(t, st); }));
  NET.demo(G5, "Sesión terminada (Reiniciar)", ensure(() => { const st = cur(); st.busy = false; st.ended = "interrumpida"; refresh(["bar"]); }));
})();
