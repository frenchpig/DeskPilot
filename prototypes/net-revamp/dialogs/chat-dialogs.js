/* Diálogos del chat (NET): export, deny, swarm (rondas + Gantt), agent (AgentInspector) y worktrees (Alt+W).
   Los datos de swarm y worktrees salen de NET.chatData (chat.js); las acciones vuelven al chat vía NET.chat. */
(function () {
  "use strict";
  const { h, clear } = NET;

  const LOAD_MS = 450;
  const LIVE_EVENT_MS = 4000;
  const LIVE_EVENT_MAX = 6;
  const ST_LABEL = { work: "En curso", done: "Listo", err: "Falló" };
  const ST_CHIP = { work: "cy", done: "ok", err: "err" };
  const KIND_LABEL = { think: "Razonó", tool: "Herramienta", text: "Dijo" };
  const FORMATS = [["md", "Markdown (.md)"], ["json", "JSON (.json)"], ["txt", "Texto (.txt)"]];
  const LEGEND = [["+", "archivos nuevos", "add"], ["~", "modificados", "mod"], ["?", "sin seguimiento", "unt"], ["!", "conflictos", "cnf"], ["↑", "commits por delante de la base", ""], ["↓", "commits por detrás de la base", ""]];

  /** Fallos y retiradas forzables desde ESTADOS. */
  const F = { exportErr: false, wtErr: false, wtOnce: false };
  const GONE = new Set();

  const origWt = NET.chatData.worktrees.bind(NET.chatData);
  NET.chatData.worktrees = (sid) => origWt(sid).filter((w) => !GONE.has(sid + "|" + w.path));

  const sessOf = (id) => NET.sessions.get(id) || NET.sessions.current();
  const stChip = (st) => h("span.chip." + (ST_CHIP[st] || ""), ST_LABEL[st] || st);
  const modalOpen = () => !!document.querySelector("#dlg-host .dlg-wrap") || !document.querySelector("#palette").hidden;
  const slug = (t) => (t || "sesion").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sesion";

  /* ---------- export ---------- */
  NET.dialog("export", (p, api) => {
    const s = sessOf(p.id);
    if (!s) return h("div.dlgb", { "data-title": "Exportar conversación" }, h("h2", "Exportar conversación"), h("p", "Sin sesión activa."), h("div.acts", h("button", { onclick: api.close }, "Cerrar")));
    const base = "~/Documentos/" + slug(s.title);
    let busy = false;
    const fmt = h("select", { "aria-label": "Formato" }, FORMATS.map(([k, l]) => h("option", { value: k }, l)));
    const path = h("input.in", { value: base + ".md", "aria-label": "Ruta del archivo", autocomplete: "off", spellcheck: "false" });
    const tools = h("input", { type: "checkbox", checked: true }), think = h("input", { type: "checkbox" });
    const msg = h("p.cd-msg", { role: "alert", hidden: true });
    const ok = h("button.go", { onclick: submit }, "Exportar");
    fmt.addEventListener("change", () => { path.value = path.value.replace(/\.(md|json|txt)$/, "") + "." + fmt.value; });
    function say(text) { msg.textContent = text; msg.hidden = !text; }
    function submit() {
      if (busy) return;
      const v = path.value.trim();
      if (!v) { say("Indica la ruta del archivo."); path.focus(); return; }
      if (!/^(~|\/)/.test(v)) { say("La ruta debe empezar por / o por ~."); path.focus(); return; }
      say(""); busy = true; ok.disabled = true; ok.textContent = "Exportando…";
      setTimeout(() => {
        busy = false; ok.disabled = false; ok.textContent = "Exportar";
        if (F.exportErr) { say("No se pudo escribir en " + v + ": permiso denegado. Prueba otra carpeta."); return; }
        api.close();
        NET.toast("Conversación exportada a " + v, { kind: "ok" });
      }, LOAD_MS);
    }
    return h("div.dlgb", { "data-title": "Exportar conversación", onkeydown: (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type === "text") { e.preventDefault(); submit(); } } },
      h("h2", "Exportar conversación"),
      h("p", "Guarda «" + s.title + "» como archivo. La ruta se crea si no existe."),
      h("div.grid2", h("label.fld", "Formato", fmt), h("label.fld", "Ruta", path)),
      h("div.cd-chk", h("label", tools, " Incluir herramientas y su salida"), h("label", think, " Incluir el razonamiento")),
      msg,
      h("div.acts", h("button", { onclick: api.close }, "Cancelar"), ok));
  });

  /* ---------- deny ---------- */
  NET.dialog("deny", (p, api) => {
    const ta = h("textarea.in", { rows: "4", "aria-label": "Motivo", placeholder: "Por ejemplo: usa una ruta relativa y no borres dist/", autofocus: true });
    const send = () => { api.close(); NET.chat.denyWithReason(p.id, ta.value); };
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
    return h("div.dlgb", { "data-title": "Denegar con motivo" },
      h("h2", "Denegar con motivo"),
      h("p", "El agente leerá el motivo y ajustará su plan. Si lo dejas vacío se envía «sin motivo»."),
      h("label.fld", "Motivo", ta),
      h("div.acts", h("button", { onclick: api.close }, "Cancelar"), h("button.no", { onclick: send }, "Denegar ", h("kbd", "Ctrl+↵"))));
  });

  /* ---------- swarm ---------- */
  function ganttRow(d, sid) {
    const dur = Math.round((d.e - d.s) * 0.9);
    return h("button.cd-gr." + d.st, { onclick: () => NET.open("agent", { id: d.id, sid }), "aria-label": d.name + ": " + d.task + ", " + ST_LABEL[d.st] },
      h("i", d.id), h("span.who", h("b", d.name), h("small", d.task)),
      h("span.tr", h("u", { style: "left:" + d.s + "%;width:" + Math.max(3, d.e - d.s) + "%" })), stChip(d.st), h("small.du", dur + " s"));
  }
  NET.dialog("swarm", (p, api) => {
    const sid = p.sid || NET.state.session, s = sessOf(sid);
    const body = h("div.cd-body", { "aria-busy": "true" }, h("div.skel"), h("div.skel"), h("div.skel"));
    function paint() {
      clear(body); body.removeAttribute("aria-busy");
      const rs = NET.chatData.rounds(sid), all = NET.chatData.daemons(sid);
      if (!rs.length) { body.append(h("p.cd-empty", "Esta sesión no ha lanzado subagentes todavía.")); return; }
      const n = (st) => all.filter((d) => d.st === st).length;
      body.append(h("div.cd-sum", h("span.chip", all.length + " daemons"), h("span.chip.cy", n("work") + " en curso"), h("span.chip.ok", n("done") + " listos"), h("span.chip.err", n("err") + " fallaron")),
        ...rs.map((r) => h("section.cd-rd", h("header", h("h3", "Ronda " + r.n), h("small", r.daemons.length + (r.daemons.length === 1 ? " daemon" : " daemons"))),
          h("div.cd-ax", { "aria-hidden": "true" }, h("span", "inicio"), h("span", "ahora")),
          r.daemons.map((d) => ganttRow(d, sid)))));
    }
    setTimeout(() => { if (body.isConnected) paint(); }, LOAD_MS);
    return h("div.dlgb.cd-wide", { "data-title": "Historial del swarm" },
      h("h2", "Historial · rondas del swarm"),
      h("p", s ? "Subagentes lanzados en «" + s.title + "». Clic en una fila para ver su actividad." : "Sin sesión activa."),
      body, h("div.acts", h("button", { onclick: api.close, autofocus: true }, "Cerrar")));
  });

  /* ---------- agent (AgentInspector) ---------- */
  NET.dialog("agent", (p, api) => {
    const sid = p.sid || NET.state.session, d = NET.chatData.daemons(sid).find((x) => x.id === p.id);
    if (!d) return h("div.dlgb", { "data-title": "Inspector de daemon" }, h("h2", "Inspector de daemon"), h("p", "Este daemon ya no existe en la sesión."), h("div.acts", h("button", { onclick: api.close }, "Cerrar")));
    const events = (p.empty ? [] : d.events).slice(), kinds = new Set(), open = new Set();
    let q = "", pushed = 0;
    const list = h("ul.cd-ev", { "aria-label": "Eventos del daemon" }), count = h("span.cd-n", { role: "status" });
    const search = h("input.in", { type: "search", "aria-label": "Buscar en los eventos", placeholder: "Buscar en los eventos", autocomplete: "off" });
    const flt = h("div.cd-fl", { role: "group", "aria-label": "Tipo de evento" });
    function paintFilters() {
      clear(flt);
      Object.entries(KIND_LABEL).forEach(([k, l]) => flt.append(h("button.chip" + (kinds.has(k) ? ".acc" : ""), { "aria-pressed": String(kinds.has(k)), onclick: () => { kinds.has(k) ? kinds.delete(k) : kinds.add(k); paintFilters(); paint(); } }, l)));
    }
    function paint() {
      const f = events.filter((e) => (!kinds.size || kinds.has(e.k)) && (!q || (e.txt + " " + (e.detail || "")).toLowerCase().includes(q.toLowerCase())));
      count.textContent = f.length + " de " + events.length + " eventos";
      clear(list);
      if (!events.length) { list.append(h("li.cd-empty", "Este daemon aún no ha registrado eventos.")); return; }
      if (!f.length) { list.append(h("li.cd-empty", "Sin coincidencias.")); return; }
      f.forEach((e) => {
        const key = e.t + e.txt, on = open.has(key);
        list.append(h("li.ev-" + e.k, h("time", e.t), h("span.chip", KIND_LABEL[e.k]),
          e.detail ? h("button.cd-x", { "aria-expanded": String(on), onclick: () => { on ? open.delete(key) : open.add(key); paint(); } }, h("i", { "aria-hidden": "true" }, on ? "▾" : "▸"), e.txt) : h("span.ev-t", e.txt),
          on ? h("pre", e.detail) : null));
      });
    }
    search.addEventListener("input", () => { q = search.value.trim(); paint(); });
    paintFilters(); paint();
    if (d.st === "work") {
      const tick = setInterval(() => {
        if (!list.isConnected || pushed >= LIVE_EVENT_MAX) { clearInterval(tick); return; }
        pushed++;
        events.push({ k: "text", t: "0:" + String(30 + pushed * 4), txt: pushed % 2 ? "Sigo con «" + d.task + "»." : "Reviso el resultado parcial." });
        paint();
      }, LIVE_EVENT_MS);
    }
    return h("div.dlgb.cd-wide", { "data-title": "Inspector de daemon " + d.id },
      h("h2", "Inspector · ", d.id, " ", d.name),
      h("div.cd-sum", stChip(d.st), h("span.cd-task", d.task), d.st === "work" ? h("span.chip.cy", "en vivo") : null),
      d.result || d.msg ? h("p.cd-res", d.result || d.msg) : null,
      d.files && d.files.length ? h("div.cd-files", h("span.cap", "Archivos"), d.files.map((f) => h("code", f))) : null,
      h("div.cd-tools", search, count), flt, list,
      h("div.acts", h("button", { onclick: () => NET.open("swarm", { sid }) }, "Ver el historial del swarm"), h("button", { onclick: api.close, autofocus: true }, "Cerrar")));
  });

  /* ---------- worktrees ---------- */
  function changeChips(txt) {
    const out = [], kind = { "+": "add", "~": "mod", "?": "unt", "!": "cnf" };
    txt.replace(/([+~?!])\s?(\d+)/g, (m, s, n) => { out.push(h("span.wt-c." + kind[s], s + n)); return m; });
    return out.length ? out : h("span.dim", "limpio");
  }
  NET.dialog("worktrees", (p, api) => {
    const id = p.id || NET.state.session, root = h("div.dlgb.cd-wide", { "data-title": "Worktrees" });
    const S = { st: "load", clean: false, sel: new Set() };
    const main = h("div.cd-body"), foot = h("div.cd-foot");
    let timer = null;

    function load() {
      clearTimeout(timer);
      S.st = "load"; S.sel.clear(); paint();
      timer = setTimeout(() => {
        if (!root.isConnected) return;
        if (F.wtErr) { S.st = "err"; if (F.wtOnce) F.wtErr = F.wtOnce = false; } else S.st = "ok";
        paint();
      }, LOAD_MS);
    }
    function retire() {
      const rows = NET.chatData.worktrees(id).filter((w) => S.sel.has(w.path));
      NET.open("confirm", { title: "Retirar " + rows.length + (rows.length === 1 ? " worktree" : " worktrees"), danger: true, ok: "Retirar",
        text: "Se quitarán de disco: " + rows.map((w) => w.branch).join(", ") + ". Los cambios sin confirmar se perderán.",
        onok: () => { rows.forEach((w) => GONE.add(id + "|" + w.path)); S.clean = false; S.sel.clear(); if (NET.side) NET.side.refresh(); NET.toast(rows.length + " worktree" + (rows.length === 1 ? "" : "s") + " retirado" + (rows.length === 1 ? "" : "s"), { kind: "ok" }); if (root.isConnected) paint(); } });
    }
    function paint() { paintMain(); clear(foot); foot.append(toolbar()); }
    function paintMain() {
      clear(main);
      if (S.st === "load") { main.setAttribute("aria-busy", "true"); main.append(h("div.skel"), h("div.skel"), h("div.skel")); return; }
      main.removeAttribute("aria-busy");
      if (S.st === "err") { main.append(h("p.cd-err", { role: "alert" }, "No se pudieron leer los worktrees: git devolvió un error."), h("button.btn", { onclick: load }, "Reintentar")); return; }
      const rows = NET.chatData.worktrees(id);
      if (!rows.length) { main.append(h("p.cd-empty", "Este proyecto no tiene worktrees.")); return; }
      main.append(
        h("div.cd-tw", h("table.tbl", h("thead", h("tr", S.clean ? h("th", { "aria-label": "Seleccionar" }) : null, ["Actual", "Rama", "Cambios", "Frente a la base", "Último commit", "Ruta"].map((t) => h("th", t)))),
          h("tbody", rows.map((w) => h("tr" + (w.cur ? ".cur" : ""),
            S.clean ? h("td", h("input", { type: "checkbox", disabled: w.cur, checked: S.sel.has(w.path), "aria-label": w.cur ? "El worktree actual no se puede retirar" : "Retirar " + w.branch,
              onchange: (e) => { e.target.checked ? S.sel.add(w.path) : S.sel.delete(w.path); paint(); } })) : null,
            h("td", { "aria-label": w.cur ? "Actual" : "" }, w.cur ? "◆" : ""), h("td.br", w.branch), h("td", h("div.wt-cs", changeChips(w.changes))), h("td.mono", w.ahead), h("td.mono", w.last), h("td.mono.pth", w.path)))))),
        h("ul.wt-leg", { "aria-label": "Leyenda" }, LEGEND.map(([s, t, c]) => h("li", h("span.wt-c" + (c ? "." + c : ""), s), t))));
    }
    function toolbar() {
      const n = S.sel.size, rows = NET.chatData.worktrees(id), removable = rows.some((w) => !w.cur);
      return h("div.acts.cd-acts",
        h("button", { onclick: load, title: "Releer (r)" }, "Releer ", h("kbd", "r")),
        S.clean
          ? [h("button", { onclick: () => { S.clean = false; S.sel.clear(); paint(); } }, "Cancelar limpieza"), h("button.no", { disabled: !n, onclick: retire }, "Retirar " + n)]
          : h("button", { disabled: S.st !== "ok" || !removable, title: removable ? "" : "No hay worktrees que retirar", onclick: () => { S.clean = true; paint(); } }, "Limpiar worktrees"),
        h("button", { onclick: api.close, autofocus: true }, "Cerrar"));
    }
    root.addEventListener("keydown", (e) => { if (e.key.toLowerCase() === "r" && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); load(); } });
    root.append(h("h2", "Worktrees del proyecto"), h("p", "Árboles de trabajo del proyecto activo y sus cambios recientes."), main, foot);
    load();
    return root;
  });

  /* ---------- comandos, teclas y estados ---------- */
  const needSession = (fn) => () => { if (NET.sessions.isEmpty() || !NET.sessions.current()) { NET.toast("Sin sesión activa.", { kind: "warn" }); return; } fn(); };
  const openSwarm = needSession(() => NET.open("swarm", { sid: NET.state.session }));
  const openWt = needSession(() => NET.open("worktrees", { id: NET.state.session }));
  NET.cmd({ id: "swarm.open", title: "Abrir el historial del swarm", group: "Chat", keys: "F12", run: openSwarm });
  NET.cmd({ id: "worktrees.open", title: "Abrir los worktrees", group: "Chat", keys: "Alt+W", run: openWt });

  document.addEventListener("keydown", (e) => {
    if (modalOpen()) return;
    if (e.key === "F12" && !e.ctrlKey && !e.altKey && !e.shiftKey) { e.preventDefault(); openSwarm(); }
    else if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "w") { e.preventDefault(); openWt(); }
  });

  const G = "Chat · Diálogos";
  NET.demo(G, "Swarm con rondas y Gantt", () => NET.open("swarm", { sid: "s2" }));
  NET.demo(G, "Swarm sin subagentes", () => NET.open("swarm", { sid: "s3" }));
  NET.demo(G, "Inspector de daemon (en vivo)", () => NET.open("agent", { id: "RV", sid: "s2" }));
  NET.demo(G, "Inspector de daemon fallido", () => NET.open("agent", { id: "AN", sid: "s2" }));
  NET.demo(G, "Inspector sin eventos", () => NET.open("agent", { id: "CN", sid: "s2", empty: true }));
  NET.demo(G, "Worktrees", () => NET.open("worktrees", { id: NET.state.session }));
  NET.demo(G, "Worktrees: error + Reintentar", () => { F.wtErr = F.wtOnce = true; NET.open("worktrees", { id: NET.state.session }); });
  NET.demo(G, "Worktrees: restaurar los retirados", () => { GONE.clear(); if (NET.side) NET.side.refresh(); NET.toast("Worktrees restaurados", { kind: "info" }); });
  NET.demo(G, "Exportar conversación", () => NET.open("export", { id: NET.state.session }));
  NET.demo(G, "Exportar: error de escritura", () => { F.exportErr = true; NET.open("export", { id: NET.state.session }); });
  NET.demo(G, "Exportar: restablecer", () => { F.exportErr = false; NET.toast("Exportar vuelve a funcionar", { kind: "info" }); });
  NET.demo(G, "Denegar con motivo", () => NET.open("deny", { id: NET.state.session }));
})();
