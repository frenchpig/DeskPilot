/* Vista Biblioteca (NET): Documentación (F1) y Planes (F8) con visor Markdown simulado y grafo graphify. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const D = NET.D;

  /* ---------- contenido simulado ---------- */
  const DOCS = {
    "api-core": [
      ["README.md", "Visión general", "# api-core\n\nServicio HTTP que expone **pagos**, **auth** y auditoría.\n\n## Puesta en marcha\n\n```\ncargo run -p api-core\n```\n\n## Estructura\n\n- `src/auth`: tokens y sesiones\n- `src/payments`: cliente de pagos\n- `docs/`: arquitectura y despliegue\n\n> Los datos de este documento son una simulación de la maqueta."],
      ["docs/arquitectura.md", "Arquitectura", "# Arquitectura\n\nCapas: transporte, dominio y almacenamiento.\n\n## Flujo de una petición\n\n1. El router valida el token.\n2. El dominio aplica las reglas.\n3. El repositorio persiste el resultado.\n\n## Decisiones\n\n- Errores tipados con `thiserror`.\n- Sin estado compartido entre peticiones."],
      ["docs/auth.md", "Autenticación", "# Autenticación\n\nLos tokens rotan cada **15 minutos**.\n\n## Renovación\n\n```\nPOST /auth/refresh\n{ \"refresh\": \"<token>\" }\n```\n\n- Un token usado dos veces invalida la familia completa.\n- Las cookies de sesión llevan `HttpOnly` y `Secure`."],
      ["docs/despliegue.md", "Despliegue", "# Despliegue\n\n## Pasos\n\n1. Ejecutar `cargo test`.\n2. Construir el binario de release.\n3. Publicar en el entorno de staging.\n\n## Rollback\n\nVolver a la etiqueta anterior y reiniciar el servicio."],
    ],
    "web-ui": [
      ["README.md", "Visión general", "# web-ui\n\nInterfaz web de pedidos.\n\n## Scripts\n\n- `pnpm dev`: servidor local\n- `pnpm build`: paquete de producción"],
      ["docs/componentes.md", "Componentes", "# Componentes\n\n## Tabla de pedidos\n\nPagina de **50 en 50** y recuerda el orden elegido.\n\n- Columnas ordenables\n- Filtros combinables"],
    ],
    "docs-site": [["README.md", "Visión general", "# docs-site\n\nSitio estático de documentación pública.\n\n## Compilar\n\n```\npnpm build\n```"]],
    infra: [],
  };
  const REPORT = "# GRAPH_REPORT\n\n## Resumen\n\n- 1.284 nodos, 3.902 aristas, 17 comunidades\n- Nodos centrales: `AuthService`, `PaymentsClient`, `Router`\n\n## Comunidades principales\n\n1. Autenticación y sesiones\n2. Pagos y facturación\n3. Auditoría y registros\n\n## Hallazgos\n\n- `Router` conecta las tres comunidades: cualquier cambio ahí tiene alcance amplio.\n- Dos módulos sin referencias entrantes: candidatos a limpieza.";
  const PLANS = [
    ["pl1", "Quitar ./dist del flujo de build", "s1", "hoy 10:12", "# Quitar ./dist del flujo de build\n\n## Objetivo\n\nEvitar que el build borre `./dist` con un comando destructivo.\n\n## Pasos\n\n1. Mover la salida a `target/dist`.\n2. Actualizar el script de empaquetado.\n3. Añadir una prueba que verifique la ruta.\n\n## Riesgos\n\n- Los pipelines antiguos aún leen `./dist`."],
    ["pl2", "Refactor de autenticación", "s2", "hoy 09:40", "# Refactor de autenticación\n\n## Pasos\n\n1. Extraer la validación a `token.rs`.\n2. Introducir rotación de tokens de refresco.\n3. Cubrir con pruebas de contrato.\n\n> Pendiente de aprobación en la sesión «refactor auth»."],
    ["pl3", "Migrar la tabla de pedidos a Svelte 5", "s4", "ayer", "# Migrar la tabla de pedidos\n\n## Pasos\n\n- Convertir stores a runas `$state`.\n- Reescribir la paginación.\n- Verificar accesibilidad de teclado."],
    ["pl4", "Pipeline de CI en dos etapas", "s5", "hace 3 días", "# Pipeline de CI en dos etapas\n\n## Etapas\n\n1. Verificación rápida: formato y lint.\n2. Pruebas completas con caché.\n\n## Criterio de éxito\n\nTiempo total menor a 8 minutos."],
  ].map(([id, title, sid, when, md]) => ({ id, title, sid, when, md, status: "Pendiente" }));
  const NEWPLAN = { id: "pl5", title: "Caché de consultas de pedidos", sid: "s3", when: "hace 1 min", status: "Pendiente", md: "# Caché de consultas\n\n## Pasos\n\n1. Medir las consultas más lentas.\n2. Añadir caché con expiración de 60 s.\n3. Invalidar al crear un pedido." };

  const S = { pane: "docs", project: null, dq: "", pq: "", doc: null, plan: null, mode: "ok", notice: false, plansEmpty: false, report: false };
  let root = null;

  const sessionProject = () => (D.sessions.find((s) => s.id === NET.state.session) || D.sessions[0]).project;
  const dialogOpen = () => !!document.querySelector("#dlg-host .dlg-wrap");

  /* ---------- Markdown simulado a nodos ---------- */
  function inline(text) {
    return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map((p) =>
      p.startsWith("`") ? h("code", p.slice(1, -1)) : p.startsWith("**") ? h("strong", p.slice(2, -2)) : p);
  }
  function md(src) {
    const L = src.split("\n"), out = [];
    for (let i = 0; i < L.length;) {
      const l = L[i];
      if (l.startsWith("```")) { const c = []; i++; while (i < L.length && !L[i].startsWith("```")) c.push(L[i++]); i++; out.push(h("pre", h("code", c.join("\n")))); continue; }
      const hm = l.match(/^(#{1,3})\s+(.*)/);
      if (hm) { out.push(h("h" + (hm[1].length + 1), inline(hm[2]))); i++; continue; }
      if (/^[-*]\s/.test(l) || /^\d+\.\s/.test(l)) {
        const ord = /^\d+\./.test(l), items = [];
        while (i < L.length && (ord ? /^\d+\.\s/ : /^[-*]\s/).test(L[i])) items.push(h("li", inline(L[i++].replace(/^([-*]|\d+\.)\s/, ""))));
        out.push(h(ord ? "ol" : "ul", items)); continue;
      }
      if (l.startsWith("> ")) { out.push(h("blockquote", inline(l.slice(2)))); i++; continue; }
      if (!l.trim()) { i++; continue; }
      const p = []; while (i < L.length && L[i].trim() && !/^(#|```|[-*]\s|\d+\.\s|> )/.test(L[i])) p.push(L[i++]);
      out.push(h("p", inline(p.join(" "))));
    }
    return h("article.lb-md", out);
  }

  /* ---------- diálogos propios ---------- */
  NET.dialog("lb-text", (p, api) => {
    const ta = h("textarea", { rows: 5, placeholder: p.placeholder || "", "aria-label": p.label, autofocus: true });
    const err = h("small.lb-e", { role: "alert" });
    return h("div.dlgb", { "data-title": p.title }, h("h2", p.title),
      h("label.fld", p.label, ta), err,
      h("div.acts", h("button", { onclick: api.close }, "Cancelar"),
        h("button.go", { onclick: () => { if (!ta.value.trim()) { err.textContent = "Escribe qué quieres cambiar."; ta.focus(); return; } api.close(); p.onok(ta.value.trim()); } }, p.ok)));
  });
  NET.dialog("lb-graph", (p, api) => {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 560 300"); svg.setAttribute("class", "lb-gsvg"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Vista previa del grafo: 17 comunidades enlazadas");
    const cls = ["c0", "c1", "c2", "c3"], pts = [];
    for (let i = 0; i < 40; i++) { const c = i % 4, a = i * 2.4; pts.push([280 + Math.cos(a) * (40 + (i * 5) % 200) * 1.25, 150 + Math.sin(a) * (30 + (i * 7) % 110), c]); }
    const mk = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); };
    pts.forEach((a, i) => { const b = pts[(i * 7 + 3) % pts.length]; mk("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "lb-ed" }); });
    pts.forEach((a, i) => mk("circle", { cx: a[0], cy: a[1], r: i % 9 === 0 ? 7 : 4, class: "lb-nd " + cls[a[2]] }));
    return h("div.dlgb.lb-gd", { "data-title": "Grafo de código" }, h("h2", "Grafo de código interactivo"),
      h("p", "Vista previa simulada de graph.html. En la app real se abre en el navegador."), svg,
      h("div.lb-leg", ["Autenticación", "Pagos", "Auditoría", "Utilidades"].map((t, i) => h("span", h("i", { class: "lb-nd " + cls[i] }), t))),
      h("div.acts", h("button.go", { onclick: api.close }, "Cerrar")));
  });

  /* ---------- piezas ---------- */
  const Switch = () => h("div.tabs.lb-sw", { role: "tablist", "aria-label": "Biblioteca" },
    [["docs", "Documentación", "F1"], ["plans", "Planes", "F8"]].map(([k, l, f]) =>
      h("button", { role: "tab", "aria-selected": String(S.pane === k), onclick: () => { S.pane = k; render(); } }, l, h("kbd", f))));

  const Search = (label, val, set) => h("input.in.lb-q", { type: "search", placeholder: label, "aria-label": label, value: val, autocomplete: "off",
    oninput: (e) => { set(e.target.value); renderList(); } });

  let listHost = null, viewHost = null;
  const renderList = () => { if (listHost) { clear(listHost); listHost.append(...(S.pane === "docs" ? docList() : planList())); } };

  function docList() {
    const q = S.dq.trim().toLowerCase(), all = DOCS[S.project] || [];
    const items = all.filter(([p, t, m]) => !q || (p + t + m).toLowerCase().includes(q));
    if (!items.length) return [h("div.empty", "Sin coincidencias.")];
    return items.map(([path, title]) => h("button.lb-it", { "aria-current": String(S.doc === path), onclick: () => { S.doc = path; S.report = false; renderList(); renderViewer(); } },
      h("strong", title), h("small", path)));
  }
  function planList() {
    const q = S.pq.trim().toLowerCase();
    const items = PLANS.filter((p) => !q || (p.title + p.md).toLowerCase().includes(q));
    if (!items.length) return [h("div.empty", "Sin coincidencias.")];
    return items.map((p) => h("button.lb-it", { "aria-current": String(S.plan === p.id), onclick: () => { S.plan = p.id; renderList(); renderViewer(); } },
      h("strong", p.title),
      h("small", p.when + " · " + (D.sessions.find((s) => s.id === p.sid) || {}).title),
      h("span.lb-tags", p.sid === NET.state.session ? h("span.chip.cy", "De esta sesión") : null, p.status !== "Pendiente" ? h("span.chip.ok", p.status) : null)));
  }

  function GraphCard() {
    const has = S.project !== "infra";
    return h("section.pane.lb-graph", { "aria-label": "Grafo de código" },
      h("h3", "Grafo de código // graphify"),
      has ? h("p", "1.284 nodos · 3.902 aristas · 17 comunidades. Actualizado hace 3 h.") : h("p", "Este proyecto todavía no tiene grafo."),
      h("div.lb-row", h("button.btn", { disabled: !has, onclick: () => { S.report = !S.report; renderViewer(); } }, S.report ? "Ocultar reporte" : "Ver reporte"),
        h("button.btn.go", { disabled: !has, onclick: () => NET.open("lb-graph") }, "Abrir grafo interactivo")));
  }

  function renderViewer() {
    if (!viewHost) return;
    clear(viewHost);
    if (S.pane === "docs") {
      if (S.report) { viewHost.append(h("div.lb-vh", h("span.cap", "graphify-out/GRAPH_REPORT.md")), md(REPORT)); return; }
      const d = (DOCS[S.project] || []).find((x) => x[0] === S.doc);
      if (!d) { viewHost.append(h("div.empty", "Elige un documento de la lista.")); return; }
      viewHost.append(h("div.lb-vh", h("span.cap", S.project + "/" + d[0])), md(d[2]));
      return;
    }
    const p = PLANS.find((x) => x.id === S.plan);
    if (!p) { viewHost.append(h("div.empty", "Elige un plan de la lista.")); return; }
    const mine = p.sid === NET.state.session;
    viewHost.append(
      h("div.lb-vh", h("span.cap", "plan · " + p.when), h("span.lb-sp"),
        h("button.btn", { onclick: askChanges }, "Pedir cambios", h("kbd", "d")),
        h("button.btn.go", { disabled: !mine, title: mine ? "Implementar este plan en la sesión activa" : "Solo se implementa el plan de la sesión activa", onclick: implement }, "Implementar", h("kbd", "y"))));
    if (!mine) viewHost.append(h("p.lb-note", "Este plan pertenece a otra sesión: solo puedes pedir cambios."));
    viewHost.append(md(p.md));
  }
  function askChanges() {
    const p = PLANS.find((x) => x.id === S.plan); if (!p) return;
    NET.open("lb-text", { title: "Pedir cambios al plan", label: "Qué debe cambiar", placeholder: "Por ejemplo: añade un paso de verificación", ok: "Enviar",
      onok: () => NET.toast("Cambios enviados para «" + p.title + "»", { kind: "ok" }) });
  }
  function implement() {
    const p = PLANS.find((x) => x.id === S.plan);
    if (!p || p.sid !== NET.state.session) return;
    p.status = "Implementando";
    NET.toast("Plan enviado a la sesión para implementarlo", { kind: "ok", action: { label: "Ir al chat", run: () => NET.go("chat") } });
    renderList(); renderViewer();
  }

  function content() {
    if (S.mode === "loading") return h("div", { "aria-busy": "true" }, [1, 2, 3, 4, 5, 6].map(() => h("div.skel", { style: "height:32px" })));
    if (S.mode === "error") return h("div.lb-err", { role: "alert" }, h("b", S.pane === "docs" ? "No se pudo leer la documentación de «" + S.project + "»." : "No se pudieron leer los planes."),
      h("span", "El servicio no respondió a tiempo."), h("button.btn", { onclick: () => { S.mode = "ok"; render(); } }, "Reintentar"));
    if (S.pane === "docs" && !(DOCS[S.project] || []).length) return h("div.empty", "Este proyecto no tiene README ni carpeta docs.");
    if (S.pane === "plans" && S.plansEmpty) return h("div.empty", "Todavía no hay planes. Pídele a una sesión que planifique antes de actuar y aparecerán aquí.");
    listHost = h("div.lb-list");
    viewHost = h("div.lb-view", { tabindex: "0", "aria-label": "Visor", onkeydown: (e) => { if (e.key === "Enter" && S.pane === "plans" && e.target === viewHost) { e.preventDefault(); implement(); } } });
    const side = h("div.lb-side",
      S.pane === "docs" ? Search("Buscar en la documentación", S.dq, (v) => (S.dq = v)) : Search("Buscar planes", S.pq, (v) => (S.pq = v)),
      listHost, S.pane === "docs" ? GraphCard() : null);
    renderList(); renderViewer();
    return h("div.lb-split", side, viewHost);
  }

  function render() {
    if (!root || !root.isConnected) return;
    clear(root);
    const proj = h("label.fld.lb-proj", "Proyecto",
      h("select", { onchange: (e) => { S.project = e.target.value; S.doc = null; S.report = false; render(); } },
        D.projects.map((p) => h("option", { value: p.id, selected: p.id === S.project }, p.name))));
    root.append(h("div.lb",
      h("div.pg-h", h("h2", "Biblioteca"), h("small", "NET // documentación y planes")),
      h("div.lb-bar", Switch(), S.pane === "docs" ? proj : null),
      S.pane === "plans" && S.notice ? h("div.lb-notice", { role: "status" }, h("span", "Hay planes nuevos o modificados en disco."),
        h("button.btn.go", { onclick: () => { S.notice = false; if (!PLANS.includes(NEWPLAN)) PLANS.unshift(NEWPLAN); NET.toast("Planes recargados", { kind: "ok" }); render(); } }, "Recargar")) : null,
      content()));
  }

  NET.view("docs", {
    title: "Biblioteca",
    mount(el, ctx) {
      root = el;
      if (ctx.arg === "plans" || ctx.arg === "docs") S.pane = ctx.arg;
      if (!S.project) S.project = sessionProject();
      S.mode = "ok"; render();
    },
  });

  /* teclas: F8 abre Planes; d / y / i actúan sobre el plan abierto */
  document.addEventListener("keydown", (e) => {
    if (e.key === "F8") { e.preventDefault(); NET.go("docs", "plans"); return; }
    if (NET.state.view !== "docs" || S.pane !== "plans" || S.mode !== "ok" || dialogOpen()) return;
    if (e.ctrlKey || e.altKey || e.metaKey || /^(input|textarea|select)$/i.test(e.target.tagName)) return;
    if (e.key === "d") { e.preventDefault(); askChanges(); } else if (e.key === "y" || e.key === "i") { e.preventDefault(); implement(); }
  }, true);

  const goto = (pane, fn) => () => { NET.go("docs", pane); S.pane = pane; fn(); render(); };
  NET.cmd({ id: "library.docs", title: "Abrir Documentación", group: "Biblioteca", keys: "F1", run: () => NET.go("docs", "docs") });
  NET.cmd({ id: "library.plans", title: "Abrir Planes", group: "Biblioteca", keys: "F8", run: () => NET.go("docs", "plans") });
  NET.cmd({ id: "library.graph", title: "Abrir grafo de código", group: "Biblioteca", run: () => NET.open("lb-graph") });
  NET.demo("Biblioteca", "Documentación: cargando", goto("docs", () => { S.mode = "loading"; }));
  NET.demo("Biblioteca", "Documentación: error", goto("docs", () => { S.mode = "error"; }));
  NET.demo("Biblioteca", "Documentación: proyecto sin docs", goto("docs", () => { S.project = "infra"; S.doc = null; }));
  NET.demo("Biblioteca", "Documentación: ver reporte del grafo", goto("docs", () => { S.project = "api-core"; S.report = true; }));
  NET.demo("Biblioteca", "Planes: cargando", goto("plans", () => { S.mode = "loading"; }));
  NET.demo("Biblioteca", "Planes: error", goto("plans", () => { S.mode = "error"; }));
  NET.demo("Biblioteca", "Planes: vacío", goto("plans", () => { S.plansEmpty = true; }));
  NET.demo("Biblioteca", "Planes: aviso de cambios en disco", goto("plans", () => { S.plansEmpty = false; S.notice = true; }));
  NET.demo("Biblioteca", "Planes: restablecer", goto("plans", () => { S.plansEmpty = false; S.notice = false; S.mode = "ok"; }));
})();
