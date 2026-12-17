/* Vista Conversaciones (NET): historial de sesiones de Claude/Codex/Cursor con búsqueda, filtro y acciones. */
(function () {
  "use strict";
  const { h, clear } = NET;
  /* sid enlaza con una sesión del árbol; msg = fragmento de mensaje para «Buscar también en mensajes» */
  const C = [
    ["c1", "claude", "sesión 1", "api-core", "open", "hace 2 min", "s1", "¿Puedes borrar ./dist antes de reconstruir el paquete?"],
    ["c2", "codex", "refactor auth", "api-core", "open", "hace 6 min", "s2", "Extrae la validación del token a un módulo propio."],
    ["c3", "cursor", "tabla de pedidos", "web-ui", "open", "hace 34 min", "s3", "La tabla debe paginar de 50 en 50 y recordar el orden."],
    ["c4", "claude", "migrar a Svelte 5", "web-ui", "open", "hace 1 h", "s4", "Convierte los stores antiguos a runas $state."],
    ["c5", "claude", "pipeline CI", "infra", "open", "hace 2 h", "s5", "El job de cargo test falla por un timeout en la caché."],
    ["c6", "codex", "índices de auditoría", "api-core", "closed", "ayer", "", "Crea un índice parcial sobre audit_log(created_at)."],
    ["c7", "claude", "guía de despliegue", "docs-site", "closed", "ayer", "", "Reescribe la guía con los pasos de rollback."],
    ["c8", "cursor", "botón de exportar", "web-ui", "closed", "ayer", "", "El botón Exportar CSV debe respetar los filtros activos."],
    ["c9", "claude", "revisión de seguridad", "api-core", "closed", "hace 2 días", "", "Revisa el manejo de cookies de sesión y su caducidad."],
    ["c10", "codex", "script de backups", "infra", "closed", "hace 2 días", "", "El script de backups no rota los archivos de más de 30 días."],
    ["c11", "claude", "tipos del cliente", "web-ui", "closed", "hace 3 días", "", "Genera los tipos del cliente desde el esquema OpenAPI."],
    ["c12", "cursor", "estilos del encabezado", "docs-site", "closed", "hace 4 días", "", "El encabezado se corta en pantallas de 390 px."],
    ["c13", "codex", "limpieza de logs", "api-core", "closed", "la semana pasada", "", "Quita los logs de depuración que quedaron en payments."],
    ["c14", "claude", "plan de migración de base", "infra", "closed", "la semana pasada", "", "Propón un plan por fases para migrar a Postgres 17."],
  ].map(([id, agent, title, project, state, when, sid, msg]) => ({ id, agent, title, project, state, when, sid, msg }));
  const AG = NET.D.agents;
  const S = { q: "", filter: "all", inMsgs: false, mode: "ok" };
  const FILTERS = [["all", "Todas"], ["open", "Abiertas"], ["closed", "Cerradas"]];
  let root = null;

  /** Resalta la coincidencia en un texto usando nodos (sin innerHTML). */
  function mark(text, q) {
    const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return text;
    return [text.slice(0, i), h("mark", text.slice(i, i + q.length)), text.slice(i + q.length)];
  }

  function visible() {
    const q = S.q.trim().toLowerCase();
    return C.filter((c) => (S.filter === "all" || c.state === S.filter) &&
      (!q || (c.title + " " + c.project + " " + AG[c.agent]).toLowerCase().includes(q) || (S.inMsgs && c.msg.toLowerCase().includes(q))));
  }

  function open(c) {
    if (c.state === "closed") { c.state = "open"; c.when = "ahora"; NET.toast("Sesión «" + c.title + "» reabierta", { kind: "ok" }); }
    if (c.sid) NET.state.session = c.sid;
    NET.go("chat");
  }
  const props = (c, extra) => Object.assign({ id: c.sid || c.id, session: c.sid || c.id, name: c.title, title: c.title, value: c.title, agent: c.agent,
    onok: (v) => update(c, v), onsave: (v) => update(c, v) }, extra);
  function update(c, v) { if (typeof v === "string" && v.trim()) { c.title = v.trim().slice(0, 120); render(); } }

  function Row(c) {
    const q = S.q.trim();
    return h("li.cv-row", { "data-state": c.state },
      h("span.cv-ag." + c.agent, { title: AG[c.agent] }, AG[c.agent][0]),
      h("button.cv-main", { onclick: () => open(c), "aria-label": "Abrir «" + c.title + "»" },
        h("strong", mark(c.title, q)),
        h("small", AG[c.agent] + " · " + c.project + " · " + c.when),
        S.inMsgs && q && c.msg.toLowerCase().includes(q.toLowerCase()) ? h("em.cv-msg", { "aria-label": "Coincidencia en mensajes" }, "“", mark(c.msg, q), "”") : null),
      h("span.chip" + (c.state === "open" ? ".ok" : ""), c.state === "open" ? "Abierta" : "Cerrada"),
      h("div.cv-act",
        h("button.btn", { onclick: () => open(c) }, "Abrir"),
        h("button.btn", { onclick: () => NET.open("rename", props(c)) }, "Renombrar"),
        c.state === "open"
          ? h("button.btn", { onclick: () => NET.open("close", props(c)) }, "Cerrar…")
          : h("button.btn.no", { onclick: () => NET.open("close", props(c, { mode: "delete", delete: true })) }, "Eliminar…")));
  }

  function body() {
    if (S.mode === "loading") return h("div", { "aria-busy": "true" }, [1, 2, 3, 4, 5].map(() => h("div.skel", { style: "height:46px" })));
    if (S.mode === "error") return h("div.cv-err", { role: "alert" }, h("b", "No se pudo cargar el historial."), h("span", "El servicio no respondió a tiempo."),
      h("button.btn", { onclick: () => { S.mode = "ok"; render(); } }, "Reintentar"));
    const list = S.mode === "empty" ? [] : visible();
    if (!list.length) return h("div.empty", S.mode === "empty" ? "Todavía no hay conversaciones. Abre una sesión con F2." : "Ninguna conversación coincide con la búsqueda.");
    return h("ul.cv-list", list.map(Row));
  }

  function render() {
    if (!root || !root.isConnected) return;
    const focus = document.activeElement && document.activeElement.id;
    clear(root);
    const n = visible().length;
    const search = h("input#cv-q.in", { type: "search", placeholder: "Buscar conversaciones", "aria-label": "Buscar conversaciones", value: S.q, autocomplete: "off",
      oninput: (e) => { S.q = e.target.value; update2(); } });
    const list = h("div.cv-body", { id: "cv-body" }, body());
    function update2() { clear(list); list.append(body()); count.textContent = visible().length + " de " + C.length; }
    const count = h("span.cv-count", { "aria-live": "polite" }, n + " de " + C.length);
    root.append(h("div.cv",
      h("div.pg-h", h("h2", "Conversaciones"), h("small", "NET // historial de sesiones"), count),
      h("div.cv-tools", search,
        h("div.tabs.cv-f", { role: "tablist", "aria-label": "Filtro" }, FILTERS.map(([k, l]) =>
          h("button", { role: "tab", "aria-selected": String(S.filter === k), onclick: () => { S.filter = k; render(); } }, l))),
        h("label.cv-chk", h("input", { type: "checkbox", checked: S.inMsgs, onchange: (e) => { S.inMsgs = e.target.checked; render(); } }), "Buscar también en mensajes")),
      list));
    if (focus === "cv-q") { const i = root.querySelector("#cv-q"); i.focus(); i.setSelectionRange(S.q.length, S.q.length); }
  }

  NET.view("conversations", { title: "Conversaciones", mount(el) { root = el; S.mode = "ok"; render(); } });

  const show = (m) => () => { NET.go("conversations"); S.mode = m; S.q = ""; S.filter = "all"; render(); };
  NET.demo("Conversaciones", "Cargando", show("loading"));
  NET.demo("Conversaciones", "Vacío (sin historial)", show("empty"));
  NET.demo("Conversaciones", "Error al cargar", show("error"));
  NET.demo("Conversaciones", "Sin coincidencias", () => { NET.go("conversations"); S.mode = "ok"; S.q = "zzzz"; render(); });
  NET.demo("Conversaciones", "Búsqueda en mensajes: «token»", () => { NET.go("conversations"); S.mode = "ok"; S.q = "token"; S.inMsgs = true; S.filter = "all"; render(); });
  NET.cmd({ id: "conversations.search", title: "Buscar conversaciones", group: "Vistas", run: () => { NET.go("conversations"); const i = document.querySelector("#cv-q"); if (i) i.focus(); } });
})();
