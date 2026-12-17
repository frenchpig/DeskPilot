/* Vista Uso (RAM): consumo de la cuenta por agente. Datos simulados desde NET.D.usage + extras locales. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const AGENTS = [["claude", "Claude"], ["codex", "Codex"], ["cursor", "Cursor"]];
  const SEGS = 25;
  const U = JSON.parse(JSON.stringify(NET.D.usage));
  /* extras locales: reinicio de ventana, ficha de contexto y series desde que se abrió la app */
  const series = (from, to, seed) => Array.from({ length: 24 }, (_, i) => Math.max(0, Math.min(100, Math.round(from + (to - from) * (i / 23) + Math.sin(i * 1.7 + seed) * 3))));
  const EX = {
    claude: { fiveReset: "en 2 h 14 min", weekReset: "el jueves a las 09:00", tokens: "124k de 200k", reset: false, s5: series(30, 62, 1), sw: series(36, 41, 2) },
    codex: { fiveReset: "en 4 h 51 min", weekReset: "el viernes a las 18:00", tokens: "68k de 200k", reset: true, s5: series(70, 18, 3), sw: series(60, 66, 4) },
    cursor: { fiveReset: "", weekReset: "", tokens: "24k de 200k", reset: false, s5: [], sw: [] },
  };
  const S = { mode: "ok", read: 12, errAgent: null, noPrev: false, tick: null };

  /** Tono de un segmento según su posición en la escala (umbrales 70 y 85). */
  const tone = (i) => { const p = ((i + 1) / SEGS) * 100; return p > 85 ? "crit" : p > 70 ? "hot" : "on"; };

  /** Gauge segmentado estilo RAM. o: {pace, marks} */
  function Gauge(label, pct, o = {}) {
    const on = Math.round((pct / 100) * SEGS);
    const segs = h("div.us-segs", { role: "meter", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct) },
      Array.from({ length: SEGS }, (_, i) => h("i", { class: i < on ? tone(i) : "" })),
      o.pace != null ? h("b.us-pace", { style: "left:" + o.pace + "%", title: "Ritmo esperado " + o.pace + " %" }) : null,
      (o.marks || []).map(([p]) => h("u.us-mark", { style: "left:" + p + "%" })));
    return h("div.us-g", segs,
      o.marks ? h("div.us-mk", o.marks.map(([p, t]) => h("span", { style: "left:" + p + "%" }, t))) : null);
  }

  /** Línea de tendencia desde que se abrió la app. */
  function Spark(data, label) {
    const W = 120, H = 28, NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("class", "us-spark");
    svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Tendencia " + label + " desde que abriste la app");
    const pts = data.map((v, i) => (i * W) / (data.length - 1) + "," + (H - 2 - (v / 100) * (H - 4))).join(" ");
    const pl = document.createElementNS(NS, "polyline");
    pl.setAttribute("points", pts); pl.setAttribute("fill", "none"); svg.append(pl);
    return svg;
  }

  function WindowRow(name, pct, pace, reset, data, extra) {
    const over = pct > pace;
    return h("div.us-row",
      h("div.us-top", h("span.cap", name), h("strong.us-n", pct + " %"),
        h("span.chip" + (over ? ".warn" : ".ok"), over ? "Sobre el ritmo" : "Dentro del ritmo"), extra),
      h("div.us-mid", Gauge(name + " de " + (name === "5 h" ? "ventana de cinco horas" : "semana"), pct, { pace }), Spark(data, name)),
      h("div.us-sub", "Se reinicia " + reset + " · ritmo " + pace + " %"));
  }

  function ContextRow(ex, pct) {
    const lvl = pct >= 85 ? ["err", "Relevo armado"] : pct >= 70 ? ["warn", "Contexto alto"] : ["ok", "Contexto holgado"];
    return h("div.us-row",
      h("div.us-top", h("span.cap", "Contexto"), h("strong.us-n", pct + " %"), h("span.chip." + lvl[0], lvl[1])),
      h("div.us-mid", Gauge("Contexto de la sesión", pct, { marks: [[70, "70 aviso"], [85, "85 relevo"]] })),
      h("div.us-sub", ex.tokens + " tokens en la sesión activa"));
  }

  function AgentCard(id, name) {
    const u = U[id], ex = EX[id];
    const failed = S.errAgent === id || (S.errAgent === "all");
    const hasWin = u.five != null && u.week != null;
    const body = [];
    if (failed && S.noPrev) {
      body.push(h("div.us-err", { role: "alert" }, h("b", "No se pudo leer el uso de " + name + "."), h("span", "Tiempo de espera agotado al consultar el CLI. Todavía no hay una lectura anterior."),
        h("button.btn", { onclick: () => load(0) }, "Reintentar")));
      return h("section.pane.us-card", { "aria-label": name }, CardHead(id, name, "err"), body);
    }
    if (failed) body.push(h("div.us-err", { role: "alert" }, h("b", "No se pudo actualizar el uso de " + name + "."), h("span", "Se muestra la última lectura (hace 4 min)."), h("button.btn", { onclick: () => load(0) }, "Reintentar")));
    if (hasWin) {
      body.push(WindowRow("5 h", u.five, u.pace, ex.fiveReset, ex.s5, ex.reset ? h("span.chip.cy", "Se reinició") : null));
      body.push(WindowRow("Semana", u.week, Math.round(u.pace * 0.8), ex.weekReset, ex.sw, u.week >= 80 ? h("span.chip.err", "Cerca del límite") : null));
    } else {
      body.push(h("div.us-nodata", h("span.cap", "Ventanas 5 h y semana"), h("p", "Sin datos de ventana en el CLI"), h("small", "Este agente solo informa el contexto de la sesión.")));
    }
    body.push(ContextRow(ex, u.ctx));
    return h("section.pane.us-card" + (failed ? ".stale" : ""), { "aria-label": name }, CardHead(id, name, failed ? "err" : hasWin ? "ok" : "warn"), body);
  }

  function CardHead(id, name, st) {
    const label = st === "err" ? "Error" : st === "warn" ? "Parcial" : "Al día";
    return h("header.us-ch", h("span.us-mk-a." + id, name[0]), h("h3", name), h("span.chip." + st, label));
  }

  function Skeleton() {
    return AGENTS.map(([id, n]) => h("section.pane.us-card", { "aria-busy": "true", "aria-label": n + " cargando" }, h("header.us-ch", h("h3", n)),
      h("div.skel", { style: "width:40%" }), h("div.skel", { style: "height:22px" }), h("div.skel", { style: "width:70%" }), h("div.skel", { style: "height:22px" }), h("div.skel", { style: "width:55%" })));
  }

  function load(ms) {
    S.mode = "loading"; S.errAgent = null; S.noPrev = false;
    render();
    setTimeout(() => { S.mode = "ok"; S.read = 0; render(); }, ms || 700);
  }

  let root = null;
  function render() {
    if (!root || !root.isConnected) return;
    clear(root);
    const weekMax = Math.max(...Object.values(U).map((u) => u.week || 0));
    const warn = weekMax >= 80;
    const head = h("div.pg-h", h("h2", "Uso de la cuenta"), h("small", "RAM // límites por agente"),
      h("span.us-last", { "aria-live": "polite" }, S.mode === "loading" ? "Leyendo…" : "Última lectura hace " + S.read + " s"),
      h("button.btn", { onclick: () => load(600), disabled: S.mode === "loading" }, "Actualizar"));
    root.append(h("div.us", head,
      warn && S.mode !== "loading" ? h("div.us-warn", { role: "status" }, h("b", "Semana " + weekMax + " %"), "Aviso de límite semanal: queda poco margen hasta el reinicio de la ventana.") : null,
      h("div.us-grid", S.mode === "loading" ? Skeleton() : AGENTS.map(([id, n]) => AgentCard(id, n)))));
  }

  NET.view("usage", {
    title: "Uso",
    mount(el) {
      root = el; S.mode = S.mode === "loading" ? "ok" : S.mode;
      render();
      clearInterval(S.tick);
      S.tick = setInterval(() => {
        if (!root.isConnected) { clearInterval(S.tick); return; }
        if (S.mode !== "ok") return;
        S.read += 1;
        const l = root.querySelector(".us-last"); if (l) l.textContent = "Última lectura hace " + S.read + " s";
      }, 1000);
    },
  });

  const show = (fn) => () => { NET.go("usage"); fn(); render(); };
  NET.demo("Uso", "Cargando (esqueleto)", () => { NET.go("usage"); S.mode = "loading"; render(); });
  NET.demo("Uso", "Error con última lectura", show(() => { S.mode = "ok"; S.errAgent = "codex"; S.noPrev = false; }));
  NET.demo("Uso", "Error sin lectura previa", show(() => { S.mode = "ok"; S.errAgent = "all"; S.noPrev = true; }));
  NET.demo("Uso", "Semana al 92 % (aviso)", show(() => { S.mode = "ok"; S.errAgent = null; U.claude.week = 92; }));
  NET.demo("Uso", "Restablecer datos", show(() => { S.mode = "ok"; S.errAgent = null; S.noPrev = false; U.claude.week = NET.D.usage.claude.week; }));
  NET.cmd({ id: "usage.refresh", title: "Actualizar uso de la cuenta", group: "Uso", run: () => { NET.go("usage"); load(600); } });
})();
