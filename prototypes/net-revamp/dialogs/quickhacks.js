/* QUICKHACKS (NET): macros (lista, vista previa, confirmación, editor), análisis y generador de prompts.
   Expone NET.macros para la barra de macros del chat. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const D = NET.D;
  const MODE = { composer: ["Al compositor", "Deja el texto en el compositor para que lo revises."], send: ["Enviar", "Envía el mensaje a la sesión al instante."], form: ["Formulario", "Pide datos y envía el mensaje con ellos."], none: ["Solo pasos", "No envía mensaje: solo ejecuta los pasos."] };
  const STEP = { session: "Sesión nueva", slash: "/comando", term: "Comando de terminal" };
  const NAME_RE = /\{([\p{L}_][\p{L}\p{N}_-]*)\}/gu;

  const DEFAULTS = [
    { id: "planificar", name: "Planificar", desc: "Pide un plan antes de tocar código.", mode: "composer", message: "Haz un plan paso a paso para: ", steps: [] },
    { id: "revisar-rama", name: "Revisar la rama", desc: "Revisión de la rama actual contra main.", mode: "send", message: "Revisa los cambios de la rama actual frente a main y lista riesgos, bugs y archivos ajenos.", steps: [] },
    { id: "explicar", name: "Explicar la selección", desc: "Explica un fragmento de código.", mode: "form", message: "Explica este fragmento y señala qué podría fallar:\n{selección}", steps: [] },
    { id: "estado-repo", name: "Estado del repositorio", desc: "Estado y últimos commits en la terminal.", mode: "none", message: "", steps: [{ type: "term", value: "git status -sb" }, { type: "term", value: "git log --oneline -5" }] },
    { id: "compactar", name: "Compactar el contexto", desc: "Resume la conversación para liberar RAM.", mode: "none", message: "", steps: [{ type: "slash", value: "/compact" }] },
    { id: "limpiar-ramas", name: "Limpiar ramas fusionadas", desc: "Borra las ramas locales ya fusionadas en main.", mode: "none", message: "", steps: [{ type: "term", value: "git branch --merged main | grep -v main | xargs git branch -d" }], destructive: true },
  ].map((m) => Object.assign(m, { builtin: true }));

  const clone = (o) => JSON.parse(JSON.stringify(o));
  let store = clone(DEFAULTS);
  const orig = (id) => DEFAULTS.find((m) => m.id === id);
  const changed = (m) => m.builtin && JSON.stringify(strip(m)) !== JSON.stringify(strip(orig(m.id)));
  const strip = (m) => ({ name: m.name, desc: m.desc, mode: m.mode, message: m.message, steps: m.steps });
  const dataOf = (m) => [...new Set([...m.message.matchAll(NAME_RE)].map((x) => x[1]))];
  const destructive = (m) => m.destructive || m.steps.some((s) => s.type === "term" && /\b(rm|branch -d|reset --hard|clean -f|push --force|drop)\b/i.test(s.value));

  NET.macros = {
    list: () => store,
    get: (id) => store.find((m) => m.id === id) || null,
    open: (id, sid) => NET.open("macro-preview", { id, sid }),
  };
  function syncCmds() {
    NET.cmds = NET.cmds.filter((c) => !c.id.startsWith("macro.run."));
    store.forEach((m) => NET.cmd({ id: "macro.run." + m.id, title: "Macro: " + m.name, group: "Macros", run: () => NET.open("macro-preview", { id: m.id, sid: NET.state.session }) }));
  }

  function dlg(title, build) {
    const root = h("div.dlgb", { "data-title": title });
    root.append = (...k) => Element.prototype.append.apply(root, k.filter((x) => x != null));
    const r = (fk) => { clear(root); build(root, r); const e = fk && root.querySelector('[data-f="' + fk + '"]'); if (e) e.focus(); };
    r();
    return root;
  }
  const field = (label, ...k) => h("label.fld", label, ...k);
  const errLine = (t) => h("p.qh-err", { role: "alert" }, t);
  const stepTxt = (s) => (s.type === "session" ? "Sesión nueva" : s.type === "slash" ? "Comando " + s.value : "Terminal: " + s.value);

  /** Ejecuta una macro: pasos y mensaje, todo simulado. */
  function run(m, vals, sid) {
    m.steps.forEach((s) => {
      if (s.type === "session" && NET.sessions) NET.sessions.add({ project: (NET.sessions.current() || {}).project, title: s.value || m.name, agent: "claude", st: "idle" });
      else NET.toast((s.type === "slash" ? "Comando " : "Terminal: ") + s.value, { kind: "info" });
    });
    const text = m.message.replace(NAME_RE, (_, k) => vals[k] || "");
    if (m.mode === "composer") document.dispatchEvent(new CustomEvent("net:composer", { detail: { sid, text } }));
    NET.toast("Macro «" + m.name + "» " + (m.mode === "composer" ? "colocó el texto en el compositor" : m.mode === "none" ? "ejecutó sus pasos" : "envió el mensaje"), { kind: "ok" });
  }

  /* ---------- lista ---------- */
  NET.dialog("macro-list", (props, api) => dlg("Macros", (root) => {
    root.append(h("h2", "Macros"), h("p", "Atajos de prompts y pasos. Elige uno para ver qué hará antes de ejecutarlo."));
    root.append(store.length ? h("ul.qh-list", store.map((m) => h("li", h("button.qh-it", { onclick: () => { api.close(); NET.open("macro-preview", { id: m.id, sid: props.sid }); } },
      h("b", m.name), m.builtin ? null : h("span.chip.cy", "propia"), h("span.chip", MODE[m.mode][0]), destructive(m) ? h("span.chip.warn", "destructiva") : null, h("small", m.desc || "Sin descripción"))))) : h("p.empty", "No hay macros. Crea una en «Gestionar macros…»."));
    root.append(h("div.acts", h("button.btn", { onclick: () => { api.close(); NET.open("macro-editor", {}); } }, "Gestionar macros…"), h("span", { style: "flex:1" }), h("button.btn", { onclick: api.close }, "Cerrar")));
  }));

  /* ---------- vista previa ---------- */
  NET.dialog("macro-preview", (props, api) => dlg("Vista previa de la macro", (root, rr) => {
    const m = NET.macros.get(props.id), st = root.__st || (root.__st = { vals: {} });
    if (!m) { root.append(h("h2", "Macro no encontrada"), h("p", "Puede que se haya eliminado."), h("div.acts", h("button.btn", { onclick: api.close }, "Cerrar"))); return; }
    const names = m.mode === "form" ? dataOf(m) : [], missing = names.filter((n) => !(st.vals[n] || "").trim());
    const noSession = !(props.sid || NET.state.session) && (m.mode !== "none" || m.steps.some((s) => s.type !== "session"));
    const why = noSession ? "No hay una sesión activa donde ejecutarla." : missing.length ? "Falta rellenar: " + missing.join(", ") + "." : null;
    const go = () => {
      if (why) return;
      if (destructive(m)) { NET.open("macro-confirm", { id: m.id, sid: props.sid, vals: st.vals, onok: () => api.close() }); return; }
      api.close(); run(m, st.vals, props.sid || NET.state.session);
    };
    root.append(h("h2", m.name), h("p", m.desc || ""), h("div.qh-kv", h("span.cap", "Modo"), h("span", MODE[m.mode][0] + ": " + MODE[m.mode][1])),
      m.message ? h("div", h("p.cap", "Mensaje"), h("pre.qh-pre", m.message)) : null,
      h("div", h("p.cap", "Pasos · " + m.steps.length), m.steps.length ? h("ol.qh-steps", m.steps.map((s) => h("li", h("span.chip", STEP[s.type]), h("code", s.value || "—")))) : h("p.hint", "Sin pasos: solo el mensaje.")),
      destructive(m) ? h("p.qh-note.warn", { role: "status" }, "Esta macro incluye un paso destructivo: te pediré confirmación.") : null,
      names.length ? h("div.qh-form", names.map((n, i) => field(n + " (obligatorio)", h("textarea.in", { rows: "3", "data-f": i === 0 ? "f0" : null, "aria-required": "true", value: st.vals[n] || "", oninput: (e) => { st.vals[n] = e.target.value; const b = root.querySelector(".go"), w = root.querySelector(".qh-why"); const mm = names.filter((x) => !(st.vals[x] || "").trim()); b.disabled = !!mm.length; w.textContent = mm.length ? "No se puede ejecutar todavía: falta rellenar " + mm.join(", ") + "." : ""; } })))) : null,
      h("p.qh-why", { role: "status" }, why ? "No se puede ejecutar todavía: " + why.charAt(0).toLowerCase() + why.slice(1) : ""),
      h("div.acts", h("button.btn", { onclick: () => { api.close(); NET.open("macro-editor", { id: m.id }); } }, "Editar"), h("span", { style: "flex:1" }), h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.go", { disabled: !!why, onclick: go }, "Ejecutar")));
  }));

  /* ---------- confirmar ---------- */
  NET.dialog("macro-confirm", (props, api) => dlg("Confirmar macro", (root) => {
    const m = NET.macros.get(props.id) || { name: "macro", steps: [], message: "" };
    root.append(h("h2", "Confirmar macro"), h("p", "«" + m.name + "» ejecuta pasos que pueden borrar o cambiar cosas y no se pueden deshacer:"),
      h("ul.qh-risk", m.steps.map((s) => h("li", h("code", stepTxt(s))))),
      h("div.acts", h("button.btn", { "data-f": "c", onclick: api.close }, "Cancelar"), h("button.btn.no", { onclick: () => { api.close(); if (props.onok) props.onok(); run(m, props.vals || {}, props.sid || NET.state.session); } }, "Entiendo, ejecutar")));
    setTimeout(() => { const f = root.querySelector('[data-f="c"]'); f && f.focus(); }, 0);
  }));

  /* ---------- editor ---------- */
  const blank = () => ({ id: "m" + Date.now() % 100000, name: "", desc: "", mode: "composer", message: "", steps: [], builtin: false });
  function validate(m, id) {
    const e = [];
    if (!m.name.trim()) e.push("Ponle un nombre a la macro.");
    else if (store.some((x) => x.id !== id && x.name.trim().toLowerCase() === m.name.trim().toLowerCase())) e.push("Ya existe una macro con ese nombre.");
    if ((m.mode === "composer" || m.mode === "send" || m.mode === "form") && !m.message.trim()) e.push("El modo «" + MODE[m.mode][0] + "» necesita un mensaje.");
    if (m.mode === "none" && !m.steps.length) e.push("El modo «Solo pasos» necesita al menos un paso.");
    if (m.mode === "form" && !dataOf(m).length) e.push("El modo formulario necesita al menos un dato, p. ej. {archivo}.");
    m.steps.forEach((s, i) => { if (s.type !== "session" && !s.value.trim()) e.push("El paso " + (i + 1) + " (" + STEP[s.type] + ") está vacío."); if (s.type === "slash" && s.value.trim() && !s.value.trim().startsWith("/")) e.push("El paso " + (i + 1) + " debe empezar por «/»."); });
    return e;
  }
  NET.dialog("macro-editor", (props, api) => dlg("Gestionar macros", (root, rr) => {
    const st = root.__st || (root.__st = { edit: props.id ? clone(NET.macros.get(props.id) || blank()) : null, isNew: !props.id && props.nuevo, errs: [], del: null });
    if (props.nuevo && !st.edit) { st.edit = blank(); st.isNew = true; }
    if (!st.edit) {
      root.append(h("h2", "Gestionar macros"), h("p", "Edita las macros por defecto o crea las tuyas."),
        h("ul.qh-list", store.map((m) => h("li.qh-row", h("div", h("b", m.name), m.builtin ? h("span.chip", changed(m) ? "editada" : "por defecto") : h("span.chip.cy", "propia"), h("small", m.desc || "Sin descripción")),
          h("span.qh-ra", h("button.btn.mini", { onclick: () => { st.edit = clone(m); st.isNew = false; rr("name"); } }, "Editar"),
            m.builtin && changed(m) ? h("button.btn.mini", { onclick: () => { store[store.indexOf(m)] = clone(orig(m.id)); syncCmds(); NET.toast("«" + m.name + "» restaurada", { kind: "ok" }); rr(); } }, "Restaurar") : null,
            st.del === m.id ? [h("button.btn.mini.no", { onclick: () => { store = store.filter((x) => x.id !== m.id); st.del = null; syncCmds(); rr(); } }, "Sí, eliminar"), h("button.btn.mini", { onclick: () => { st.del = null; rr(); } }, "No")]
              : h("button.btn.mini.no", { "aria-label": "Eliminar " + m.name, onclick: () => { st.del = m.id; rr(); } }, "Eliminar"))))),
        h("div.acts", h("button.btn", { onclick: () => { st.edit = blank(); st.isNew = true; rr("name"); } }, "Nueva macro"), h("span", { style: "flex:1" }), h("button.btn", { onclick: api.close }, "Cerrar")));
      return;
    }
    const m = st.edit;
    const save = () => {
      st.errs = validate(m, m.id);
      if (st.errs.length) { rr(); return; }
      m.name = m.name.trim();
      if (st.isNew) store.push(m); else store[store.findIndex((x) => x.id === m.id)] = m;
      syncCmds(); NET.toast("Macro «" + m.name + "» guardada", { kind: "ok" });
      st.edit = null; rr();
    };
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= m.steps.length) return; [m.steps[i], m.steps[j]] = [m.steps[j], m.steps[i]]; rr(); };
    root.append(h("h2", st.isNew ? "Nueva macro" : "Editar «" + m.name + "»"),
      st.errs.length ? h("ul.qh-errs", { role: "alert" }, st.errs.map((e) => h("li", e))) : null,
      h("div.grid2", field("Nombre", h("input.in", { "data-f": "name", value: m.name, "aria-invalid": st.errs.some((e) => /nombre/.test(e)) ? "true" : null, oninput: (e) => { m.name = e.target.value; } })),
        field("Modo", h("select", { onchange: (e) => { m.mode = e.target.value; rr(); } }, Object.keys(MODE).map((k) => h("option", { value: k, selected: k === m.mode }, MODE[k][0] + " (" + k + ")"))))),
      field("Descripción", h("input.in", { value: m.desc, oninput: (e) => { m.desc = e.target.value; } })),
      h("p.hint", MODE[m.mode][1]),
      m.mode !== "none" ? field("Prompt (usa {nombre} para pedir datos)", h("textarea.in", { rows: "4", value: m.message, oninput: (e) => { m.message = e.target.value; const d = root.querySelector(".qh-data"); if (d) d.textContent = m.mode === "form" ? "Datos: " + (dataOf(m).join(", ") || "ninguno") : ""; } })) : null,
      h("p.hint.qh-data", m.mode === "form" ? "Datos: " + (dataOf(m).join(", ") || "ninguno") : ""),
      h("p.cap", "Pasos · " + m.steps.length),
      h("ol.qh-steps.ed", m.steps.map((s, i) => h("li", h("select", { "aria-label": "Tipo del paso " + (i + 1), onchange: (e) => { s.type = e.target.value; rr(); } }, Object.keys(STEP).map((k) => h("option", { value: k, selected: k === s.type }, STEP[k]))),
        s.type === "session" ? h("input.in", { "aria-label": "Título de la sesión", placeholder: "Título (opcional)", value: s.value, oninput: (e) => { s.value = e.target.value; } }) : h("input.in", { "aria-label": "Valor del paso " + (i + 1), placeholder: s.type === "slash" ? "/compact" : "git status", value: s.value, oninput: (e) => { s.value = e.target.value; } }),
        h("button.btn.mini", { "aria-label": "Subir paso " + (i + 1), disabled: i === 0, onclick: () => move(i, -1) }, "↑"), h("button.btn.mini", { "aria-label": "Bajar paso " + (i + 1), disabled: i === m.steps.length - 1, onclick: () => move(i, 1) }, "↓"),
        h("button.btn.mini.no", { "aria-label": "Quitar paso " + (i + 1), onclick: () => { m.steps.splice(i, 1); rr(); } }, "Quitar")))),
      h("button.btn.mini", { onclick: () => { m.steps.push({ type: "slash", value: "" }); rr(); } }, "+ Añadir paso"),
      h("div.acts", h("button.btn", { onclick: () => { st.edit = null; st.errs = []; rr(); } }, "Volver"), h("button.btn.go", { onclick: save }, "Guardar")));
  }));

  /* ---------- análisis ---------- */
  const FOCUS = [["visual-ux", "Visual / UX"], ["funcional", "Funcional"], ["estructural", "Estructural"], ["rendimiento", "Rendimiento"], ["seguridad-calidad", "Seguridad y calidad"], ["accesibilidad", "Accesibilidad"], ["dx", "DX"], ["datos", "Datos"], ["observabilidad", "Observabilidad"], ["seo-metadata", "SEO y metadatos"]];
  const FRONTS = [["verificacion", "Verificación"], ["codigo-seguridad", "Código y seguridad"], ["produccion", "Producción"], ["ui-funcional", "UI funcional"], ["config-agentes", "Configuración de agentes"], ["agentes-misiones", "Agentes y misiones"]];
  const label = (arr, id) => (arr.find((x) => x[0] === id) || [0, id])[1];
  NET.dialog("analysis", (props, api) => dlg("Buscar mejoras o auditar", (root, rr) => {
    const st = root.__st || (root.__st = { project: props.project || (D.projects[0] || {}).id || "", type: "mejoras", mode: "general", scope: "proyecto", depth: "normal", focus: new Set(["funcional"]), fronts: new Set(["codigo-seguridad"]), goal: "", area: "", err: null });
    const seg = (items, cur, on, lb) => h("div.seg", { role: "radiogroup", "aria-label": lb }, items.map(([v, t]) => h("button", { role: "radio", "aria-checked": String(cur === v), onclick: () => on(v) }, t)));
    const chips = (items, set, lb) => h("div.qh-chips", { role: "group", "aria-label": lb }, items.map(([v, t]) => h("button.qh-chip", { "aria-pressed": String(set.has(v)), onclick: () => { set.has(v) ? set.delete(v) : set.add(v); st.err = null; rr(); } }, t)));
    const audit = st.type === "auditoria", general = st.mode === "general";
    const preview = () => {
      const p = (D.projects.find((x) => x.id === st.project) || { name: st.project }).name;
      const dep = st.depth === "rapida" ? " Hazlo rápido: solo lo evidente." : st.depth === "exhaustivo" ? " Sé exhaustivo: revisa cada archivo relevante." : "";
      if (!audit) return "Busca mejoras en «" + p + "» con enfoque en: " + [...st.focus].map((f) => label(FOCUS, f)).join(", ") + "." + (st.goal ? " Objetivo: " + st.goal + "." : "") + (st.area ? " Alcance: " + st.area + "." : "") + dep;
      return "Audita " + (st.scope === "sistema" ? "el sistema" : "el proyecto «" + p + "»") + " en modo " + st.mode + (general ? " con los frentes: " + [...st.fronts].map((f) => label(FRONTS, f)).join(", ") : "") + "." + (st.goal ? " Objetivo: " + st.goal + "." : "") + (st.area ? " Alcance: " + st.area + "." : "") + dep;
    };
    const launch = () => {
      if (!D.projects.length) { st.err = "Añade un proyecto antes de analizar."; rr(); return; }
      if (!audit && !st.focus.size) { st.err = "Elige al menos un enfoque."; rr(); return; }
      if (audit && general && !st.fronts.size) { st.err = "Elige al menos un frente."; rr(); return; }
      api.close();
      NET.sessions && NET.sessions.add({ project: st.project, agent: "claude", title: (audit ? "Auditoría" : "Mejoras") + ": " + ((D.projects.find((x) => x.id === st.project) || {}).name || st.project), st: "work" });
      NET.toast("Análisis lanzado en una sesión nueva", { kind: "ok" });
    };
    root.append(h("h2", "Buscar mejoras o auditar"), h("p", "Lanza un análisis de solo lectura en una sesión nueva."), st.err ? errLine(st.err) : null,
      h("div.grid2", field("Proyecto", h("select", { onchange: (e) => { st.project = e.target.value; rr(); } }, D.projects.length ? D.projects.map((p) => h("option", { value: p.id, selected: p.id === st.project }, p.name)) : [h("option", { value: "" }, "Sin proyectos")])),
        field("Tipo", seg([["mejoras", "Mejoras"], ["auditoria", "Auditoría"]], st.type, (v) => { st.type = v; st.err = null; rr(); }, "Tipo"))),
      audit ? h("div.grid2", field("Modo", seg([["general", "General"], ["funcional", "Funcional"]], st.mode, (v) => { st.mode = v; rr(); }, "Modo")), field("Qué se audita", seg([["proyecto", "Proyecto"], ["sistema", "Sistema"]], st.scope, (v) => { st.scope = v; rr(); }, "Qué se audita"))) : null,
      field("Profundidad", seg([["rapida", "Rápida"], ["normal", "Normal"], ["exhaustivo", "Exhaustivo"]], st.depth, (v) => { st.depth = v; rr(); }, "Profundidad")),
      !audit ? field("Enfoque", chips(FOCUS, st.focus, "Enfoque")) : general ? field("Frentes", chips(FRONTS, st.fronts, "Frentes")) : h("p.hint", "Modo funcional: recorre los caminos de usuario sin frentes fijos."),
      h("div.grid2", field("Objetivo (opcional)", h("input.in", { value: st.goal, placeholder: "Qué quieres lograr", oninput: (e) => { st.goal = e.target.value; refresh(); } })), field("Alcance (opcional)", h("input.in", { value: st.area, placeholder: "Carpetas o módulos", oninput: (e) => { st.area = e.target.value; refresh(); } }))),
      h("p.cap", "Se enviará"), h("pre.qh-pre.qh-send", preview()),
      h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.go", { onclick: launch }, "Lanzar análisis")));
    function refresh() { const p = root.querySelector(".qh-send"); if (p) p.textContent = preview(); }
  }));

  /* ---------- generador de prompts ---------- */
  const PG = { codigo: "Código", texto: "Texto", imagen: "Imagen", analisis: "Análisis" };
  const TPL = {
    codigo: (i) => "Actúa como ingeniero senior. Tarea: " + i + "\n\nRequisitos:\n- Explica el enfoque en dos líneas antes de escribir código.\n- Cubre casos vacíos e inválidos.\n- Entrega el código con pruebas mínimas.",
    texto: (i) => "Redacta un texto claro y directo sobre: " + i + "\n\nTono cercano, frases cortas, sin relleno. Cierra con una llamada a la acción.",
    imagen: (i) => "Ilustración de " + i + ". Composición centrada, luz suave, paleta limitada, fondo limpio, sin texto incrustado. Formato 16:9.",
    analisis: (i) => "Analiza: " + i + "\n\nEntrega: 1) hallazgos ordenados por impacto, 2) evidencia (archivo:línea), 3) siguiente paso recomendado.",
  };
  NET.dialog("promptgen", (props, api) => dlg("Generador de prompts", (root, rr) => {
    const st = root.__st || (root.__st = { idea: props.idea || "", type: "codigo", out: props.out || "", busy: false, n: 0, err: props.error || null });
    const gen = () => {
      if (!st.idea.trim()) { st.err = "Cuéntame la idea primero."; rr("idea"); return; }
      st.busy = true; st.err = null; rr();
      setTimeout(() => { if (!root.isConnected) return; st.busy = false; st.n++; st.out = TPL[st.type](st.idea.trim()); rr("out"); }, 600);
    };
    root.append(h("h2", "Generador de prompts"), h("p", "Convierte una idea en un prompt listo para usar. No guarda nada."),
      field("Idea ", h("textarea.in", { "data-f": "idea", rows: "3", placeholder: "Qué quieres pedir…", value: st.idea, oninput: (e) => { st.idea = e.target.value; }, onkeydown: (e) => { if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); gen(); } } })),
      h("div.seg", { role: "radiogroup", "aria-label": "Tipo de prompt" }, Object.keys(PG).map((k) => h("button", { role: "radio", "aria-checked": String(st.type === k), onclick: () => { st.type = k; rr(); } }, PG[k]))),
      st.err ? errLine(st.err) : null,
      h("div.acts", h("button.btn", { onclick: api.close }, "Cerrar"), h("span", { style: "flex:1" }), h("button.btn.go", { disabled: st.busy, onclick: gen }, st.busy ? "Generando…" : st.out ? "Generar de nuevo" : "Generar", " ", h("kbd", "Ctrl+Enter"))),
      st.busy ? h("div", { "aria-label": "Generando", role: "status" }, h("div.skel"), h("div.skel")) : null,
      st.out && !st.busy ? h("div", field("Resultado", h("textarea.in", { "data-f": "out", rows: "8", readonly: true, value: st.out })),
        h("div.acts", h("button.btn", { onclick: () => { (navigator.clipboard ? navigator.clipboard.writeText(st.out) : Promise.reject()).then(() => NET.toast("Prompt copiado", { kind: "ok" }), () => NET.toast("No se pudo copiar; selecciona el texto", { kind: "warn" })); } }, "Copiar"))) : null);
  }));

  /* ---------- comandos y estados ---------- */
  syncCmds();
  NET.cmd({ id: "macro.list", title: "Macros", group: "Macros", run: () => NET.open("macro-list", { sid: NET.state.session }) });
  NET.cmd({ id: "macro.manage", title: "Gestionar macros…", group: "Macros", run: () => NET.open("macro-editor", {}) });
  NET.cmd({ id: "macro.new", title: "Nueva macro", group: "Macros", run: () => NET.open("macro-editor", { nuevo: true }) });
  NET.cmd({ id: "analysis.open", title: "Buscar mejoras o auditar", group: "Análisis", run: () => NET.open("analysis", {}) });
  NET.cmd({ id: "promptgen.open", title: "Generador de prompts", group: "Análisis", run: () => NET.open("promptgen", {}) });
  const G = "Quickhacks";
  NET.demo(G, "Macros: lista", () => NET.open("macro-list", { sid: NET.state.session }));
  NET.demo(G, "Macro con formulario (obligatorio)", () => NET.open("macro-preview", { id: "explicar", sid: NET.state.session }));
  NET.demo(G, "Macro destructiva (confirmar)", () => NET.open("macro-preview", { id: "limpiar-ramas", sid: NET.state.session }));
  NET.demo(G, "Macro sin sesión activa", () => NET.open("macro-preview", { id: "revisar-rama", sid: null, noSession: true }));
  NET.demo(G, "Editor: nueva macro", () => NET.open("macro-editor", { nuevo: true }));
  NET.demo(G, "Editor: validación", () => { NET.open("macro-editor", { nuevo: true }); const b = document.querySelector('[data-d="macro-editor"] .go'); if (b) b.click(); });
  NET.demo(G, "Restaurar macros por defecto", () => { store = clone(DEFAULTS); syncCmds(); NET.toast("Macros por defecto restauradas", { kind: "ok" }); });
  NET.demo(G, "Análisis: auditoría", () => { NET.open("analysis", {}); const b = [...document.querySelectorAll('[data-d="analysis"] .seg button')].find((x) => x.textContent === "Auditoría"); if (b) b.click(); });
  NET.demo(G, "PromptGen: con resultado", () => NET.open("promptgen", { idea: "un login con refresh de token", out: TPL.codigo("un login con refresh de token") }));
})();
