/* Panel lateral del chat (NET): pestañas Ahora / Cambios / Historial con cajas plan, activity, flows, swarm,
   diff, worktrees, code e history. Se monta dentro del `.cv` del chat; <1100 px colapsa a cajón. Dueño de NET.side. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const D = NET.D;
  const WIDE = 1100;
  const TABS = [["ahora", "Ahora"], ["cambios", "Cambios"], ["historial", "Historial"]];
  const BOX_KEYS = ["plan", "activity", "flows", "swarm", "diff", "worktrees", "code", "history"];
  const FILTERS = [["origen", "Origen"], ["preg", "Preguntado"], ["dicho", "Dicho"], ["resumen", "Resumen"], ["log", "Log"]];
  const TICK_MS = 3000;
  const SERIES_LEN = 12;

  const S = { host: null, body: null, on: innerWidth >= WIDE, tab: "ahora", panel: null, force: {}, fold: new Set(), seen: {},
    filt: new Set(), recap: {}, files: new Set(), extra: {}, series: {}, oneWt: false, el: {} };

  /* ---------- datos simulados por sesión ---------- */
  const PLANS = {
    s1: { title: "Rotación de claves", file: "~/.claude/plans/rotacion-claves.md", phases: [
      { n: "Fase 1 · KeySet", steps: [["Crear KeySet con rotación y caché", "done"], ["Exigir kid en la cabecera", "done"]] },
      { n: "Fase 2 · Migración", steps: [["Migrar los 3 puntos de llamada", "cur"], ["Tests de rotación y de kid ausente", "todo"], ["Compilar y correr cargo test auth", "todo"]] }] },
    s2: { title: "Dividir auth en token y session", file: "~/.codex/plans/dividir-auth.md", phases: [
      { n: "Fase 1 · Separar", steps: [["Mover emisión y validación a token.rs", "cur"], ["Crear session.rs", "todo"]] },
      { n: "Fase 2 · Tests", steps: [["Migrar los tests", "todo"]] }] },
  };
  const FLOWS = {
    s1: [{ name: "verificar-release", st: "done", at: 3, of: 3 }, { name: "auditoría-deps", st: "work", at: 2, of: 4 }],
    s2: [{ name: "lint-y-formato", st: "work", at: 1, of: 3 }],
    s5: [{ name: "pipeline-ci", st: "err", at: 2, of: 5 }],
  };
  const SERIES = { s1: [2, 3, 1, 0, 4, 5, 2, 1, 0, 3, 6, 4], s2: [1, 2, 2, 4, 3, 5, 6, 4, 5, 7, 6, 8], s3: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], s4: [3, 2, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0], s5: [4, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const KIND = { Read: "Lectura", Grep: "Lectura", Edit: "Edición", Write: "Edición", Bash: "Comando", Spawn: "Subagente" };
  const EXTRA_LINES = [["@", "@@ src/auth/keyset.rs @@"], ["+", "pub struct KeySet { keys: HashMap<String, DecodingKey> }"], ["+", "impl KeySet { pub fn get(&self, kid: &str) -> Result<&DecodingKey> { … } }"]];

  /* ---------- utilidades ---------- */
  const NS = "http://www.w3.org/2000/svg";
  function sv(tag, attrs, kids) {
    const el = document.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
    (kids || []).forEach((k) => el.append(k));
    return el;
  }
  const sid = () => NET.state.session;
  const stOf = (id) => NET.chat && NET.chat.st(id);
  const hm = (i) => "14:" + String(2 + i * 2).padStart(2, "0");
  const isLive = () => !!(S.host && S.host.isConnected && NET.state.view === "chat");
  const cv = () => (S.host ? S.host.closest(".cv") : null);
  const drawer = () => innerWidth < WIDE;
  const modalOpen = () => !!document.querySelector("#dlg-host .dlg-wrap") || !document.querySelector("#palette").hidden;

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => NET.toast("Copiado al portapapeles", { kind: "ok" }), () => NET.toast("No se pudo copiar: el navegador lo bloqueó", { kind: "warn" }));
    else NET.toast("No se pudo copiar en este entorno", { kind: "warn" });
  }

  /* ---------- derivación de datos desde el estado del chat ---------- */
  function tools(id) {
    const st = stOf(id), out = [];
    if (st) st.msgs.forEach((m) => { if (m.t === "tool") out.push(m); else if (m.t === "steps") out.push(...m.items); });
    return out;
  }
  function diffCount(lines) { return [lines.filter(([s]) => s === "+").length, lines.filter(([s]) => s === "-").length]; }
  function diffs(id) {
    const map = new Map(), st = stOf(id);
    const add = (path, lines, pending) => {
      const [a, d] = diffCount(lines), cur = map.get(path) || { path, add: 0, del: 0, lines: [], pending: false };
      cur.add += a; cur.del += d; cur.lines = cur.lines.concat(lines); cur.pending = cur.pending || !!pending;
      map.set(path, cur);
    };
    tools(id).forEach((m) => { if (m.detail && m.detail.diff) add(m.arg, m.detail.diff, false); });
    if (st) st.pend.forEach((p) => { if (p.kind === "diff") add(p.path, p.diff, true); });
    for (let i = 0; i < (S.extra[id] || 0); i++) add("src/auth/keyset" + (i ? "_" + (i + 1) : "") + ".rs", EXTRA_LINES, false);
    return [...map.values()];
  }
  function codeBlocks(id) {
    const st = stOf(id), out = [];
    if (st) st.msgs.forEach((m) => { if (m.t === "asst" && m.text) m.text.split("```").forEach((p, i) => { if (i % 2) out.push({ label: (p.split("\n")[0] || "código").trim() || "código", text: p.slice(p.indexOf("\n") + 1).replace(/\n$/, "") }); }); });
    if (out.length) return out;
    return diffs(id).filter((f) => f.add).map((f) => ({ label: f.path, text: f.lines.filter(([s]) => s === "+").map(([, l]) => l).join("\n") }));
  }
  function activity(id) {
    const counts = {}, files = {};
    tools(id).forEach((m) => {
      const k = KIND[m.name] || m.name;
      counts[k] = (counts[k] || 0) + 1;
      if (/^(Edit|Write|Read)$/.test(m.name) && m.arg) files[m.arg] = (files[m.arg] || 0) + 1;
    });
    const ds = diffs(id), add = ds.reduce((n, f) => n + f.add, 0), del = ds.reduce((n, f) => n + f.del, 0);
    const top = Object.entries(files).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return { counts, add, del, top, total: Object.values(counts).reduce((n, v) => n + v, 0) };
  }
  function history(id) {
    const s = NET.sessions.get(id), st = stOf(id), p = D.projects.find((x) => x.id === s.project) || {}, out = [];
    out.push({ k: "origen", t: "14:00", txt: "Sesión abierta en " + s.project + " · rama " + (p.branch || "main") + " · agente " + s.agent });
    if (s.relay || (st && st.relay)) out.push({ k: "origen", t: "14:01", txt: "Relevo preparado: el contexto se resumió para continuar en una sesión nueva." });
    if (st) st.msgs.forEach((m, i) => {
      if (m.t === "user") out.push({ k: "preg", t: hm(i + 1), txt: m.text.replace(/`/g, "") });
      else if (m.t === "asst" && m.text) out.push({ k: "dicho", t: hm(i + 1), txt: m.text.split("\n")[0].replace(/`/g, "") });
    });
    return out;
  }
  function logLines(id) {
    const st = stOf(id), out = [];
    if (!st) return out;
    st.msgs.forEach((m, i) => {
      if (m.t === "tool") out.push(hm(i + 1) + "  tool  " + m.name + " " + (m.arg || "") + "  " + (m.st === "run" ? "en curso" : m.st) + (m.dur ? " · " + m.dur : ""));
      else if (m.t === "steps") m.items.forEach((x) => out.push(hm(i + 1) + "  tool  " + x.name + " " + x.arg + "  " + x.st + " · " + x.dur));
      else if (m.t === "err") out.push(hm(i + 1) + "  err   " + m.text);
    });
    st.pend.forEach((p) => out.push("14:" + String(30).padStart(2, "0") + "  ice   permiso pendiente · " + p.tool));
    return out;
  }
  function recapText(id) {
    if (S.recap[id]) return S.recap[id].text;
    const a = activity(id), n = diffs(id).length;
    return a.total ? "Resumen: " + a.total + " herramientas usadas, " + n + " archivo" + (n === 1 ? "" : "s") + " con cambios (+" + a.add + " −" + a.del + ")." : "Resumen: todavía no hay actividad que resumir.";
  }
  function series(id) { return S.series[id] || (S.series[id] = (SERIES[id] || new Array(SERIES_LEN).fill(0)).slice()); }

  /** Firma de cada pestaña para el indicador «con actividad». */
  function signature(id, tab) {
    const st = stOf(id);
    if (!st) return "";
    if (tab === "ahora") return [st.busy ? 1 : 0, NET.chatData.live(id).length, st.pend.length, st.queue.length].join(",");
    if (tab === "cambios") return diffs(id).map((f) => f.path + f.add + f.del).join("|");
    return String(st.msgs.length) + "/" + (S.extra[id] || 0);
  }
  function hasActivity(id, tab) {
    const st = stOf(id);
    if (!st) return false;
    if (tab === "ahora") return st.busy || NET.chatData.live(id).length > 0 || st.pend.length > 0;
    if (tab === "cambios") return diffs(id).length > 0;
    return false;
  }
  const seenKey = (id, tab) => id + "|" + tab;
  function markSeen(id, tab) { S.seen[seenKey(id, tab)] = signature(id, tab); }
  function tabFlag(id, tab) {
    if (tab === S.tab) return false;
    const seen = S.seen[seenKey(id, tab)];
    return seen === undefined ? hasActivity(id, tab) : seen !== signature(id, tab) && (hasActivity(id, tab) || tab === "historial");
  }

  /* ---------- cajas ---------- */
  function box(key, title, o, fn) {
    const id = sid(), folded = S.fold.has(key), f = S.force[key];
    const body = h("div.sb-b");
    if (!folded) {
      if (f === "load") body.append(h("div.skel"), h("div.skel"), h("div.skel"));
      else if (f === "err") body.append(h("p.sb-err", { role: "alert" }, "No se pudo leer «" + title + "»."), h("button.btn", { onclick: () => { delete S.force[key]; redo(key); } }, "Reintentar"));
      else {
        const c = f === "empty" ? null : fn(id);
        body.append(c || h("p.sb-empty", o.empty));
      }
    }
    const el = h("section.sbox" + (folded ? ".fold" : ""), { "aria-label": title, "data-box": key },
      h("header.sb-h", h("h3", h("button.sb-t", { "aria-expanded": String(!folded), "data-fk": "fold-" + key, onclick: () => { folded ? S.fold.delete(key) : S.fold.add(key); redo(key); } },
        h("i", { "aria-hidden": "true" }, folded ? "▸" : "▾"), title)),
      o.meta || null, o.kbd ? h("kbd", o.kbd) : null, o.act || null),
      folded ? null : body);
    S.el[key] = el;
    return el;
  }
  function redo(key) {
    const old = S.el[key];
    if (!old || !old.isConnected) { renderBody(); return; }
    const n = BUILD[key](sid());
    if (n) old.replaceWith(n); else old.remove();
    restoreFocus("fold-" + key);
  }

  function planBox() {
    const p = PLANS[sid()];
    const steps = p ? p.phases.flatMap((x) => x.steps) : [];
    const done = steps.filter((x) => x[1] === "done").length, pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
    return box("plan", "Plan", { kbd: "F8", empty: "Sin plan activo. Los planes guardados están en Biblioteca.",
      meta: p ? h("span.chip.cy", done + "/" + steps.length) : null,
      act: h("button.lnk", { onclick: () => NET.go("docs", "plans") }, "Planes") }, () => {
      if (!p) return null;
      const mark = { done: ["✓", "Hecho"], cur: ["◆", "En curso"], todo: ["○", "Pendiente"] };
      return h("div",
        h("p.sb-sub", p.title),
        h("div.bar", { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct), "aria-label": "Progreso del plan" }, h("i", { style: "width:" + pct + "%" })),
        p.phases.map((ph) => h("div.sb-ph", h("div.cap", ph.n), h("ol.sb-steps", ph.steps.map(([t, s]) => h("li." + s, h("span.mk", { role: "img", "aria-label": mark[s][1] }, mark[s][0]), t))))),
        h("p.sb-file", p.file));
    });
  }

  function spark(vals) {
    const W = 120, Hh = 30, max = Math.max(1, ...vals), n = vals.length - 1;
    const pts = vals.map((v, i) => [(i * W / n).toFixed(1), (Hh - 3 - (v / max) * (Hh - 8)).toFixed(1)]);
    const line = pts.map((p) => p.join(",")).join(" ");
    return sv("svg", { viewBox: "0 0 " + W + " " + Hh, preserveAspectRatio: "none", class: "sb-spark", role: "img", "aria-label": "Herramientas por intervalo en el último minuto: " + vals.join(", ") }, [
      sv("polygon", { points: "0," + Hh + " " + line + " " + W + "," + Hh, class: "sa" }), sv("polyline", { points: line, class: "sl" })]);
  }
  function activityBox() {
    return box("activity", "Actividad", { empty: "Sin actividad registrada todavía.", meta: h("span.dim.sb-sm", "último minuto") }, (id) => {
      const a = activity(id), vals = series(id);
      if (!a.total && !vals.some(Boolean)) return null;
      const maxTop = a.top.length ? a.top[0][1] : 1;
      return h("div", spark(vals),
        h("div.sb-chips", Object.entries(a.counts).map(([k, v]) => h("span.chip.cy", k + " " + v))),
        h("div.sb-delta", h("span.dim", "Δ código"), h("b.ok", "+" + a.add), h("b.err", "−" + a.del)),
        a.top.length ? h("div", h("div.cap", "Archivos más tocados"), h("ul.sb-top", a.top.map(([p, n]) => h("li", h("span.sb-p", p), h("span.bar", h("i", { style: "width:" + Math.round((n / maxTop) * 100) + "%" })), h("b", String(n)))))) : null);
    });
  }

  function flowsBox() {
    const list = FLOWS[sid()] || [];
    return box("flows", "Workflows", { empty: "Sin workflows en esta sesión.", meta: list.length ? h("span.chip.cy", String(list.length)) : null }, () => {
      if (!list.length) return null;
      const lab = { done: "Listo", work: "En curso", err: "Falló" }, cls = { done: "ok", work: "cy", err: "err" };
      return h("ul.sb-flows", list.map((f) => h("li", h("b", f.name), h("span.chip." + cls[f.st], lab[f.st]),
        h("span.bar" + (f.st === "err" ? ".hot" : ""), h("i", { style: "width:" + Math.round((f.at / f.of) * 100) + "%" })), h("small", "paso " + f.at + " de " + f.of))));
    });
  }

  function swarmBox() {
    const id = sid(), rs = NET.chatData.rounds(id), live = NET.chatData.live(id).length;
    return box("swarm", "Historial · rondas " + rs.length, { kbd: "F12", empty: "Sin subagentes en esta sesión.",
      meta: live ? h("span.chip.cy", live + " activos") : null,
      act: h("button.lnk", { onclick: () => NET.open("swarm", { sid: id }) }, "Abrir") }, () => {
      if (!rs.length) return null;
      return h("div.sb-gantt", rs.map((r) => h("div.sb-rd", h("div.cap", "Ronda " + r.n),
        r.daemons.map((d) => h("button.sb-gr." + d.st, { onclick: () => NET.open("agent", { id: d.id, sid: id }), "aria-label": d.name + ", " + d.task + ", " + ({ work: "en curso", done: "listo", err: "falló" })[d.st] },
          h("i", d.id), h("span.nm", d.name), h("span.tr", h("u", { style: "left:" + d.s + "%;width:" + Math.max(3, d.e - d.s) + "%" }))))))
        , h("p.sb-sm.dim", "Clic en un daemon para inspeccionar su actividad."));
    });
  }

  function diffBox() {
    const id = sid(), list = diffs(id);
    return box("diff", "Cambios", { empty: "Sin cambios en esta sesión.", meta: list.length ? h("span.chip", list.length + (list.length === 1 ? " archivo" : " archivos")) : null }, () => {
      if (!list.length) return null;
      return h("ul.sb-files", list.map((f) => {
        const open = S.files.has(f.path);
        return h("li", h("button.sb-f", { "aria-expanded": String(open), "data-fk": "file-" + f.path, onclick: () => { open ? S.files.delete(f.path) : S.files.add(f.path); redo("diff"); } },
          h("i", { "aria-hidden": "true" }, open ? "▾" : "▸"), h("span.sb-p", f.path), f.pending ? h("span.chip.warn", "pendiente") : null, h("b.ok", "+" + f.add), h("b.err", "−" + f.del)),
          open ? h("div.df", { role: "group", "aria-label": "Diff de " + f.path }, f.lines.map(([s, l]) => h("div.dl" + (s === "+" ? ".add" : s === "-" ? ".del" : s === "@" ? ".hk" : ""), h("i", s === " " ? "" : s), h("span", l)))) : null);
      }));
    });
  }

  function worktreesBox() {
    const id = sid(), list = NET.chatData.worktrees(id);
    if (list.length < 2 || S.oneWt) { delete S.el.worktrees; return null; }
    return box("worktrees", "Worktrees · " + list.length, { kbd: "Alt+W", empty: "Sin worktrees.", act: h("button.lnk", { onclick: () => NET.open("worktrees", { id }) }, "Abrir") }, () =>
      h("ul.sb-wt", list.map((w) => h("li" + (w.cur ? ".cur" : ""), h("span.mk", { role: "img", "aria-label": w.cur ? "Actual" : "Otro" }, w.cur ? "◆" : "○"),
        h("b", w.branch), h("span.chip", w.changes), h("small", w.ahead)))));
  }

  function codeBox() {
    return box("code", "Código", { empty: "Sin bloques de código en esta conversación." }, (id) => {
      const list = codeBlocks(id);
      if (!list.length) return null;
      return h("ul.sb-code", list.slice(0, 6).map((c, i) => h("li", h("div.sb-ch", h("span.chip.cy", c.label), h("button.lnk", { "aria-label": "Copiar el bloque " + (i + 1), onclick: () => copy(c.text) }, "Copiar")),
        h("pre.code", h("code", c.text.split("\n").slice(0, 6).join("\n"))))));
    });
  }

  function historyBox() {
    const id = sid(), on = (k) => !S.filt.size || S.filt.has(k);
    const filters = h("div.sb-filt", { role: "group", "aria-label": "Filtros del historial" }, FILTERS.map(([k, l]) =>
      h("button.chip" + (S.filt.has(k) ? ".acc" : ""), { "aria-pressed": String(S.filt.has(k)), "data-fk": "flt-" + k, onclick: () => { S.filt.has(k) ? S.filt.delete(k) : S.filt.add(k); redo("history"); } }, l)));
    return box("history", "Historial", { empty: "Sin historial todavía.", meta: h("span.sb-sm.dim", "origen · preguntado · dicho") }, () => {
      const items = history(id).filter((e) => on(e.k)), lbl = { origen: "Origen", preg: "Preguntado", dicho: "Dicho" };
      const rc = S.recap[id], showRecap = S.filt.has("resumen") || !S.filt.size, showLog = S.filt.has("log");
      const nodes = [filters];
      if (showRecap) nodes.push(h("div.sb-recap", h("div.sb-ch", h("span.cap", "Resumen"), h("button.btn", { disabled: rc && rc.load, onclick: () => regen(id) }, rc && rc.load ? "Generando…" : "Regenerar")),
        rc && rc.load ? h("div.skel") : h("p", recapText(id))));
      if (items.length) nodes.push(h("ul.sb-hist", items.map((e) => h("li." + e.k, h("time", e.t), h("span.chip", lbl[e.k]), h("span.tx", e.txt)))));
      if (showLog) {
        const lines = logLines(id);
        nodes.push(h("div.sb-log", { role: "log", "aria-label": "Registro de eventos", tabindex: "0" }, lines.length ? lines.map((l) => h("div", l)) : h("p.dim", "Sin eventos en el registro.")));
      }
      if (nodes.length === 1) nodes.push(h("p.sb-empty", "Nada que mostrar con estos filtros."));
      return h("div", nodes);
    });
  }
  function regen(id) {
    S.recap[id] = { load: true, text: "" };
    redo("history");
    setTimeout(() => {
      const a = activity(id);
      S.recap[id] = { load: false, text: "Resumen regenerado: " + a.total + " herramientas, +" + a.add + " −" + a.del + " líneas." };
      redo("history");
    }, 700);
  }

  const BUILD = { plan: planBox, activity: activityBox, flows: flowsBox, swarm: swarmBox, diff: diffBox, worktrees: worktreesBox, code: codeBox, history: historyBox };

  function order(tab) {
    if (tab === "cambios") return ["diff", "worktrees", "code"];
    if (tab === "historial") return ["history"];
    return NET.chatData.live(sid()).length ? ["swarm", "plan", "activity", "flows"] : ["plan", "activity", "flows", "swarm"];
  }

  /* ---------- pintado ---------- */
  function restoreFocus(fk) {
    if (!fk || !S.host) return;
    const t = S.host.querySelector('[data-fk="' + CSS.escape(fk) + '"]');
    if (t) t.focus({ preventScroll: true });
  }
  function focusKey() {
    const a = document.activeElement;
    return S.host && a && S.host.contains(a) ? a.dataset.fk || null : null;
  }

  function placeholder(text, retry) {
    return h("div.sp-state", h("p", text), retry ? h("button.btn", { onclick: retry }, "Reintentar") : null);
  }
  function renderBody() {
    if (!S.body) return;
    const top = S.body.scrollTop, fk = focusKey();
    clear(S.body);
    S.el = {};
    const empty = NET.sessions.isEmpty() || !NET.sessions.current();
    if (S.panel === "nosess" || empty) S.body.append(placeholder("Sin sesión activa."));
    else if (S.panel === "load") S.body.append(h("div.sp-skel", { "aria-busy": "true" }, h("div.skel"), h("div.skel"), h("div.skel"), h("div.skel"), h("div.skel")));
    else if (S.panel === "err") S.body.append(placeholder("No se pudo leer el panel lateral.", () => { S.panel = "load"; renderAll(); setTimeout(() => { S.panel = null; renderAll(); }, 600); }));
    else {
      markSeen(sid(), S.tab);
      order(S.tab).forEach((k) => { const n = BUILD[k](); if (n) S.body.append(n); });
    }
    S.body.scrollTop = top;
    restoreFocus(fk);
  }

  function renderTabs(list) {
    clear(list);
    const id = sid(), usable = !(S.panel || NET.sessions.isEmpty() || !NET.sessions.current());
    TABS.forEach(([k, l], i) => {
      const flag = usable && tabFlag(id, k);
      list.append(h("button#sp-t-" + k, { role: "tab", "aria-selected": String(k === S.tab), "aria-controls": "sp-body", tabindex: k === S.tab ? "0" : "-1", "data-fk": "tab-" + k,
        onclick: () => setTab(k), onkeydown: (e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          setTab(TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0], true);
        } }, l, flag ? h("i.sp-act", { "aria-hidden": "true" }) : null, flag ? h("span.sp-vh", " con actividad") : null));
    });
  }
  function setTab(k, focus) {
    S.tab = k;
    renderAll();
    if (focus) restoreFocus("tab-" + k);
  }

  function renderAll() {
    if (!S.host || !S.host.isConnected) return;
    const fk = focusKey(), top = S.body ? S.body.scrollTop : 0, tabChanged = !S.body || S.body.dataset.tab !== S.tab;
    clear(S.host);
    S.host.classList.add("sp");
    const id = sid();
    if (id && !S.seen[seenKey(id, "historial")]) { markSeen(id, "historial"); markSeen(id, "ahora"); }
    const list = h("div.sp-tabs", { role: "tablist", "aria-label": "Secciones del panel lateral" });
    S.body = h("div.sp-body#sp-body", { role: "tabpanel", "aria-labelledby": "sp-t-" + S.tab, "data-tab": S.tab, tabindex: "-1" });
    S.host.append(h("header.sp-h", h("h2", "Panel lateral"), h("button.sp-x", { "aria-label": "Cerrar el panel lateral", title: "Cerrar", onclick: () => toggle(false) }, "×")), list, S.body);
    renderBody();
    if (!tabChanged) S.body.scrollTop = top;
    renderTabs(list);
    restoreFocus(fk);
  }

  function apply() {
    const c = cv();
    if (c) { c.classList.toggle("side-off", !S.on); c.classList.toggle("side-open", S.on); }
    const b = document.querySelector("#tabs .tb-side");
    if (b) b.setAttribute("aria-pressed", String(S.on));
  }

  /* ---------- API pública ---------- */
  function toggle(force) {
    const next = force === undefined ? !S.on : !!force;
    if (next && cv() && cv().dataset.lay === "zen") { NET.toast("El panel lateral no se muestra en la disposición Zen (F3 cambia de disposición).", { kind: "info" }); return; }
    S.on = next;
    apply();
    if (S.on) { renderAll(); if (drawer()) restoreFocus("tab-" + S.tab); }
  }
  function show(tab) {
    if (tab && TABS.some(([k]) => k === tab)) S.tab = tab;
    S.on = true;
    apply();
    renderAll();
    if (drawer()) restoreFocus("tab-" + S.tab);
  }
  function scrollBy(dir) {
    if (!isLive() || !S.on || !S.body) return;
    S.body.scrollBy({ top: dir * S.body.clientHeight * 0.85, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  NET.side = {
    mount(host) { S.host = host; S.body = null; apply(); renderAll(); },
    refresh() { if (S.host && S.host.isConnected) renderAll(); },
    toggle, show, isOn: () => S.on, tab: () => S.tab,
    up: () => scrollBy(-1), down: () => scrollBy(1),
  };

  /* ---------- eventos globales ---------- */
  matchMedia("(min-width:" + WIDE + "px)").addEventListener("change", (e) => { S.on = e.matches; apply(); if (S.on) renderAll(); });
  NET.sessions.on(() => { if (isLive() && S.on) renderAll(); });

  document.addEventListener("keydown", (e) => {
    if (!isLive() || modalOpen()) return;
    if (e.altKey && e.key === "PageUp") { e.preventDefault(); scrollBy(-1); }
    else if (e.altKey && e.key === "PageDown") { e.preventDefault(); scrollBy(1); }
    else if (e.key === "Escape" && drawer() && S.on) toggle(false);
  });

  /* pulso del gráfico de actividad mientras la sesión trabaja */
  setInterval(() => {
    if (!isLive() || !S.on || S.panel) return;
    const id = sid(), st = stOf(id);
    if (!st || !st.busy) return;
    const v = series(id);
    v.push(2 + Math.floor(Math.random() * 6));
    while (v.length > SERIES_LEN) v.shift();
    if (S.tab === "ahora" && S.el.activity && S.el.activity.isConnected && !S.force.activity) redo("activity");
  }, TICK_MS);

  /* ---------- comandos y estados de demostración ---------- */
  const goChat = (fn) => () => { if (NET.state.view !== "chat") NET.go("chat"); fn(); };
  NET.cmd({ id: "side.toggle", title: "Mostrar u ocultar el panel lateral", group: "Panel lateral", run: goChat(() => toggle()) });
  NET.cmd({ id: "side.up", title: "Subir el panel lateral", group: "Panel lateral", keys: "Alt+RePág", run: () => scrollBy(-1) });
  NET.cmd({ id: "side.down", title: "Bajar el panel lateral", group: "Panel lateral", keys: "Alt+AvPág", run: () => scrollBy(1) });

  const G = "Panel lateral";
  const setForce = (v) => { BOX_KEYS.forEach((k) => { if (v) S.force[k] = v; else delete S.force[k]; }); };
  const demo = (label, fn) => NET.demo(G, label, goChat(() => { S.on = true; apply(); fn(); renderAll(); }));
  demo("Abrir el panel (Ahora)", () => { S.tab = "ahora"; S.panel = null; });
  demo("Pestaña Cambios", () => { S.tab = "cambios"; });
  demo("Pestaña Historial (filtros)", () => { S.tab = "historial"; S.filt.clear(); });
  demo("Historial: solo Log", () => { S.tab = "historial"; S.filt = new Set(["log"]); });
  demo("Sin sesión activa", () => { S.panel = "nosess"; });
  demo("Panel: esqueleto (cargando)", () => { S.panel = "load"; });
  demo("Panel: error + Reintentar", () => { S.panel = "err"; });
  demo("Cajas: cargando", () => { S.panel = null; setForce("load"); });
  demo("Cajas: error + Reintentar", () => { S.panel = null; setForce("err"); });
  demo("Cajas: vacías", () => { S.panel = null; setForce("empty"); });
  demo("Restablecer el panel", () => { S.panel = null; setForce(null); S.oneWt = false; S.filt.clear(); S.extra = {}; });
  demo("Un solo worktree (sin caja)", () => { S.oneWt = true; S.tab = "cambios"; });
  NET.demo(G, "Cambio nuevo (indicador «con actividad»)", goChat(() => { S.extra[sid()] = (S.extra[sid()] || 0) + 1; if (S.tab === "cambios") S.tab = "ahora"; S.on = true; apply(); renderAll(); }));
  NET.demo(G, "Cerrar el panel", goChat(() => toggle(false)));
})();
