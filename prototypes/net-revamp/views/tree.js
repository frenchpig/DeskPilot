/* Árbol «Sesiones» (#tree) y pestañas de sesión (#tabs). Dueño de NET.sessions (estado de sesiones abiertas)
   y de los marcadores compartidos NET.statusMark / NET.agentMark. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const $ = (s, r = document) => r.querySelector(s);
  const D = NET.D;

  const ST_TXT = { work: "trabajando", wait: "te espera", idle: "en calma", err: "falló", done: "lista" };
  const AG = { claude: "CL", codex: "CX", cursor: "CU" };

  /** Marca de estado: forma + color + aria-label (no depende solo del color). */
  NET.statusMark = (st) => h("span.sm." + st, { role: "img", "aria-label": ST_TXT[st] || st }, h("i"));
  /** Marca del agente (hexágono con sigla). */
  NET.agentMark = (agent) => h("span.am." + agent, { role: "img", "aria-label": (D.agents[agent] || agent) }, AG[agent] || "??");
  NET.stateText = (st) => ST_TXT[st] || st;

  /* ---------- estado de sesiones ---------- */
  const hidden = new Set();
  const collapsed = new Set();
  let stash = null;
  const listeners = [];
  const get = (id) => D.sessions.find((s) => s.id === id) || null;
  const visible = () => D.sessions.filter((s) => !hidden.has(s.id));
  const projName = (id) => { const p = D.projects.find((x) => x.id === id); return p ? p.name : id; };
  const pend = (s) => (NET.chat && NET.chat.pendingCount ? NET.chat.pendingCount(s.id) : s.st === "wait" ? 1 : 0);

  function emit() {
    renderTabs();
    renderTree();
    crumbs();
    NET.status();
    listeners.forEach((f) => f());
    document.dispatchEvent(new CustomEvent("net:sessions"));
  }

  function crumbs() {
    const s = get(NET.state.session);
    const p = $("#crumb-proj"), n = $("#crumb-sess");
    if (p) p.textContent = s ? projName(s.project) : "—";
    if (n) n.textContent = s ? s.title : "sin sesión";
  }

  NET.sessions = {
    list: () => D.sessions,
    visible,
    get,
    current: () => get(NET.state.session),
    on: (f) => listeners.push(f),
    /** Activa una sesión, actualiza migas y re-monta el chat. */
    select(id, quiet) {
      NET.state.session = id;
      if (id) hidden.delete(id);
      emit();
      if (!quiet) NET.go("chat");
    },
    update(id, patch) { const s = get(id); if (s) { Object.assign(s, patch); emit(); } },
    rename(id, title) { if (title && title.trim()) this.update(id, { title: title.trim().slice(0, 120) }); },
    /** «Ocultar pestaña»: la sesión sigue viva en el árbol. */
    hide(id) { hidden.add(id); this._after(id); },
    /** «Cerrar sesión» / «Eliminar»: la saca de la lista. */
    close(id) { const i = D.sessions.findIndex((s) => s.id === id); if (i >= 0) D.sessions.splice(i, 1); hidden.delete(id); this._after(id); },
    _after(id) {
      if (NET.state.session === id) {
        const v = visible();
        NET.state.session = v.length ? v[0].id : null;
        emit();
        if (NET.state.view === "chat") NET.go("chat");
      } else emit();
    },
    add({ project, agent, title, st }) {
      const id = "s" + (Date.now() % 100000);
      D.sessions.push({ id, project: project || D.projects[0].id, title: title || "sesión nueva", agent: agent || "claude", st: st || "idle", act: "", relay: false });
      this.select(id);
      return id;
    },
    /** Demo: deja la lista vacía y la restaura. */
    setEmpty(on) {
      if (on && !stash) { stash = D.sessions.splice(0); NET.state.session = null; }
      else if (!on && stash) { D.sessions.push(...stash); stash = null; NET.state.session = D.sessions[0] ? D.sessions[0].id : null; }
      emit();
      if (NET.state.view === "chat") NET.go("chat");
    },
    isEmpty: () => !D.sessions.length,
  };

  /* ---------- árbol ---------- */
  const rowAct = (s) => (s.act ? s.act : s.st === "idle" ? "en calma" : NET.stateText(s.st));

  function sessionRow(s) {
    const cur = s.id === NET.state.session;
    const n = pend(s);
    return h("li.tr-row" + (cur ? ".cur" : ""), { "data-k": "s-" + s.id },
      h("button.tr-main", { "aria-current": cur ? "true" : "false", title: s.title + " · " + rowAct(s), onclick: () => NET.sessions.select(s.id) },
        NET.statusMark(s.st), NET.agentMark(s.agent),
        h("span.tr-txt", h("b", s.title), h("small", rowAct(s))),
        s.relay ? h("span.chip.cy", "relevo") : null,
        s.st === "done" ? h("span.chip.ok", "Listo") : null,
        n ? h("span.pb", { "aria-label": n + " pendientes" }, n) : null),
      h("span.tr-hov",
        h("button", { title: "Renombrar", "aria-label": "Renombrar " + s.title, onclick: () => NET.open("rename", { id: s.id, title: s.title }) }, "✎"),
        h("button.x", { title: "Cerrar", "aria-label": "Cerrar " + s.title, onclick: () => NET.open("close", { id: s.id, title: s.title }) }, "×")));
  }

  function group(key, label, count, kids, extra) {
    const open = !collapsed.has(key);
    return h("section.tr-g", { "data-k": "g-" + key },
      h("header.tr-gh",
        h("button.tr-fold", { "aria-expanded": String(open), onclick: () => { open ? collapsed.add(key) : collapsed.delete(key); renderTree("g-" + key); } },
          h("i", { "aria-hidden": "true" }, open ? "▾" : "▸"), h("span.cap", label), h("span.n", count)),
        extra || null),
      open ? h("ul.tr-list", kids) : null);
  }

  function mascot() {
    const w = D.sessions.filter((s) => s.st === "work").length;
    return h("footer.tr-foot", { "aria-label": "Mascota del árbol" },
      h("svg", { viewBox: "0 0 40 34", width: "40", height: "34", "aria-hidden": "true" },
        h("path", { d: "M6 12 L20 3 L34 12 V26 L20 32 L6 26 Z", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }),
        h("rect.eye", { x: "11", y: "15", width: "6", height: "4" }), h("rect.eye", { x: "23", y: "15", width: "6", height: "4" }),
        h("path", { d: "M14 25 H26", stroke: "currentColor", "stroke-width": "1.5" })),
      h("span", h("b", "daemon_07"), h("small", w ? "vigilando " + w + " proceso" + (w > 1 ? "s" : "") : "en vigilia")));
  }

  function renderTree(refocusKey) {
    const el = $("#tree");
    if (!el) return;
    const had = refocusKey || (document.activeElement && el.contains(document.activeElement) ? document.activeElement.closest("[data-k]") : null);
    const key = typeof had === "string" ? had : had && had.dataset.k;
    clear(el);
    const S = D.sessions;
    el.append(h("header.tr-h",
      h("h2", "Sesiones"),
      h("div.tr-acts",
        h("button.btn.go", { onclick: () => NET.open("launcher") }, "Nueva sesión ", h("kbd", "F2")),
        h("button.btn", { onclick: () => NET.open("projects") }, "Proyectos"))));
    if (!S.length) {
      el.append(h("div.empty.tr-empty", "Sin sesiones. Abre «Proyectos» para añadir una carpeta y empezar."));
    } else {
      const wait = S.filter((s) => s.st === "wait");
      if (wait.length) el.append(group("wait", "Te esperan", wait.length, wait.map(sessionRow)));
      const projs = D.projects.map((p) => ({ p, ss: S.filter((s) => s.project === p.id) })).filter((x) => x.ss.length);
      const inner = projs.map(({ p, ss }) => group("p-" + p.id, p.name, ss.length,
        ss.map(sessionRow),
        h("button.tr-plus", { title: "Nueva sesión en " + p.name, "aria-label": "Nueva sesión en " + p.name, onclick: () => NET.open("launcher", { project: p.id }) }, "+")));
      el.append(group("projects", "Proyectos", projs.length, h("li.tr-nest", inner)));
    }
    el.append(mascot());
    if (key) { const t = el.querySelector('[data-k="' + key + '"]'); const b = t && t.querySelector("button"); if (b) b.focus({ preventScroll: true }); }
  }

  NET.onTree = () => renderTree();

  /* ---------- pestañas ---------- */
  function tab(s, i) {
    const cur = s.id === NET.state.session;
    const n = pend(s);
    return h("div.tab", { role: "tab", "aria-selected": String(cur), tabindex: cur ? "0" : "-1", "data-id": s.id, title: s.title + " · " + NET.stateText(s.st) + " (Alt+" + (i + 1) + ")",
      onclick: (e) => { if (!e.target.closest(".x")) NET.sessions.select(s.id); },
      ondblclick: (e) => { if (!e.target.closest(".x")) NET.open("rename", { id: s.id, title: s.title }); },
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); NET.sessions.select(s.id); } } },
      NET.statusMark(s.st), NET.agentMark(s.agent),
      h("span.tl", s.title), h("small.ts", NET.stateText(s.st)),
      s.relay ? h("span.chip.cy", "relevo") : null,
      s.st === "done" ? h("span.chip.ok", "Listo") : null,
      n ? h("span.pb", { "aria-label": n + " pendientes" }, n) : null,
      h("button.x", { title: "Cerrar (Ctrl+W)", "aria-label": "Cerrar " + s.title, tabindex: "-1", onclick: () => NET.open("close", { id: s.id, title: s.title }) }, "×"));
  }

  function renderTabs() {
    const el = $("#tabs");
    if (!el) return;
    clear(el);
    visible().forEach((s, i) => el.append(tab(s, i)));
    el.append(h("div.tb-end",
      h("button.tb-new", { title: "Nueva sesión (F2)", "aria-label": "Nueva sesión", onclick: () => NET.open("launcher") }, "+"),
      h("button.tb-side", { "aria-pressed": String(!!(NET.side && NET.side.isOn())), title: "Panel lateral (Alt+RePág/AvPág)", onclick: () => NET.side && NET.side.toggle() }, "Panel")));
    const c = el.querySelector('.tab[aria-selected="true"]');
    if (c && c.scrollIntoView) c.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  NET.tabsRefresh = renderTabs;

  /* ---------- navegación por teclado ---------- */
  function step(d) {
    const v = visible();
    if (!v.length) return;
    const i = Math.max(0, v.findIndex((s) => s.id === NET.state.session));
    NET.sessions.select(v[(i + d + v.length) % v.length].id);
  }
  function stepProject(d) {
    const ids = D.projects.map((p) => p.id).filter((id) => visible().some((s) => s.project === id));
    const s = NET.sessions.current();
    if (!ids.length || !s) return;
    const i = ids.indexOf(s.project);
    const t = visible().find((x) => x.project === ids[(i + d + ids.length) % ids.length]);
    if (t) NET.sessions.select(t.id);
  }
  const modalOpen = () => !!document.querySelector("#dlg-host .dlg-wrap") || !$("#palette").hidden;
  document.addEventListener("keydown", (e) => {
    if (modalOpen() || e.isComposing) return;
    const cur = NET.sessions.current();
    let used = true;
    if (e.key === "F6") e.shiftKey ? stepProject(1) : step(1);
    else if (e.key === "F5") e.shiftKey ? stepProject(-1) : step(-1);
    else if (e.altKey && /^[1-9]$/.test(e.key)) { const t = visible()[+e.key - 1]; if (t) NET.sessions.select(t.id); }
    else if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "w") { if (cur) NET.open("close", { id: cur.id, title: cur.title }); }
    else if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "r") { if (cur) NET.open("rename", { id: cur.id, title: cur.title }); }
    else used = false;
    if (used) e.preventDefault();
  });
  /* Esc cierra el árbol cuando es cajón (<1100 px) si no hay nada más abierto. */
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && NET.state.tree && innerWidth < 1100 && !modalOpen()) NET.tree(false);
  }, true);

  /* ---------- paleta y estados ---------- */
  NET.cmd({ id: "tab.next", title: "Pestaña siguiente", group: "Sesiones", keys: "F6", run: () => step(1) });
  NET.cmd({ id: "tab.prev", title: "Pestaña anterior", group: "Sesiones", keys: "F5", run: () => step(-1) });
  NET.cmd({ id: "project.next", title: "Proyecto siguiente", group: "Sesiones", keys: "Shift+F6", run: () => stepProject(1) });
  NET.cmd({ id: "project.prev", title: "Proyecto anterior", group: "Sesiones", keys: "Shift+F5", run: () => stepProject(-1) });
  NET.cmd({ id: "tab.close", title: "Cerrar sesión", group: "Sesiones", keys: "Ctrl+W", run: () => { const c = NET.sessions.current(); if (c) NET.open("close", { id: c.id, title: c.title }); } });
  NET.cmd({ id: "tab.rename", title: "Renombrar sesión", group: "Sesiones", keys: "Ctrl+R", run: () => { const c = NET.sessions.current(); if (c) NET.open("rename", { id: c.id, title: c.title }); } });
  NET.cmd({ id: "project.open", title: "Abrir proyectos", group: "Sesiones", run: () => NET.open("projects") });

  NET.demo("Árbol y pestañas", "Árbol: sin sesiones", () => { NET.tree(true); NET.sessions.setEmpty(true); });
  NET.demo("Árbol y pestañas", "Árbol: restaurar sesiones", () => NET.sessions.setEmpty(false));
  NET.demo("Árbol y pestañas", "Sesión con relevo (s2)", () => NET.sessions.update("s2", { relay: true }));
  NET.demo("Árbol y pestañas", "Quitar relevo (s2)", () => NET.sessions.update("s2", { relay: false }));
  NET.demo("Árbol y pestañas", "Abrir árbol", () => NET.tree(true));

  NET.onBoot = (function (prev) { return function () { renderTabs(); renderTree(); crumbs(); if (prev) prev(); }; })(NET.onBoot);
  renderTabs();
  renderTree();
})();
