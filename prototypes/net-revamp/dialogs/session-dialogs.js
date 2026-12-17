/* Diálogos de sesión (NET): projects, path, github, launcher, rename, close, quit.
   Props de rename/close: {id, session, name, title, value, agent, onok, onsave, mode:"delete"}. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const D = NET.D;
  const NAME_MAX = 120;
  const AGENTS = [["claude", "Claude"], ["codex", "Codex"], ["cursor", "Cursor"]];
  const MODELS = { claude: D.models, codex: ["gpt-5", "gpt-5-codex", "o4-mini"], cursor: ["auto", "sonnet-5.5", "gpt-5"] };
  const MODES = { claude: [["Preguntar", ""], ["Plan", ""], ["Aceptar ediciones", ""], ["Automático", "warn"]], codex: [["A petición", ""], ["Solo de confianza", ""], ["Si falla", ""], ["Nunca", "warn"]], cursor: [["Preguntar", ""], ["Plan", ""], ["Auto", "warn"]] };
  const SANDBOX = [["read-only", "Solo lectura"], ["workspace-write", "Escribir en el proyecto"], ["danger-full-access", "Acceso total"]];
  const COLLAB = [["default", "Normal"], ["plan", "Plan"]], REASON = [["minimal", "Mínimo"], ["low", "Bajo"], ["medium", "Medio"], ["high", "Alto"]];
  const PAST = [["Migración de pagos", "claude", "api-core", "hace 2 días"], ["Revisar CI", "codex", "infra", "hace 4 días"], ["Tabla de pedidos v1", "cursor", "web-ui", "hace 1 semana"], ["Auditoría de dependencias", "claude", "api-core", "hace 2 semanas"]];
  /* sistema de archivos simulado para PathPicker */
  const FS = { "~": ["work", "docs", "Descargas", "proyectos"], "~/work": ["api-core", "web-ui", "infra", "docs-site", "lab"], "~/work/lab": ["demo-1", "scratch"], "~/proyectos": ["blog", "tienda"], "~/docs": [], "~/Descargas": [] };
  const GH_RE = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;
  const slug = (n) => n.toLowerCase().replace(/[^\w.-]+/g, "-");

  /** Diálogo re-renderizable: build(root, rerender); rerender(foco) devuelve el foco a [data-f]. */
  function dlg(title, build) {
    const root = h("div.dlgb", { "data-title": title });
    root.append = (...k) => Element.prototype.append.apply(root, k.filter((x) => x != null));
    const r = (fk) => {
      clear(root); build(root, r);
      const e = fk && root.querySelector('[data-f="' + fk + '"]');
      if (e) { e.focus(); if (e.setSelectionRange && e.value != null) e.setSelectionRange(e.value.length, e.value.length); }
    };
    r();
    return root;
  }
  function refreshCatalog() {
    document.dispatchEvent(new CustomEvent("net:projects"));
    if (NET.sessions && D.sessions[0]) NET.sessions.update(D.sessions[0].id, {});
  }
  function addProject(path) {
    const name = path.split("/").pop();
    if (D.projects.some((p) => p.path === path)) return null;
    const p = { id: slug(name), name, path, branch: "main" };
    D.projects.push(p); refreshCatalog();
    return p;
  }
  const projName = (id) => (D.projects.find((p) => p.id === id) || { name: id }).name;
  const field = (label, ...kids) => h("label.fld", label, ...kids);
  const errLine = (t) => h("p.sd-err", { role: "alert" }, t);

  /* ---------- ProjectPicker ---------- */
  NET.dialog("projects", (props, api) => dlg("Proyectos", (root, rr) => {
    const st = root.__st || (root.__st = { q: "", i: 0, ren: null, del: null, phase: props.state || "ok", msg: null });
    const all = D.projects, q = st.q.trim().toLowerCase();
    const list = all.filter((p) => !q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q));
    st.i = Math.min(st.i, Math.max(list.length - 1, 0));
    const pick = (p) => {
      if (props.mode === "manage") { st.msg = ["info", "«" + p.name + "» elegido. Usa Renombrar o Quitar para gestionarlo."]; rr(); return; }
      api.close();
      if (props.onpick) props.onpick(p); else NET.open("launcher", { project: p.id });
    };
    const input = h("input.in", { "data-f": "q", role: "combobox", "aria-expanded": "true", "aria-controls": "pj-lb", "aria-label": "Buscar proyecto", "aria-activedescendant": list[st.i] ? "pj-" + list[st.i].id : null, placeholder: "Buscar proyecto…", value: st.q,
      oninput: (e) => { st.q = e.target.value; st.i = 0; rr("q"); },
      onkeydown: (e) => {
        if (e.key === "ArrowDown") { st.i = Math.min(st.i + 1, list.length - 1); rr("q"); e.preventDefault(); }
        else if (e.key === "ArrowUp") { st.i = Math.max(st.i - 1, 0); rr("q"); e.preventDefault(); }
        else if (e.key === "Enter" && list[st.i]) { e.preventDefault(); pick(list[st.i]); }
      } });
    root.onkeydown = (e) => {
      if (e.ctrlKey && e.key.toLowerCase() === "g") { e.preventDefault(); NET.open("github"); }
      else if (e.ctrlKey && e.key.toLowerCase() === "a") { e.preventDefault(); NET.open("path"); }
    };
    root.append(h("h2", "Proyectos"), h("p", "Elige un proyecto para la sesión nueva, o gestiona el catálogo."), input);
    if (st.msg) root.append(h("p.sd-note." + st.msg[0], { role: "status" }, st.msg[1]));
    const body = h("ul.sd-list#pj-lb", { role: "listbox", "aria-label": "Proyectos" });
    if (st.phase === "loading") root.append(h("div", h("div.skel"), h("div.skel"), h("div.skel")));
    else if (st.phase === "error") root.append(errLine("No se pudo leer el catálogo de proyectos."), h("button.btn", { onclick: () => { st.phase = "ok"; rr(); } }, "Reintentar"));
    else if (!all.length || st.phase === "empty") root.append(h("p.empty", "Aún no hay proyectos. Añade una carpeta o clona un repositorio."));
    else if (!list.length) root.append(h("p.empty", "Sin coincidencias para «" + st.q + "»"));
    else {
      list.forEach((p, k) => {
        body.append(h("li" + (k === st.i ? ".on" : ""), { role: "presentation" },
          st.ren === p.id
            ? h("input.in", { "data-f": "ren", "aria-label": "Nuevo nombre de " + p.name, value: p.name, onkeydown: (e) => {
              if (e.key === "Enter" && e.target.value.trim()) { p.name = e.target.value.trim().slice(0, NAME_MAX); st.ren = null; refreshCatalog(); rr(); }
              else if (e.key === "Escape") { e.stopPropagation(); st.ren = null; rr("q"); }
            } })
            : h("div.sd-opt", { id: "pj-" + p.id, role: "option", "aria-selected": String(k === st.i), onclick: () => pick(p) }, h("b", p.name), h("small", p.path + " · " + p.branch)),
          st.del === p.id
            ? h("span.sd-q", "¿Quitar del catálogo? ", h("button.btn.mini.no", { onclick: () => {
              const n = D.sessions.filter((x) => x.project === p.id).length;
              if (n) { st.msg = ["err", "«" + p.name + "» tiene " + n + " sesión(es) abiertas: ciérralas primero."]; }
              else { D.projects.splice(D.projects.indexOf(p), 1); st.msg = ["ok", "«" + p.name + "» quitado del catálogo (la carpeta no se borra)."]; refreshCatalog(); }
              st.del = null; rr();
            } }, "Sí, quitar"), h("button.btn.mini", { onclick: () => { st.del = null; rr(); } }, "No"))
            : h("span.sd-ra", h("button.btn.mini", { "aria-label": "Renombrar " + p.name, onclick: () => { st.ren = p.id; rr("ren"); } }, "Renombrar"), h("button.btn.mini.no", { "aria-label": "Quitar " + p.name + " del catálogo", onclick: () => { st.del = p.id; rr(); } }, "Quitar del catálogo"))));
      });
      root.append(body);
    }
    root.append(h("div.acts", h("button.btn", { onclick: () => NET.open("github") }, "Clonar de GitHub ", h("kbd", "Ctrl+G")), h("button.btn", { onclick: () => NET.open("path") }, "Añadir carpeta ", h("kbd", "Ctrl+A")), h("span", { style: "flex:1" }), h("button.btn", { onclick: api.close }, "Cerrar")));
  }));

  /* ---------- PathPicker ---------- */
  const parentOf = (v) => { const i = v.lastIndexOf("/"); return i < 0 ? ["", v] : [v.slice(0, i) || "/", v.slice(i + 1)]; };
  const exists = (p) => { const t = p.replace(/\/+$/, ""); if (FS[t]) return true; const [par, n] = parentOf(t); return !!(FS[par] && FS[par].includes(n)); };
  NET.dialog("path", (props, api) => dlg("Añadir carpeta", (root, rr) => {
    const st = root.__st || (root.__st = { v: props.value || "~/work/", err: null });
    const [par, pre] = parentOf(st.v), sug = (FS[par] || []).filter((n) => n.startsWith(pre));
    const input = h("input.in", { "data-f": "v", "aria-label": "Ruta de la carpeta", value: st.v, spellcheck: "false", oninput: (e) => { st.v = e.target.value; st.err = null; rr("v"); },
      onkeydown: (e) => {
        if (e.key === "Tab") { e.preventDefault(); if (sug.length) { st.v = par + "/" + sug[0] + (FS[par + "/" + sug[0]] ? "/" : ""); rr("v"); } }
        else if (e.key === "Backspace" && st.v.endsWith("/") && st.v.length > 1) { e.preventDefault(); st.v = st.v.replace(/[^/]+\/$/, ""); rr("v"); }
        else if (e.key === "Enter") { e.preventDefault(); accept(); }
      } });
    function accept() {
      const p = st.v.replace(/\/+$/, "");
      if (!p) { st.err = "Escribe una ruta."; rr("v"); return; }
      if (!exists(p)) { st.err = "La carpeta «" + p + "» no existe."; rr("v"); return; }
      const added = addProject(p);
      api.close();
      if (!added) NET.toast("«" + p + "» ya está en el catálogo", { kind: "warn" });
      else { NET.toast("Proyecto «" + added.name + "» añadido", { kind: "ok" }); if (props.onpick) props.onpick(added); }
    }
    root.append(h("h2", "Añadir carpeta"), h("p", "Escribe la ruta. ", h("kbd", "Tab"), " completa, ", h("kbd", "Retroceso"), " sube un nivel, ", h("kbd", "Enter"), " añade."), field("Ruta", input),
      st.err ? errLine(st.err) : null,
      h("ul.sd-list.sug", { "aria-label": "Sugerencias" }, sug.length ? sug.map((n) => h("li", h("button.sd-opt", { onclick: () => { st.v = par + "/" + n + (FS[par + "/" + n] ? "/" : ""); rr("v"); } }, h("b", n + "/"), h("small", par + "/" + n)))) : [h("li.empty", pre ? "Sin carpetas que empiecen por «" + pre + "»" : "Carpeta vacía")]),
      h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.go", { onclick: accept }, "Añadir")));
  }));

  /* ---------- GitHub ---------- */
  NET.dialog("github", (props, api) => dlg("Clonar de GitHub", (root, rr) => {
    const st = root.__st || (root.__st = { url: props.url || "", dest: "~/work", phase: props.phase || "form", pct: 0, err: null, repo: null, regFail: false });
    const clonePhase = () => {
      st.phase = "clonando"; st.pct = 0; st.err = null; rr();
      const t = setInterval(() => {
        if (!root.isConnected) { clearInterval(t); return; }
        st.pct += 18; st.phase = "clonando";
        if (st.pct >= 100) {
          clearInterval(t);
          if (/privado/.test(st.url)) { st.phase = "form"; st.err = "No se pudo clonar: repositorio no encontrado o privado (sin acceso)."; }
          else { st.phase = "hecho"; register(); }
        }
        rr();
      }, 350);
    };
    function register() {
      const m = GH_RE.exec(st.url.trim()), name = m[2];
      if (/registro/.test(st.url) && !st.regFail) { st.regFail = true; st.repo = null; return; }
      st.regFail = false; st.repo = addProject(st.dest.replace(/\/+$/, "") + "/" + name) || D.projects.find((p) => p.name === name) || { id: slug(name), name };
    }
    const submit = () => {
      const m = GH_RE.exec(st.url.trim());
      if (!m) { st.err = "Usa una URL de GitHub: https://github.com/dueño/repo o git@github.com:dueño/repo."; rr("url"); return; }
      if (!st.dest.trim()) { st.err = "Elige la carpeta de destino."; rr("dest"); return; }
      clonePhase();
    };
    root.append(h("h2", "Clonar de GitHub"));
    if (st.phase === "form") {
      root.append(h("p", "Clona un repositorio en tu equipo y lo añade al catálogo de proyectos."),
        field("URL del repositorio", h("input.in", { "data-f": "url", value: st.url, placeholder: "https://github.com/dueño/repo", spellcheck: "false", "aria-invalid": st.err ? "true" : null, oninput: (e) => { st.url = e.target.value; }, onkeydown: (e) => { if (e.key === "Enter") submit(); } })),
        field("Carpeta de destino", h("input.in", { "data-f": "dest", value: st.dest, spellcheck: "false", oninput: (e) => { st.dest = e.target.value; }, onkeydown: (e) => { if (e.key === "Enter") submit(); } })),
        st.err ? errLine(st.err) : null,
        h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.go", { onclick: submit }, "Clonar y añadir")));
    } else if (st.phase === "clonando") {
      root.append(h("p", { role: "status" }, "Clonando ", h("code", st.url), "…"), h("div.bar", { role: "progressbar", "aria-valuenow": String(Math.min(st.pct, 100)), "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": "Progreso del clon" }, h("i", { style: "width:" + Math.min(st.pct, 100) + "%;display:block;height:100%;background:var(--cy)" })),
        h("div.acts", h("button.btn", { onclick: api.close }, "Segundo plano")));
    } else if (st.regFail) {
      root.append(h("p.sd-note.warn", { role: "alert" }, "El repositorio se clonó en ", h("code", st.dest), ", pero no se pudo registrar como proyecto."),
        h("div.acts", h("button.btn", { onclick: api.close }, "Cerrar"), h("button.btn.go", { onclick: () => { register(); rr(); } }, "Reintentar registro")));
    } else {
      root.append(h("p.sd-note.ok", { role: "status" }, "Listo: «" + (st.repo ? st.repo.name : "repositorio") + "» clonado y añadido."),
        h("div.acts", h("button.btn", { onclick: api.close }, "Cerrar"), h("button.btn.go", { onclick: () => { api.close(); NET.open("launcher", { project: st.repo && st.repo.id }); } }, "Abrir sesión")));
    }
  }));

  /* ---------- SessionLauncher ---------- */
  NET.dialog("launcher", (props, api) => dlg("Nueva sesión", (root, rr) => {
    const st = root.__st || (root.__st = { agent: props.agent || "claude", project: props.project || (D.projects[0] && D.projects[0].id) || "", model: null, mode: null, sandbox: "workspace-write", collab: "default", reason: "medium", plan: false, resume: false, rq: "", pick: null, err: props.error || null, busy: false, failOnce: !!props.fail });
    if (!st.model || !MODELS[st.agent].includes(st.model)) st.model = MODELS[st.agent][0];
    if (!st.mode || !MODES[st.agent].some((m) => m[0] === st.mode)) st.mode = MODES[st.agent][0][0];
    const seg = (items, cur, on, label) => h("div.seg", { role: "radiogroup", "aria-label": label }, items.map(([v, t]) => h("button", { role: "radio", "aria-checked": String(cur === v), onclick: () => on(v) }, t)));
    const create = () => {
      if (!st.project) { st.err = "Elige un proyecto."; rr("proj"); return; }
      if (st.resume && !st.pick) { st.err = "Elige la sesión que quieres retomar."; rr(); return; }
      if (st.failOnce) { st.failOnce = false; st.err = "No se pudo crear la sesión: el agente " + st.agent + " no arrancó (código 127)."; rr(); return; }
      const title = st.resume ? PAST[st.pick][0] : "sesión nueva";
      api.close();
      const id = NET.sessions ? NET.sessions.add({ project: st.project, agent: st.agent, title, st: "idle" }) : null;
      NET.toast("Sesión «" + title + "» creada con " + D.agents[st.agent] + (st.plan ? " · plan primero" : ""), { kind: "ok" });
      if (props.oncreate) props.oncreate(id);
    };
    const past = PAST.map((p, i) => [p, i]).filter(([p]) => !st.rq.trim() || p[0].toLowerCase().includes(st.rq.trim().toLowerCase()));
    root.onkeydown = (e) => { if (e.key === "Enter" && e.target.tagName !== "BUTTON" && e.target.tagName !== "TEXTAREA" && e.target.dataset.f !== "rq") { e.preventDefault(); create(); } };
    root.append(h("h2", "Nueva sesión"), h("p", "Elige agente, modelo y permisos. Tu proyecto fija la carpeta de trabajo."),
      st.err ? errLine(st.err) : null,
      h("div.grid2",
        field("Agente", seg(AGENTS, st.agent, (v) => { st.agent = v; st.err = null; rr(); }, "Agente")),
        field("Proyecto", h("select", { "data-f": "proj", onchange: (e) => { st.project = e.target.value; st.err = null; } }, D.projects.length ? D.projects.map((p) => h("option", { value: p.id, selected: p.id === st.project }, p.name)) : [h("option", { value: "" }, "Sin proyectos")])),
        field("Modelo", h("select", { onchange: (e) => { st.model = e.target.value; } }, MODELS[st.agent].map((m) => h("option", { value: m, selected: m === st.model }, m)))),
        field("Modo de permisos", h("select", { onchange: (e) => { st.mode = e.target.value; rr(); } }, MODES[st.agent].map(([m]) => h("option", { value: m, selected: m === st.mode }, m))))),
      MODES[st.agent].find((m) => m[0] === st.mode)[1] === "warn" ? h("p.sd-note.warn", { role: "status" }, "«" + st.mode + "» reduce las preguntas de permiso. Úsalo solo en proyectos de confianza.") : null,
      st.agent === "codex" ? h("div.grid2", field("Sandbox", seg(SANDBOX, st.sandbox, (v) => { st.sandbox = v; rr(); }, "Sandbox")), field("Colaboración", seg(COLLAB, st.collab, (v) => { st.collab = v; rr(); }, "Colaboración")), field("Razonamiento", seg(REASON, st.reason, (v) => { st.reason = v; rr(); }, "Razonamiento"))) : null,
      h("label.sd-ck", h("input", { type: "checkbox", checked: st.plan, onchange: (e) => { st.plan = e.target.checked; } }), "Pedir plan antes de actuar"),
      h("label.sd-ck", h("input", { type: "checkbox", checked: st.resume, onchange: (e) => { st.resume = e.target.checked; st.pick = null; rr(); } }), "Retomar una sesión anterior"),
      st.resume ? h("div.sd-res", h("input.in", { "data-f": "rq", "aria-label": "Filtrar sesiones anteriores", placeholder: "Filtrar sesiones anteriores…", value: st.rq, oninput: (e) => { st.rq = e.target.value; rr("rq"); } }),
        h("ul.sd-list", { role: "radiogroup", "aria-label": "Sesiones anteriores" }, past.length ? past.map(([p, i]) => h("li" + (st.pick === i ? ".on" : ""), h("button.sd-opt", { role: "radio", "aria-checked": String(st.pick === i), onclick: () => { st.pick = i; rr(); } }, h("b", p[0]), h("small", D.agents[p[1]] + " · " + projName(p[2]) + " · " + p[3])))) : [h("li.empty", "Ninguna sesión coincide")])) : null,
      h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.go", { onclick: create }, st.err && /No se pudo crear/.test(st.err) ? "Reintentar" : "Crear sesión")));
  }));

  /* ---------- rename ---------- */
  const nameOf = (p) => p.name || p.title || p.value || "";
  NET.dialog("rename", (props, api) => dlg("Renombrar sesión", (root, rr) => {
    const st = root.__st || (root.__st = { v: nameOf(props), err: null });
    const save = () => {
      const v = st.v.trim();
      if (!v) { st.err = "El nombre no puede estar vacío."; rr("v"); return; }
      if (v.length > NAME_MAX) { st.err = "Máximo " + NAME_MAX + " caracteres."; rr("v"); return; }
      api.close();
      const cb = props.onok || props.onsave;
      if (cb) cb(v);
      const id = props.id || props.session;
      if (NET.sessions && NET.sessions.get(id)) NET.sessions.rename(id, v);
      NET.toast("Sesión renombrada a «" + v + "»", { kind: "ok" });
    };
    root.append(h("h2", "Renombrar sesión"), h("p", "El nombre se ve en pestañas, árbol y conversaciones."),
      field("Nombre", h("input.in", { "data-f": "v", value: st.v, maxlength: String(NAME_MAX + 20), "aria-invalid": st.err ? "true" : null, oninput: (e) => { st.v = e.target.value; const ov = st.v.length > NAME_MAX; if (ov !== !!st.err) { st.err = ov ? "Máximo " + NAME_MAX + " caracteres." : null; rr("v"); } else { const c = root.querySelector(".sd-cnt"); if (c) c.textContent = st.v.length + "/" + NAME_MAX; } }, onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } } })),
      h("small.sd-cnt", st.v.length + "/" + NAME_MAX), st.err ? errLine(st.err) : null,
      h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.go", { onclick: save }, "Guardar")));
    setTimeout(() => { const i = root.querySelector("input"); if (i && root.isConnected && !st.sel) { st.sel = true; i.select(); } }, 0);
  }));

  /* ---------- close ---------- */
  NET.dialog("close", (props, api) => dlg("Cerrar sesión", (root, rr) => {
    const st = root.__st || (root.__st = { del: props.mode === "delete" || props.delete === true, t: "" });
    const name = nameOf(props), id = props.id || props.session, live = NET.sessions && NET.sessions.get(id);
    const act = (kind, label) => {
      api.close();
      const cb = { hide: props.onhide, close: props.onclose, delete: props.ondelete }[kind];
      if (cb) cb(id);
      if (props.onok && typeof props.onok === "function") props.onok({ action: kind, id });
      if (live) { if (kind === "hide") NET.sessions.hide(id); else NET.sessions.close(id); }
      NET.toast(label, { kind: kind === "delete" ? "warn" : "ok" });
    };
    if (st.del) {
      root.append(h("h2", "Eliminar de DeskPilot"), h("p", "Se borra el historial de «" + name + "» de DeskPilot. La carpeta del proyecto no se toca. No se puede deshacer."),
        field("Escribe el nombre para confirmar: " + name, h("input.in", { "data-f": "t", value: st.t, spellcheck: "false", "aria-label": "Escribe «" + name + "» para confirmar", oninput: (e) => { st.t = e.target.value; const b = root.querySelector(".btn.no"); if (b) b.disabled = st.t !== name; }, onkeydown: (e) => { if (e.key === "Enter" && st.t === name) act("delete", "«" + name + "» eliminada de DeskPilot"); } })),
        h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar"), h("button.btn.no", { disabled: st.t !== name, onclick: () => act("delete", "«" + name + "» eliminada de DeskPilot") }, "Eliminar")));
      return;
    }
    root.append(h("h2", "Cerrar «" + name + "»"), h("p", "Elige qué hacer con esta sesión."),
      h("div.sd-opts",
        h("button.sd-big", { "data-f": "hide", onclick: () => act("hide", "Pestaña «" + name + "» oculta") }, h("b", "Ocultar pestaña"), h("small", "La sesión sigue viva en el árbol; reábrela cuando quieras.")),
        h("button.sd-big", { onclick: () => act("close", "Sesión «" + name + "» cerrada") }, h("b", "Cerrar sesión"), h("small", "Detiene el agente. La conversación queda en Conversaciones.")),
        h("button.sd-big.no", { onclick: () => { st.del = true; rr("t"); } }, h("b", "Eliminar de DeskPilot…"), h("small", "Borra también el historial. Pide confirmación."))),
      h("div.acts", h("button.btn", { onclick: api.close }, "Cancelar")));
    const f = root.querySelector('[data-f="hide"]'); f && setTimeout(() => f.focus(), 0);
  }));

  /* ---------- quit ---------- */
  NET.dialog("quit", (props, api) => dlg("Salir de DeskPilot", (root) => {
    const work = D.sessions.filter((x) => x.st === "work"), wait = D.sessions.filter((x) => x.st === "wait");
    root.append(h("h2", "Salir de DeskPilot"),
      work.length ? h("div.sd-note.warn", { role: "alert" }, h("b", work.length + (work.length === 1 ? " sesión está trabajando" : " sesiones están trabajando")), h("ul", work.map((x) => h("li", x.title + " · " + (x.act || "trabajando"))))) : h("p", "No hay sesiones trabajando."),
      wait.length ? h("p", wait.length + " te esperan con una pregunta o permiso sin responder.") : null,
      h("p", work.length ? "Si sales ahora, el trabajo en curso se interrumpe." : "Se cerrará la ventana; el servicio sigue en segundo plano."),
      h("div.acts", h("button.btn.go", { "data-f": "no", onclick: api.close }, "Seguir aquí"), h("button.btn" + (work.length ? ".no" : ""), { onclick: () => { api.close(); NET.toast("Simulación: la app se cerraría ahora", { kind: "info" }); } }, work.length ? "Salir de todos modos" : "Salir")));
    setTimeout(() => { const f = root.querySelector('[data-f="no"]'); f && f.focus(); }, 0);
  }));

  /* ---------- comandos y estados ---------- */
  NET.cmd({ id: "project.manage", title: "Gestionar proyectos", group: "Sesiones", run: () => NET.open("projects", { mode: "manage" }) });
  NET.cmd({ id: "project.github", title: "Clonar de GitHub", group: "Sesiones", keys: "Ctrl+G", run: () => NET.open("github") });
  NET.cmd({ id: "project.add", title: "Añadir carpeta como proyecto", group: "Sesiones", keys: "Ctrl+A", run: () => NET.open("path") });
  const G = "Sesiones y proyectos";
  NET.demo(G, "Proyectos: cargando", () => NET.open("projects", { state: "loading" }));
  NET.demo(G, "Proyectos: vacío", () => NET.open("projects", { state: "empty" }));
  NET.demo(G, "Proyectos: error", () => NET.open("projects", { state: "error" }));
  NET.demo(G, "Proyectos: sin coincidencias", () => { const a = NET.open("projects", {}); const i = document.querySelector('[data-d="projects"] input'); if (i) { i.value = "zzz"; i.dispatchEvent(new Event("input")); } return a; });
  NET.demo(G, "Carpeta: ruta inexistente", () => NET.open("path", { value: "~/work/no-existe" }));
  NET.demo(G, "GitHub: formulario con URL", () => NET.open("github", { url: "https://github.com/acme/tienda", phase: "form" }));
  NET.demo(G, "GitHub: repo privado (error)", () => NET.open("github", { url: "https://github.com/acme/privado" }));
  NET.demo(G, "GitHub: falla el registro", () => NET.open("github", { url: "https://github.com/acme/registro" }));
  NET.demo(G, "Lanzador: error al crear", () => NET.open("launcher", { fail: true }));
  NET.demo(G, "Lanzador: Codex", () => NET.open("launcher", { agent: "codex" }));
  NET.demo(G, "Cerrar: eliminar de DeskPilot", () => { const c = NET.sessions && NET.sessions.current(); NET.open("close", { id: c && c.id, title: c ? c.title : "sesión 1", mode: "delete" }); });
  NET.demo(G, "Salir con sesiones trabajando", () => NET.open("quit"));
})();
