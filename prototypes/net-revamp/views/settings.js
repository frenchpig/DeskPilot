/* Ajustes (DECK): configuración con todas las claves reales, Permisos e Instalación compartida.
   Estado en módulo (sobrevive al cambiar de vista); datos simulados. */
(function () {
  "use strict";
  const { h, clear } = NET;

  const CONFIG_PATH = "~/.config/agent-team-claude/config.toml";
  const KEY_FORMAT = "formato: ctrl+w · alt+pageup · f2 · shift+tab; las letras necesitan Ctrl o Alt; no se repiten";
  const MODES_HELP = "modos disponibles: el atajo de modo rota solo entre ellos y solo con ellos se arranca o se aprueba un plan";
  const RELAY_AT = "tokens de contexto desde los que el servicio releva la sesión sola: traspaso a una sesión nueva al cerrar un turno (0 = desactivado)";
  const RELAY_CHAIN = "relevos encadenados máximos desde la sesión original (0 = ninguno)";
  const CLAUDE_MODES = ["plan", "default", "acceptEdits", "auto", "dontAsk", "bypassPermissions"];
  const CODEX_MODES = ["untrusted", "on-request", "never"];
  const CURSOR_MODES = ["ask", "plan", "default", "force"];
  const SANDBOXES = ["read-only", "workspace-write", "danger-full-access"];
  const BOXES = ["header", "plan", "team", "worktrees", "diff", "code", "origin", "asked", "said", "flows", "swarm", "activity", "recap", "log"];
  const PRESETS = ["v1.0", "nordico", "ambar", "papel", "synthwave", "contraste"];
  const DANGER = { "claude.permission_mode": "bypassPermissions", "codex.permission_mode": "never", "codex.sandbox": "danger-full-access", "cursor.permission_mode": "force" };
  const DANGER_FLAGS = ["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--dangerously-bypass-approvals-and-sandbox", "--yolo", "--force", "-f", "--approve-mcps"];
  const SECTIONS = [["sessions", "Sesiones"], ["claude", "Claude"], ["codex", "Codex"], ["cursor", "Cursor"], ["ui", "Interfaz"], ["layout", "Panel"],
    ["theme", "Colores"], ["keys", "Atajos"], ["obsidian", "Obsidian"], ["permissions", "+ Permisos"], ["install", "+ Instalación"]];

  /* ---------- esquema (claves reales del catálogo) ---------- */
  const F = (section, key, type, def, help, o) => Object.assign({ section, key, type, def, help, sk: section + "." + key, now: true }, o || {});
  const NS = { now: false };
  const schema = [];
  const add = (...f) => schema.push(...f);
  add(
    F("sessions", "orchestrator", "bool", true, "activa la skill orquestador en sesiones normales de Claude, Codex y Cursor; Misiones conserva team-coordinator", NS),
    F("sessions", "silent_after_secs", "int", 300, "segundos sin señales de un agente ocupado para avisar «sin respuesta» (0 = sin aviso); solo informa, no cierra la sesión", { ...NS, range: [0, 86400], unit: "s" }),
    F("sessions", "hibernate_after_mins", "int", 20, "minutos ociosa tras los que una sesión se duerme: se cierra el proceso del agente y se reanuda al escribirle (0 = nunca)", { ...NS, range: [0, 10080], unit: "min" }),
    F("sessions", "relay_grace_secs", "int", 10, "segundos entre el aviso de relevo automático y el traspaso, para cancelarlo (0 = sin gracia)", { ...NS, range: [0, 3600], unit: "s" }),
    F("sessions", "relay_template", "text", "", "archivo con el texto que pide el traspaso al relevar una sesión; vacío = la plantilla incluida", NS),
    F("sessions", "relay_close_old", "bool", true, "al terminar un relevo, duerme la sesión vieja (reversible: escribirle la despierta); desactivado la deja viva e inactiva", NS),
    F("sessions", "relay_handoff_timeout_secs", "int", 600, "segundos máximos para que el agente redacte el traspaso antes de dar el relevo por fallido", { ...NS, range: [1, 86400], unit: "s" }),
    F("sessions", "relay_boot_timeout_secs", "int", 30, "segundos máximos para que la sesión nueva quede lista para recibir el traspaso", { ...NS, range: [1, 3600], unit: "s" }),
    F("sessions", "relay_send_retry_secs", "int", 30, "segundos máximos reintentando pedir el traspaso a un agente que aún no acepta mensajes", { ...NS, range: [1, 3600], unit: "s" }),
  );
  const agentCommon = (a, bin, cyc) => [
    F(a, "bin", "text", bin, "programa del agente que se lanza: nombre en el PATH o ruta", { ...NS, cmd: true }),
    F(a, "model_cycle", "list", cyc, "modelos por los que rota el atajo de modelo, en orden, separados por comas"),
    F(a, "extra_args", "list", [], "argumentos extra al lanzar el agente, separados por comas", NS),
  ];
  add(
    F("claude", "model", "text", "", "vacío = el predeterminado de claude; alias opus / sonnet / haiku o id completo", NS),
    F("claude", "permission_mode", "choice", "default", "modo con que arranca cada sesión nueva; solo entre los modos disponibles", { ...NS, choices: CLAUDE_MODES }),
    F("claude", "mode_cycle", "set", ["default", "acceptEdits", "plan", "auto"], MODES_HELP, { choices: CLAUDE_MODES }),
    F("claude", "plan_approve_mode", "choice", "auto", "modo al aprobar un plan con y/Enter; solo entre los modos disponibles", { choices: ["default", "acceptEdits", "auto"] }),
    F("claude", "plugin_dirs", "list", [], "rutas de plugins que cargan los claude hijos; vacío = ninguno", NS),
    F("claude", "plan_prompt", "bool", true, "pide a Claude publicar su plan por fases para la caja PLAN", NS),
    F("claude", "ship_text", "text", "ship it", "texto que envía el botón «ship it»"),
    F("claude", "max_sessions", "int", 12, "máximo de pestañas abiertas a la vez (1-99)", { range: [1, 99] }),
    F("claude", "context_window", "int", 1000000, "ventana inicial antes de que Claude informe la real (tokens)", { ...NS, range: [1000, 100000000], unit: "tok" }),
    ...agentCommon("claude", "claude", ["opus", "sonnet", "haiku"]),
    F("codex", "model", "text", "", "vacío = el de tu cuenta; p. ej. gpt-6-sol", NS),
    F("codex", "permission_mode", "choice", "on-request", "untrusted pide aprobación casi siempre · on-request cuando el modelo lo pide · never nunca", { ...NS, choices: CODEX_MODES }),
    F("codex", "mode_cycle", "set", CODEX_MODES.slice(), MODES_HELP, { choices: CODEX_MODES }),
    F("codex", "sandbox", "choice", "workspace-write", "qué puede tocar Codex: solo leer, escribir en el proyecto o todo", { ...NS, choices: SANDBOXES }),
    F("codex", "collaboration_mode", "choice", "default", "default ejecuta · plan investiga y propone; independiente de los permisos; /plan y /normal cambian la sesión", { ...NS, choices: ["default", "plan"] }),
    F("codex", "reasoning_effort", "text", "", "esfuerzo de razonamiento admitido por tu modelo; vacío conserva el de Codex", NS),
    F("codex", "plan_prompt", "bool", true, "pide publicar el plan por fases en un bloque ```plan``` (developer_instructions)", NS),
    F("codex", "relay_at_tokens", "int", 0, RELAY_AT, { range: [0, 100000000], unit: "tok" }),
    F("codex", "relay_max_chain", "int", 3, RELAY_CHAIN, { range: [0, 20] }),
    ...agentCommon("codex", "codex", []),
    F("cursor", "model", "text", "", "vacío = auto; lista con `cursor-agent models`", NS),
    F("cursor", "permission_mode", "choice", "plan", "ask solo lectura · plan planifica · default lo que diga cli-config.json · force ejecuta todo", { ...NS, choices: CURSOR_MODES }),
    F("cursor", "mode_cycle", "set", CURSOR_MODES.slice(), MODES_HELP, { choices: CURSOR_MODES }),
    F("cursor", "collaboration_mode", "choice", "default", "no aplica a Cursor", { choices: ["default", "plan"], hidden: true }),
    F("cursor", "reasoning_effort", "text", "", "no aplica a Cursor", { hidden: true }),
    F("cursor", "plan_prompt", "bool", true, "pide un bloque ```plan``` si CreatePlan no se usa; se aplica en todos los modos", NS),
    F("cursor", "sandbox", "choice", "workspace-write", "no aplica a Cursor", { choices: SANDBOXES, hidden: true }),
    F("cursor", "relay_at_tokens", "int", 0, RELAY_AT, { range: [0, 100000000], unit: "tok" }),
    F("cursor", "relay_max_chain", "int", 3, RELAY_CHAIN, { range: [0, 20] }),
    ...agentCommon("cursor", "cursor-agent", ["auto", "composer-2.5"]),
    F("ui", "busy_tick_ms", "int", 120, "milisegundos entre cuadros mientras se trabaja (50-1000)", { range: [50, 1000], unit: "ms" }),
    F("ui", "motion", "bool", true, "animaciones (robot, escritura); --no-motion las apaga en esta ejecución"),
    F("ui", "context_warn_pct", "float", 70, "% de contexto desde el que la barra pasa a ámbar (0-100)", { range: [0, 100], unit: "%" }),
    F("ui", "context_hot_pct", "float", 85, "% de contexto desde el que la barra pasa a rojo (0-100, no menor que context_warn_pct)", { range: [0, 100], unit: "%" }),
    F("ui", "chat_mode", "choice", "auto", "modo del chat: auto (el del tema), zen, marcos u original; cambia todas las pestañas", { choices: ["auto", "zen", "marcos", "original"] }),
    F("ui", "compact", "choice", "auto", "cabecera compacta: auto (con menos de 36 filas) · on siempre · off nunca", { choices: ["auto", "on", "off"] }),
    F("ui", "notify", "choice", "bell", "aviso cuando una pestaña de fondo termina o pide permiso: campana, notificación OSC 9 o nada", { choices: ["bell", "osc9", "off"] }),
    F("ui", "worktrees_secs", "int", 5, "segundos entre lecturas de los worktrees del proyecto activo (0 = no vigilar, máx. 600)", { range: [0, 600], unit: "s" }),
    F("layout", "side_width_pct", "int", 0, "ancho del panel lateral, 10-70 %; 0 = el del tema", { range: [10, 70], zero: true, unit: "%" }),
    F("layout", "modules", "set", [], "cajas del panel de arriba abajo (vacío = las del tema)", { choices: BOXES }),
    F("layout", "side", "choice", "right", "lado del panel del agente (info y respuestas): right o left; el tema no lo cambia", { choices: ["right", "left"] }),
    F("layout", "tabs", "choice", "auto", "barra de pestañas: auto (la del tema), top o bottom", { choices: ["auto", "top", "bottom"] }),
    F("layout", "frames", "choice", "auto", "contorno de cajas y chat: auto (el del tema), box, rule o bare", { choices: ["auto", "box", "rule", "bare"] }),
    F("layout", "tree", "choice", "auto", "árbol lateral de proyectos y sesiones: auto (con 2+ sesiones si cabe), show o hide; Alt+P lo alterna", { choices: ["auto", "show", "hide"] }),
    F("layout", "tree_width", "int", 28, "ancho del árbol lateral en columnas, 18-50", { range: [18, 50], unit: "col" }),
    F("theme", "preset", "choice", "v1.0", "tema de toda la app (colores, fondo, marcos, textos y chat); Alt+T lo cambia al vuelo", { choices: PRESETS }),
  );
  [["accent", "color principal"], ["dim", "color secundario"], ["warn", "color de avisos"], ["error", "color de errores"], ["info", "color informativo"],
    ["magenta", "color del modelo y detalles"], ["border", "bordes de las cajas; vacío = dim"], ["focus", "borde del panel con el foco; vacío = accent"],
    ["muted", "texto secundario (rutas, log); vacío = dim aclarado"], ["code_bg", "fondo de los bloques de código"], ["add_bg", "fondo de las líneas añadidas de un diff"],
    ["del_bg", "fondo de las líneas quitadas de un diff"]].forEach(([k, d]) => add(F("theme", k, "color", "", d + ", #rrggbb; vacío = el del tema")));
  const KEYS = [
    ["new_session", "f2", "abre una sesión nueva"], ["close_tab", "ctrl+w", "cierra la pestaña activa"], ["next_tab", "f6", "pasa a la pestaña siguiente"],
    ["prev_tab", "f5", "pasa a la pestaña anterior"], ["next_project", "shift+f6", "salta a la primera sesión del proyecto siguiente"],
    ["prev_project", "shift+f5", "salta a la primera sesión del proyecto anterior"], ["toggle_tree", "alt+p", "muestra u oculta el árbol lateral de proyectos y lo guarda"],
    ["chat_mode", "f3", "cambia el modo del chat (zen, marcos, original)"], ["theme", "alt+t", "pasa al siguiente tema y lo guarda"], ["quit", "f10", "sale de la app"],
    ["interrupt", "ctrl+c", "interrumpe el turno en marcha"], ["perm_allow", "alt+y", "permite la petición de permiso visible"], ["perm_deny", "alt+d", "deniega la petición de permiso visible"],
    ["perm_mode", "shift+tab", "pasa al siguiente modo disponible (mode_cycle)"], ["restart", "f4", "relanza el agente de una pestaña cuyo proceso terminó"],
    ["model", "f7", "pasa al siguiente modelo de model_cycle"], ["plans", "f8", "abre los planes guardados (~/.claude/plans y ~/.cursor/plans)"],
    ["docs", "f1", "abre la documentación del proyecto de la pestaña"], ["swarm", "f12", "abre el historial de rondas del swarm"],
    ["worktrees", "alt+w", "abre los worktrees del proyecto activo y sus cambios recientes"], ["paste_image", "alt+v", "adjunta la imagen del portapapeles"],
    ["copy_last", "alt+c", "copia la última respuesta al portapapeles"], ["search", "ctrl+f", "abre y cierra la búsqueda en el chat"],
    ["select_mode", "f9", "suelta el ratón para seleccionar texto con la terminal"], ["chat_up", "pageup", "sube el chat una página"], ["chat_down", "pagedown", "baja el chat una página"],
    ["panel_up", "alt+pageup", "sube el panel lateral"], ["panel_down", "alt+pagedown", "baja el panel lateral"], ["settings", "alt+s", "abre este panel CONFIG"],
    ["team_menu", "shift+f2", "abre la lista de equipos multi-proyecto (teams.toml)"], ["missions", "alt+m", "abre equipos y misiones del servicio local"],
    ["team_send", "ctrl+shift+enter", "envía el mensaje a todas las pestañas del equipo activo"], ["rename_session", "ctrl+r", "renombra la pestaña activa"],
  ];
  KEYS.forEach(([k, d, help]) => add(F("keys", k, "key", d, help)));
  add(
    F("keys", "goto_tab_modifier", "choice", "alt", "modificador que con un dígito 1-9 salta a esa pestaña: alt, ctrl o ctrl+alt", { choices: ["alt", "ctrl", "ctrl+alt"] }),
    F("obsidian", "vault", "text", "", "ruta absoluta de tu vault de Obsidian, donde la skill obsidian-docs documenta tus sistemas y tu operación; vacío = sin vault", { vault: true }),
    F("obsidian", "carpeta", "text", "Agent Team", "subcarpeta de la vault que gestiona la skill; el resto de la vault no se toca", { folder: true }),
  );
  const BY = Object.fromEntries(schema.map((f) => [f.sk, f]));
  const copy = (v) => (Array.isArray(v) ? v.slice() : v);
  const norm = (v) => (Array.isArray(v) ? JSON.stringify(v) : String(v));
  const labelOf = (f) => f.key;

  /* ---------- estado ---------- */
  const S = {
    section: "sessions", q: "", phase: "ready", external: false, cap: null,
    saved: Object.fromEntries(schema.map((f) => [f.sk, copy(f.def)])),
    cur: {}, err: {}, warn: {}, riskOk: false,
  };
  const EXTERNAL_PATCH = { "claude.model": "sonnet", "ui.busy_tick_ms": 200 };
  const resetCur = () => { schema.forEach((f) => (S.cur[f.sk] = copy(S.saved[f.sk]))); S.err = {}; S.warn = {}; };
  resetCur();
  const dirty = (f) => norm(S.cur[f.sk]) !== norm(S.saved[f.sk]);
  const dirtyIn = (sec) => schema.filter((f) => f.section === sec && dirty(f));
  const dirtyAll = () => schema.filter(dirty);
  const secOf = (id) => SECTIONS.find((s) => s[0] === id);

  /* ---------- validación ---------- */
  const KNOWN_DIRS = { "/home/wiwo/Obsidian/Vault": "vault", "/home/wiwo/Notas": "dir" };
  const NAMED = ["pageup", "pagedown", "home", "end", "up", "down", "left", "right", "enter", "tab", "space", "esc", "insert", "delete", "backspace"];
  /** Comprueba una combinación de teclas; devuelve el motivo del error o null. */
  function keyError(v) {
    if (!/^([a-z]+\+)*[a-z0-9]+$/.test(v)) return "formato no válido (p. ej. ctrl+w, alt+pageup, f2)";
    const parts = v.split("+"), key = parts.pop();
    if (parts.some((m) => !["ctrl", "alt", "shift"].includes(m))) return "modificadores: ctrl, alt o shift";
    const named = /^f([1-9]|1[0-2])$/.test(key) || NAMED.includes(key);
    if (!named && key.length !== 1) return "«" + key + "» no es una tecla";
    const strong = parts.includes("ctrl") || parts.includes("alt");
    if ((key.length === 1 || key === "enter") && !strong) return "una letra o Enter solos taparían el tecleo; usa Ctrl o Alt";
    if (key === "tab" && !parts.length) return "Tab solo no vale; usa un modificador (p. ej. shift+tab)";
    return null;
  }
  /** Valida un valor; devuelve {err, warn}. */
  function check(f, v) {
    const out = { err: null, warn: null };
    if (f.hidden) return out;
    if (f.type === "choice" && !f.choices.includes(v)) out.err = "opciones: " + f.choices.join(", ");
    else if (f.type === "int" || f.type === "float") {
      const n = Number(String(v).trim());
      const ok = String(v).trim() !== "" && Number.isFinite(n) && (f.type === "float" || Number.isInteger(n));
      const [lo, hi] = f.range || [-Infinity, Infinity];
      if (!ok || !((n >= lo && n <= hi) || (f.zero && n === 0))) out.err = "usa un número " + (f.type === "int" ? "entero " : "") + "entre " + lo + " y " + hi + (f.zero ? ", o 0 para el del tema" : "");
    } else if (f.type === "set") {
      const dup = v.find((x, i) => v.indexOf(x) !== i);
      if (dup) out.err = "«" + dup + "» está repetida";
      else if (f.key === "mode_cycle" && !v.length) out.err = "deja al menos un modo disponible";
    } else if (f.type === "color") {
      const t = String(v).trim();
      if (t && !/^#?[0-9a-fA-F]{6}$/.test(t)) out.err = "«" + t + "» no es un color: usa #rrggbb, p. ej. #00ff9c";
    } else if (f.type === "key") {
      out.err = keyError(String(v));
      if (!out.err) {
        const other = schema.find((g) => g.section === "keys" && g.type === "key" && g.sk !== f.sk && S.cur[g.sk] === v);
        if (other) out.err = "ya la usa «" + other.key + "»";
      }
    } else if (f.cmd) {
      if (!String(v).trim()) out.err = "indica el programa (nombre en el PATH o ruta)";
      else if (!/^(claude|codex|cursor-agent)$/.test(String(v).trim()) && !String(v).startsWith("/")) out.warn = "aviso: «" + v + "» no está en el PATH; la sesión fallará al lanzarse";
    } else if (f.vault) {
      const t = String(v).trim();
      if (t) {
        if (!t.startsWith("/")) out.err = "usa una ruta absoluta";
        else if (!KNOWN_DIRS[t]) out.err = "la carpeta no existe";
        else if (KNOWN_DIRS[t] !== "vault") out.warn = "aviso: la carpeta no parece una vault de Obsidian (falta .obsidian)";
      }
    } else if (f.folder) {
      const t = String(v).trim();
      if (!t) out.err = "indica una carpeta";
      else if (/[\\/]/.test(t) || t.includes("..")) out.err = "solo el nombre de la carpeta: sin rutas ni «..»";
    } else if (f.key === "plugin_dirs") {
      const bad = v.filter((p) => p && !KNOWN_DIRS[p] && !p.startsWith("~/")); if (bad.length) out.warn = "aviso: no existe " + bad.join(", ");
    }
    if (!out.err && f.sk === "ui.context_hot_pct" && Number(v) < Number(S.cur["ui.context_warn_pct"])) out.err = "no puede ser menor que context_warn_pct";
    return out;
  }
  function revalidate(f) {
    if (!dirty(f)) { delete S.err[f.sk]; delete S.warn[f.sk]; return; }
    const r = check(f, S.cur[f.sk]);
    r.err ? (S.err[f.sk] = r.err) : delete S.err[f.sk];
    r.warn ? (S.warn[f.sk] = r.warn) : delete S.warn[f.sk];
  }
  /** Ajustes cuyo valor nuevo quita protecciones del agente. */
  const risky = () => dirtyAll().filter((f) => DANGER[f.sk] === S.cur[f.sk] || (f.key === "extra_args" && S.cur[f.sk].some((a) => DANGER_FLAGS.includes(a.trim()))));

  /* ---------- guardar / descartar / recargar ---------- */
  let ui = {}; // referencias del DOM montado
  function commit() {
    const n = dirtyAll();
    const now = n.filter((f) => f.now).length;
    n.forEach((f) => (S.saved[f.sk] = copy(S.cur[f.sk])));
    S.external = false; S.err = {}; S.warn = {};
    NET.toast("Guardado en config.toml · " + n.length + (n.length === 1 ? " ajuste" : " ajustes") + (now ? " (" + now + " al momento)" : "") + (n.length - now ? " · " + (n.length - now) + " para las sesiones nuevas" : ""), { kind: "ok" });
    render();
  }
  function save() {
    schema.forEach((f) => dirty(f) && revalidate(f));
    const bad = Object.keys(S.err);
    if (bad.length) {
      S.section = BY[bad[0]].section; S.q = "";
      render();
      NET.toast("Hay " + bad.length + (bad.length === 1 ? " ajuste con error" : " ajustes con error") + ": corrígelos para guardar", { kind: "danger" });
      return;
    }
    const proceed = () => (S.external ? NET.open("cfg-conflict", { kind: "save" }) : commit());
    const r = risky();
    if (r.length) NET.open("cfg-risk", { items: r.map((f) => f.sk + " = " + (Array.isArray(S.cur[f.sk]) ? S.cur[f.sk].join(" ") : S.cur[f.sk])), onok: proceed });
    else proceed();
  }
  function discard() { resetCur(); render(); NET.toast("Cambios descartados", { kind: "info" }); }
  function reload(force) {
    if (!force && dirtyAll().length) {
      NET.open("confirm", { title: "Recargar desde el archivo", text: "Hay " + dirtyAll().length + " cambios sin guardar; recargar los descarta.", ok: "Recargar", danger: true, onok: () => reload(true) });
      return;
    }
    S.phase = "loading"; render();
    setTimeout(() => {
      if (S.external) Object.entries(EXTERNAL_PATCH).forEach(([k, v]) => (S.saved[k] = copy(v)));
      S.external = false; resetCur(); S.phase = "ready"; render();
      NET.toast("Configuración recargada de " + CONFIG_PATH, { kind: "ok" });
    }, 600);
  }
  function takeExternal() { Object.entries(EXTERNAL_PATCH).forEach(([k, v]) => (S.saved[k] = copy(v))); S.external = false; resetCur(); render(); NET.toast("Te quedas con el archivo nuevo", { kind: "info" }); }
  function restoreSection(sec) {
    const fs = schema.filter((f) => f.section === sec && !f.hidden);
    const run = () => { fs.forEach((f) => { S.cur[f.sk] = copy(f.def); revalidate(f); }); render(); };
    if (S.external) NET.open("cfg-conflict", { kind: "restore", onrestore: run }); else run();
  }

  /* ---------- controles ---------- */
  function setVal(f, v, refresh) {
    S.cur[f.sk] = v;
    revalidate(f);
    if (f.type === "key" || f.key === "context_warn_pct" || f.key === "context_hot_pct") schema.filter((g) => g.type === "key" || g.key.startsWith("context_")).forEach((g) => g !== f && dirty(g) && revalidate(g));
    refresh && refresh();
    marks();
  }
  function control(f, onchange) {
    const id = "cfg-" + f.sk.replace(".", "-");
    const dis = !!f.hidden;
    const v = S.cur[f.sk];
    const set = (x) => { setVal(f, x, onchange); };
    if (f.type === "bool") {
      const b = h("button.sw", { id, role: "switch", "aria-checked": String(!!v), disabled: dis, onclick: () => { set(!S.cur[f.sk]); b.setAttribute("aria-checked", String(S.cur[f.sk])); lab.textContent = S.cur[f.sk] ? "Activado" : "Desactivado"; } }, h("i"));
      const lab = h("span.sw-l", v ? "Activado" : "Desactivado");
      return h("div.ctl", b, lab);
    }
    if (f.type === "choice") {
      if (f.choices.length <= 4) {
        const g = h("div.seg", { role: "radiogroup", "aria-label": f.key }, f.choices.map((c) => h("button", { role: "radio", "aria-checked": String(c === v), disabled: dis, onclick: () => { set(c); g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x.textContent === c))); } }, c)));
        return h("div.ctl", g);
      }
      const sel = h("select.in", { id, disabled: dis, "aria-label": f.key, onchange: () => set(sel.value) }, f.choices.map((c) => h("option", { value: c, selected: c === v }, c)));
      return h("div.ctl", sel);
    }
    if (f.type === "set") {
      const wrap = h("div.sets", { role: "group", "aria-label": f.key });
      const paint = () => {
        clear(wrap);
        f.choices.forEach((c) => {
          const i = S.cur[f.sk].indexOf(c);
          wrap.append(h("button.sc", { "aria-pressed": String(i >= 0), onclick: () => { const a = S.cur[f.sk].slice(); i >= 0 ? a.splice(i, 1) : a.push(c); set(a); paint(); } }, i >= 0 ? h("b", String(i + 1)) : null, c));
        });
      };
      paint();
      return h("div.ctl", wrap);
    }
    if (f.type === "key") return keyControl(f, id, set);
    if (f.type === "color") {
      const hex = h("input.in", { id, value: v, placeholder: "tema", spellcheck: "false", maxlength: "7", "aria-label": f.key, oninput: () => { set(hex.value); sw.value = /^#[0-9a-f]{6}$/i.test(hex.value) ? hex.value : sw.value; paintPrev(); } });
      const sw = h("input", { type: "color", "aria-label": "Selector de " + f.key, value: /^#[0-9a-f]{6}$/i.test(v) ? v : "#00ff9c", oninput: () => { hex.value = sw.value; set(sw.value); paintPrev(); } });
      return h("div.ctl.col", sw, hex);
    }
    if (f.type === "list") {
      const inp = h("input.in", { id, disabled: dis, value: v.join(", "), placeholder: "separados por comas", spellcheck: "false", "aria-label": f.key, oninput: () => set(inp.value.split(",").map((x) => x.trim()).filter(Boolean)) });
      return h("div.ctl", inp);
    }
    const isNum = f.type === "int" || f.type === "float";
    const inp = h("input.in", { id, disabled: dis, value: String(v), spellcheck: "false", inputmode: isNum ? "decimal" : null, "aria-label": f.key, "aria-invalid": "false", oninput: () => set(inp.value) });
    return h("div.ctl", inp, f.unit ? h("span.unit", f.unit) : null);
  }
  function keyControl(f, id, set) {
    const b = h("button.keycap", { id, "aria-label": "Reasignar " + f.key + ", actual " + S.cur[f.sk], onclick: () => listen(b, f, set) }, h("kbd", S.cur[f.sk]));
    return h("div.ctl", b, h("span.unit", "clic y pulsa la tecla"));
  }
  /** Captura la siguiente combinación; Esc cancela. */
  function listen(btn, f, set) {
    if (S.cap) S.cap();
    const paint = () => { clear(btn); btn.append(h("kbd", S.cur[f.sk])); btn.classList.remove("on"); };
    btn.classList.add("on"); clear(btn); btn.append(h("span", "Pulsa la combinación… (Esc cancela)"));
    const done = () => { document.removeEventListener("keydown", on, true); S.cap = null; paint(); };
    const on = (e) => {
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === "Escape") { done(); return; }
      const names = { " ": "space", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", PageUp: "pageup", PageDown: "pagedown", Enter: "enter", Tab: "tab", Delete: "delete", Backspace: "backspace" };
      const k = names[e.key] || e.key.toLowerCase();
      set([e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", k].filter(Boolean).join("+"));
      done();
    };
    S.cap = done;
    document.addEventListener("keydown", on, true);
  }

  /* ---------- filas ---------- */
  const rowEls = new Map();
  function row(f) {
    const err = h("div.err-t", { role: "alert", hidden: true });
    const warn = h("div.warn-t", { hidden: true });
    const mod = h("span.modm", { hidden: true }, "● modificado");
    const reset = h("button.btn.mini", { title: "Restaurar el valor por defecto (" + norm(f.def) + ")", "aria-label": "Restaurar " + f.key + " por defecto", onclick: () => { S.cur[f.sk] = copy(f.def); revalidate(f); render(true); } }, "Por defecto");
    const ctl = control(f, () => {});
    const el = h("div.srow", { "data-k": f.sk, class: f.hidden ? "off" : "" },
      h("div.sl", h("label.sk", { for: "cfg-" + f.sk.replace(".", "-") }, labelOf(f)), mod,
        h("p", f.help),
        h("div.tags", h("span.chip" + (f.now ? ".cy" : ""), f.now ? "Se aplica al momento" : "Vale para las sesiones nuevas"), f.hidden ? h("span.chip.warn", "No aplica a este agente") : null, f.range ? h("span.chip", f.range[0] + "–" + f.range[1] + (f.zero ? " · 0 = tema" : "")) : null)),
      h("div.sr", ctl, reset, err, warn));
    rowEls.set(f.sk, { el, err, warn, mod, reset, f });
    paintRow(f);
    return el;
  }
  function paintRow(f) {
    const r = rowEls.get(f.sk); if (!r) return;
    const d = dirty(f);
    r.mod.hidden = !d; r.reset.hidden = norm(S.cur[f.sk]) === norm(f.def) || !!f.hidden;
    r.el.classList.toggle("mod", d);
    r.err.hidden = !S.err[f.sk]; r.err.textContent = S.err[f.sk] || "";
    r.warn.hidden = !S.warn[f.sk] || !!S.err[f.sk]; r.warn.textContent = S.warn[f.sk] || "";
    const inp = r.el.querySelector("input.in,select.in"); if (inp) inp.setAttribute("aria-invalid", String(!!S.err[f.sk]));
  }
  function marks() {
    rowEls.forEach((r) => paintRow(r.f));
    paintNav(); paintBar();
  }
  function paintNav() {
    if (!ui.nav) return;
    ui.nav.querySelectorAll("button[data-s]").forEach((b) => {
      const n = dirtyIn(b.dataset.s).length;
      b.querySelector(".nd").textContent = n ? n + " sin guardar" : "";
      b.querySelector(".nd").hidden = !n;
    });
  }
  function paintBar() {
    if (!ui.bar) return;
    const n = dirtyAll().length, e = Object.keys(S.err).length;
    ui.bar.hidden = S.section === "permissions" || S.section === "install" || S.phase !== "ready";
    ui.barTxt.textContent = n ? n + (n === 1 ? " cambio sin guardar" : " cambios sin guardar") + (e ? " · " + e + " con error" : "") : "Todo guardado";
    ui.barTxt.classList.toggle("e", !!e);
    ui.save.disabled = !n; ui.discard.disabled = !n;
  }

  /* ---------- colores: vista previa ---------- */
  const PAL = { "v1.0": { bg: "#04100a", fg: "#bff5d6", accent: "#00ff9c", dim: "#4c8a6e", warn: "#ffd24a", error: "#ff5470", info: "#4fd1ff", magenta: "#ff7ad9" },
    nordico: { bg: "#2e3440", fg: "#d8dee9", accent: "#88c0d0", dim: "#81a1c1", warn: "#ebcb8b", error: "#bf616a", info: "#8fbcbb", magenta: "#b48ead" },
    ambar: { bg: "#120a00", fg: "#ffcf80", accent: "#ffb000", dim: "#a06a00", warn: "#ffd27a", error: "#ff6a3d", info: "#ffc247", magenta: "#ff9a4d" },
    papel: { bg: "#f6efdc", fg: "#2b2a26", accent: "#1f5f8b", dim: "#8a8574", warn: "#a86a00", error: "#b3261e", info: "#2a7f8a", magenta: "#8a3d7a" },
    synthwave: { bg: "#1a1033", fg: "#f0e6ff", accent: "#ff3cac", dim: "#8a6fc9", warn: "#ffd166", error: "#ff4d6d", info: "#4cc9f0", magenta: "#c77dff" },
    contraste: { bg: "#000000", fg: "#ffffff", accent: "#ffee00", dim: "#c8c8c8", warn: "#ffaa00", error: "#ff4040", info: "#40d0ff", magenta: "#ff60ff" } };
  const hexRgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const mix = (a, b, t) => "#" + hexRgb(a).map((c, i) => Math.round(c + (hexRgb(b)[i] - c) * t).toString(16).padStart(2, "0")).join("");
  const okHex = (v) => /^#?[0-9a-fA-F]{6}$/.test(String(v).trim());
  const hx = (v) => "#" + String(v).trim().replace("#", "");
  function palette() {
    const p = PAL[S.cur["theme.preset"]] || PAL["v1.0"];
    const g = (k) => (okHex(S.cur["theme." + k]) ? hx(S.cur["theme." + k]) : null);
    const o = { ...p };
    ["accent", "dim", "warn", "error", "info", "magenta"].forEach((k) => (o[k] = g(k) || p[k]));
    o.border = g("border") || o.dim; o.focus = g("focus") || o.accent; o.muted = g("muted") || mix(o.dim, o.fg, 0.3);
    o.code_bg = g("code_bg") || mix(o.bg, o.accent, 0.12); o.add_bg = g("add_bg") || mix(o.bg, "#00ff66", 0.22); o.del_bg = g("del_bg") || mix(o.bg, "#ff3355", 0.22);
    return o;
  }
  let prevEl = null;
  function previewBox() {
    prevEl = h("div.cprev", { "aria-label": "Vista previa de los colores", role: "img" },
      h("div.cp-h", h("b", "claude"), h("span.muted", " ~/work/api-core · feat/auth"), h("span.info", "  ctx 62%")),
      h("div.cp-b", h("p", h("span.mag", "◆ opus-5.5 "), "Voy a cambiar el cálculo del token en ", h("span.code", "src/auth/token.rs"), "."),
        h("p.warn", "▲ aviso: la caducidad cambia a 15 min"), h("p.error", "✕ error: cargo test falló (2 pruebas)"),
        h("p.add", "+ let ttl = Duration::from_secs(900);"), h("p.del", "- let ttl = Duration::from_secs(3600);"),
        h("p.muted", "ruta secundaria · ~/work/api-core/src")));
    paintPrev();
    return prevEl;
  }
  function paintPrev() {
    if (!prevEl) return;
    const p = palette();
    Object.entries(p).forEach(([k, v]) => prevEl.style.setProperty("--p-" + k.replace("_", "-"), v));
  }

  /* ---------- permisos ---------- */
  const LIST_COPY = { allow: ["Permitir", "se ejecuta sin preguntar"], ask: ["Preguntar", "siempre pide confirmación"], deny: ["Denegar", "nunca se ejecuta"] };
  const SENS = ["Bash", "Shell", "Write", "Edit", "MultiEdit", "NotebookEdit", "Read", "WebFetch"];
  const TOOLS = ["Bash", "Read", "Edit", "Write", "WebFetch", "WebSearch", "Glob", "Grep", "NotebookEdit"];
  const P = {
    phase: "ready", filter: "", notice: null, list: "ask", scope: "user", tool: "", spec: "", ack: null, rm: null, projErr: null,
    scopes: [
      { id: "user", label: "Usuario (todos tus proyectos)", path: "~/.claude/settings.json", exists: true, editable: true, error: null, allow: ["Bash(git status:*)", "Bash(git diff:*)", "Read(~/work/**)", "WebSearch"], ask: ["Bash(git push:*)"], deny: ["Read(~/.ssh/**)", "Bash(rm -rf:*)"] },
      { id: "project", label: "Proyecto (compartido, api-core)", path: "~/work/api-core/.claude/settings.json", exists: true, editable: true, error: null, allow: ["Bash(npm test:*)", "Edit(src/**)"], ask: [], deny: ["WebFetch(domain:evil.example)"] },
      { id: "local", label: "Local (solo tú, api-core)", path: "~/work/api-core/.claude/settings.local.json", exists: false, editable: true, error: null, allow: [], ask: [], deny: [] },
    ],
  };
  const ruleOf = () => P.tool.trim() + (P.spec.trim() ? "(" + P.spec.trim() + ")" : "");
  function ruleError() {
    const t = P.tool.trim(), s = P.spec.trim();
    if (!t) return null;
    if (!/^[A-Za-z][\w*-]*$/.test(t)) return "«" + t + "» no es un nombre de herramienta (p. ej. Bash, Read, mcp__server__tool)";
    if (s.includes(")") || s.includes("(") && !s.endsWith(")")) return "el alcance no puede llevar paréntesis sueltos";
    const sc = P.scopes.find((x) => x.id === P.scope);
    if (sc && ["allow", "ask", "deny"].some((l) => sc[l].includes(ruleOf()))) return "esa regla ya existe en este ámbito";
    return null;
  }
  function broad() {
    if (P.list !== "allow") return null;
    const t = P.tool.trim(), s = P.spec.trim();
    if (!SENS.includes(t)) return null;
    if (s && !/^[*:./~\s*]+$/.test(s)) return null;
    return "«" + ruleOf() + "» permite usar " + t + " en cualquier caso sin preguntar.";
  }
  function addRule(rerender) {
    const err = ruleError(), r = ruleOf();
    if (!P.tool.trim() || err) return;
    const b = broad();
    if (b && P.ack !== r) { P.ack = r; rerender(); return; }
    const sc = P.scopes.find((x) => x.id === P.scope);
    sc[P.list].push(r); sc.exists = true;
    P.notice = { tone: "ok", text: "Regla añadida: " + LIST_COPY[P.list][0] + " " + r + " en " + sc.label + "." };
    P.tool = ""; P.spec = ""; P.ack = null;
    rerender();
  }
  function permissionsView(box) {
    const re = () => { clear(box); permissionsView(box); };
    box.append(h("header.perm-h", h("h3", "Permisos"),
      h("p", "Qué puede hacer cada agente sin preguntarte. Gana ", h("b", "Denegar"), " sobre ", h("b", "Preguntar"), " y este sobre ", h("b", "Permitir"), "; lo local del proyecto pesa más que lo compartido y que lo de usuario."),
      h("p", "Codex no usa listas de reglas: su política se ajusta con el modo de aprobación y el sandbox (sección Codex).")));
    if (P.notice) box.append(h("p.note." + P.notice.tone, { role: "status" }, P.notice.text));
    if (P.phase === "error") { box.append(h("p.note.danger", { role: "alert" }, "No se pudieron leer los permisos. El servicio no respondió a la lectura de settings.json."), h("button.btn", { onclick: () => { P.phase = "loading"; re(); setTimeout(() => { P.phase = "ready"; re(); }, 600); } }, "Reintentar")); return; }
    if (P.phase === "loading") { box.append(h("div", { "aria-label": "Cargando los permisos", role: "status" }, [1, 2, 3, 4, 5, 6].map(() => h("div.skel")))); return; }
    const editable = P.scopes.filter((s) => s.editable);
    if (!editable.some((s) => s.id === P.scope)) P.scope = editable[0] ? editable[0].id : "user";
    const target = P.scopes.find((s) => s.id === P.scope) || editable[0];
    if (target) {
      const tool = h("input.in", { value: P.tool, list: "perm-tools", placeholder: "Bash", autocomplete: "off", spellcheck: "false", oninput: () => { P.tool = tool.value; P.ack = null; paint(); } });
      const spec = h("input.in", { value: P.spec, placeholder: "git diff:*  ·  ~/.claude/**  ·  domain:example.com", autocomplete: "off", spellcheck: "false", oninput: () => { P.spec = spec.value; P.ack = null; paint(); } });
      const out = h("div.perm-out");
      const btn = h("button.btn.go", { type: "submit" });
      const paint = () => {
        clear(out);
        const e2 = ruleError(), b2 = broad(), r2 = ruleOf();
        if (P.tool.trim()) out.append(h("p.prev", LIST_COPY[P.list][0] + " ", h("code", r2), " en " + target.label + ": " + LIST_COPY[P.list][1] + "."));
        if (e2) out.append(h("p.note.danger", { role: "alert" }, e2));
        if (b2) out.append(h("p.note.warn", { role: "alert" }, "⚠ " + b2 + (P.ack === r2 ? " Pulsa otra vez para confirmarla." : "")));
        btn.textContent = b2 && P.ack === r2 ? "Añadir de todos modos" : "Añadir";
        btn.classList.toggle("no", !!(b2 && P.ack === r2));
        btn.disabled = !P.tool.trim() || !!e2;
      };
      box.append(h("form.pane.perm-new", { onsubmit: (e) => { e.preventDefault(); addRule(re); } },
        h("h4", "Nueva regla"),
        h("div.pn-grid",
          h("label.fld", "Dónde", h("select.in", { onchange: (e) => { P.scope = e.target.value; P.ack = null; re(); } }, editable.map((s) => h("option", { value: s.id, selected: s.id === P.scope }, s.label)))),
          h("fieldset.fld", h("legend", "Qué hace"), h("div.seg", { role: "radiogroup" }, Object.keys(LIST_COPY).map((l) => h("button", { type: "button", role: "radio", "aria-checked": String(P.list === l), onclick: () => { P.list = l; P.ack = null; re(); } }, LIST_COPY[l][0])))),
          h("label.fld", "Herramienta", tool, h("datalist#perm-tools", TOOLS.map((t) => h("option", { value: t })))),
          h("label.fld", h("span", "Alcance ", h("i", "(opcional)")), spec)),
        h("p.hint", "Sin alcance, la regla cubre toda la herramienta. En rutas, ", h("code", "~/"), " es tu carpeta personal, ", h("code", "//"), " una ruta absoluta y ", h("code", "**"), " cualquier subcarpeta."),
        out, h("div.acts", btn)));
      paint();
    }
    const flt = h("input.in", { type: "search", value: P.filter, placeholder: "Filtrar reglas", "aria-label": "Filtrar reglas", oninput: () => { P.filter = flt.value; renderScopes(); } });
    box.append(h("div.perm-f", flt));
    if (P.projErr) box.append(h("p.note.warn", "No se muestran los permisos del proyecto: " + P.projErr + "."));
    const holder = h("div.scopes");
    box.append(holder);
    function renderScopes() {
      clear(holder);
      const needle = P.filter.trim().toLowerCase();
      P.scopes.forEach((sc) => {
        const sec = h("section.pane.scope" + (sc.error ? ".bad" : ""), h("h4", sc.label),
          h("p.spath", h("code", sc.path), !sc.exists ? h("span.chip.cy", "Se crea al añadir") : null));
        if (sc.error) sec.append(h("p.note.danger", { role: "alert" }, sc.error + ". No se modifica un archivo que no se puede interpretar."));
        else Object.keys(LIST_COPY).forEach((l) => {
          const rules = needle ? sc[l].filter((x) => x.toLowerCase().includes(needle)) : sc[l];
          const list = h("div.rl", h("p.rl-h", h("span.rl-n." + l, LIST_COPY[l][0]), h("small", LIST_COPY[l][1] + " · " + sc[l].length)));
          if (!rules.length) list.append(h("p.hint", sc[l].length ? "Ninguna coincide con el filtro." : "Sin reglas."));
          rules.forEach((rule) => {
            const key = sc.id + ":" + l + ":" + rule;
            list.append(h("div.rule", h("code", rule), P.rm === key
              ? h("span.rq", "¿Quitar esta regla? ", h("button.btn.no.mini", { onclick: () => { sc[l].splice(sc[l].indexOf(rule), 1); P.rm = null; P.notice = { tone: "ok", text: "Regla quitada: " + rule + "." }; re(); } }, "Sí, quitar"), h("button.btn.mini", { onclick: () => { P.rm = null; renderScopes(); } }, "No"))
              : h("button.btn.no.mini", { "aria-label": "Quitar " + rule, onclick: () => { P.rm = key; renderScopes(); } }, "Quitar")));
          });
          sec.append(list);
        });
        holder.append(sec);
      });
    }
    renderScopes();
  }

  /* ---------- instalación compartida ---------- */
  const I = { verifying: false, applying: false, parts: null, warns: null, applied: 0 };
  function installReset(kind) {
    const P0 = (id, agent, name, state, detail) => ({ id, agent, name, state, detail });
    const base = [
      P0("c-sk", "Claude", "Skills de DeskPilot", "ok", "14 enlaces en ~/.claude/skills"), P0("c-ru", "Claude", "Reglas (CLAUDE.md)", "ok", "sin diferencias"),
      P0("c-ho", "Claude", "Hooks", "ok", "3 hooks"), P0("c-mc", "Claude", "MCP agent-team", "ok", "~/.local/bin/agent-claude"),
      P0("x-sk", "Codex", "Skills", "ok", "14 enlaces en ~/.codex/skills"), P0("x-ru", "Codex", "Reglas (AGENTS.md)", "ok", "sin diferencias"),
      P0("x-ag", "Codex", "Agentes traducidos", "ok", "5 agentes"), P0("x-mc", "Codex", "MCP agent-team", "ok", "config.toml"),
      P0("u-sk", "Cursor", "Skills", "ok", "14 enlaces"), P0("u-ru", "Cursor", "Reglas", "ok", "sin diferencias"), P0("u-mc", "Cursor", "MCP agent-team", "ok", "mcp.json"),
      P0("e-ecc", "ECC", "Skills sueltas de ECC (v2.2.3)", "ok", "clon en ~/.local/share/agent-team-claude/ecc"),
    ];
    I.warns = [];
    if (kind === "pending") {
      [["c-sk", "diff", "2 skills difieren de ~/.claude/skills"], ["x-ag", "diff", "falta traducir 1 agente (revisor)"], ["u-ru", "missing", "no existe ~/.cursor/rules"], ["u-sk", "foreign", "skill «mi-skill» es tuya: no se toca (--force la sobrescribe)"]]
        .forEach(([id, st, d]) => { const p = base.find((x) => x.id === id); p.state = st; p.detail = d; });
      I.warns = ["~/.cursor/ no tiene copia previa; se creará al aplicar."];
    } else if (kind === "fail") {
      [["x-mc", "fail", "No se pudo escribir ~/.codex/config.toml: permiso denegado"], ["e-ecc", "fail", "No se pudo clonar el repositorio (sin red)"], ["c-ho", "diff", "1 hook cambió"]]
        .forEach(([id, st, d]) => { const p = base.find((x) => x.id === id); p.state = st; p.detail = d; });
      I.warns = ["ECC: se usará el clon anterior si existe."];
    }
    I.parts = base;
  }
  installReset("pending");
  const pending = () => I.parts.filter((p) => p.state === "diff" || p.state === "missing");
  const STATE_TXT = { ok: ["Al día", "ok"], diff: ["Difiere", "warn"], missing: ["Falta", "warn"], foreign: ["Ajeno, sin tocar", "cy"], fail: ["Falló", "err"] };
  function verify(kind) {
    I.verifying = true; renderInstall();
    setTimeout(() => { I.verifying = false; if (kind) installReset(kind); renderInstall(); NET.toast("Verificación terminada", { kind: "info" }); }, 700);
  }
  function applyInstall() {
    I.applying = true; renderInstall();
    setTimeout(() => {
      I.parts.forEach((p) => { if (p.state === "diff" || p.state === "missing") { p.state = "ok"; p.detail = "actualizado (copia previa en ~/.local/share/agent-team-claude/backups)"; } });
      I.applying = false; I.warns = []; renderInstall();
      NET.toast("Cambios aplicados", { kind: "ok" });
    }, 900);
  }
  let instBox = null;
  function renderInstall() { if (instBox && instBox.isConnected) { clear(instBox); installView(instBox); } }
  function installView(box) {
    instBox = box;
    const pend = pending(), fails = I.parts.filter((p) => p.state === "fail"), fo = I.parts.filter((p) => p.state === "foreign");
    box.append(h("header.perm-h", h("h3", "Instalación compartida"),
      h("p", "Skills, reglas, agentes, hooks y MCP de DeskPilot para Claude, Codex y Cursor. Compara lo instalado con lo que debería haber y aplica solo lo que difiere.")));
    box.append(h("div.inst-bar", h("button.btn", { disabled: I.verifying || I.applying, onclick: () => verify() }, I.verifying ? "Verificando…" : "Volver a verificar"),
      h("button.btn.go", { disabled: !pend.length || I.applying || I.verifying, onclick: () => NET.open("install-apply", { n: pend.length, onok: applyInstall }) }, "Aplicar los cambios…")));
    if (I.verifying || I.applying) { box.append(h("div", { role: "status", "aria-label": I.applying ? "Aplicando los cambios" : "Verificando" }, [1, 2, 3, 4, 5].map(() => h("div.skel")))); return; }
    if (!pend.length && !fails.length) box.append(h("p.note.ok", { role: "status" }, "Todo está al día. No hay cambios pendientes."));
    else if (pend.length) box.append(h("p.note.warn", { role: "status" }, "Cambios pendientes (" + pend.length + ")"));
    if (fails.length) box.append(h("div.pane.fails", h("h4", "Fallos (" + fails.length + ")"), fails.map((p) => h("p.e", p.agent + " · " + p.name + ": " + p.detail))));
    if (I.warns.length) box.append(h("div.pane.avisos", h("h4", "Avisos (" + I.warns.length + ")"), I.warns.map((w) => h("p", "▲ " + w))));
    const groups = {};
    I.parts.forEach((p) => (groups[p.agent] = groups[p.agent] || []).push(p));
    Object.entries(groups).forEach(([a, ps]) => box.append(h("section.pane.parts", h("h4", a), ps.map((p) => h("div.part", h("span.chip." + STATE_TXT[p.state][1], STATE_TXT[p.state][0]), h("b", p.name), h("span.pd", p.detail))))));
    if (fo.length) box.append(h("p.hint", "«Ajeno, sin tocar»: lo que no creó DeskPilot se respeta; `sync --force` lo sobrescribe."));
  }

  /* ---------- vista ---------- */
  let root = null;
  function render() {
    if (!root || !root.isConnected) return;
    const stage = root.parentNode, top = stage.scrollTop;
    paintShell();
    stage.scrollTop = top;
  }
  function shellEl() {
    ui.nav = h("nav.st-nav", { "aria-label": "Secciones de ajustes" });
    ui.main = h("section.st-main", { "aria-live": "polite" });
    ui.barTxt = h("span.bt");
    ui.save = h("button.btn.go", { onclick: save }, "Guardar");
    ui.discard = h("button.btn", { onclick: discard }, "Descartar");
    ui.bar = h("div.st-bar", { role: "region", "aria-label": "Guardar cambios" }, ui.barTxt, h("span.sp"), ui.discard, ui.save);
    const q = h("input.in", { id: "st-q", type: "search", placeholder: "Buscar un ajuste", "aria-label": "Buscar un ajuste", value: S.q, oninput: () => { S.q = q.value; paintMain(); } });
    return h("div.st",
      h("div.pg-h", h("h2", "Ajustes"), h("small", "DECK // CONFIG")),
      h("div.st-top", h("div.st-path", h("span.cap", "Archivo"), h("code", CONFIG_PATH)), q, h("button.btn", { onclick: () => reload() }, "Recargar")),
      S.external ? h("p.note.warn.ext", { role: "status" }, "El archivo cambió fuera de la app. Al guardar te preguntaremos qué hacer.") : null,
      h("div.st-body", ui.nav, ui.main), ui.bar);
  }
  function paintShell() {
    clear(root); root.append(shellEl());
    paintNav0(); paintMain(); paintNav(); paintBar();
  }
  function paintNav0() {
    SECTIONS.forEach(([id, label]) => ui.nav.append(h("button", { "data-s": id, "aria-current": String(S.section === id && !S.q), onclick: () => { S.section = id; S.q = ""; const i = root.querySelector("#st-q"); if (i) i.value = ""; render(); } },
      h("span", label), h("em.nd", { hidden: true }))));
  }
  function secHead(id) {
    const heads = { sessions: "Sesiones y relevo", claude: "Claude", codex: "Codex", cursor: "Cursor", ui: "Interfaz", layout: "Panel lateral", theme: "Colores", keys: "Atajos", obsidian: "Obsidian" };
    return h("div.sec-h", h("h3", heads[id] || secOf(id)[1]), h("button.btn.mini", { onclick: () => restoreSection(id) }, "Restaurar sección"));
  }
  function paintMain() {
    clear(ui.main); rowEls.clear();
    if (S.q) ui.nav.querySelectorAll("button[data-s]").forEach((b) => b.setAttribute("aria-current", "false"));
    if (S.phase === "loading") { [1, 2, 3, 4, 5, 6, 7].forEach(() => ui.main.append(h("div.skel", { style: "height:46px" }))); paintBar(); return; }
    if (S.phase === "error") { ui.main.append(h("div.empty", { role: "alert" }, "No se pudo leer el archivo de configuración", h("p.hint", "El servicio no respondió. Tu archivo no se ha tocado."), h("button.btn.go", { onclick: () => reload(true) }, "Reintentar"))); paintBar(); return; }
    const sec = S.section;
    if (S.q) {
      const t = S.q.toLowerCase();
      const hits = schema.filter((f) => (f.key + " " + f.help + " " + f.section).toLowerCase().includes(t));
      ui.main.append(h("p.cap", hits.length + " " + (hits.length === 1 ? "ajuste" : "ajustes") + " para «" + S.q + "»"));
      if (!hits.length) ui.main.append(h("div.empty", "Ningún ajuste coincide con la búsqueda"));
      let last = "";
      hits.forEach((f) => { if (f.section !== last) { last = f.section; ui.main.append(h("h3.hsec", secOf(f.section)[1])); } ui.main.append(row(f)); });
      paintBar(); return;
    }
    if (sec === "permissions") { permissionsView(ui.main); paintBar(); return; }
    if (sec === "install") { installView(ui.main); paintBar(); return; }
    ui.main.append(secHead(sec));
    if (sec === "theme") ui.main.append(previewBox());
    if (sec === "keys") ui.main.append(h("p.hint", KEY_FORMAT + ". 33 acciones reasignables."));
    if (sec === "cursor") ui.main.append(h("p.hint", "Cursor ejecuta un proceso por mensaje y no usa Sandbox, Colaboración ni Razonamiento: se muestran apagados."));
    schema.filter((f) => f.section === sec).forEach((f) => ui.main.append(row(f)));
    if (sec === "obsidian") ui.main.append(h("p.hint", "Rutas de ejemplo válidas: /home/wiwo/Obsidian/Vault (vault) · /home/wiwo/Notas (carpeta sin .obsidian, da aviso)."));
    paintBar();
  }

  NET.view("settings", {
    mount(el, ctx) {
      el.classList.add("st-host");
      if (ctx.arg === "permissions" || ctx.arg === "install") S.section = ctx.arg;
      root = h("div.st-root"); el.append(root);
      paintShell();
    },
  });

  /* ---------- diálogos propios ---------- */
  NET.dialog("cfg-risk", (p, api) => h("div.dlgb", { "data-title": "Este cambio quita protecciones" },
    h("h2", "Este cambio quita protecciones"),
    h("p", "Con estos valores el agente podrá ejecutar o escribir sin pedirte permiso ni limitarse a un sandbox."),
    h("ul.rk", p.items.map((i) => h("li", h("code", i)))),
    h("div.acts", h("button", { onclick: api.close }, "Cancelar"), h("button.no", { onclick: () => { api.close(); p.onok(); } }, "Confirmar y guardar"))));
  NET.dialog("cfg-conflict", (p, api) => {
    const restore = p.kind === "restore";
    return h("div.dlgb", { "data-title": "El archivo cambió fuera de la app" },
      h("h2", "El archivo cambió fuera de la app"),
      h("p", "Alguien editó " + CONFIG_PATH + " mientras tenías cambios abiertos (claude.model y ui.busy_tick_ms son distintos en disco)."),
      h("div.cf-acts",
        restore ? h("button.no", { onclick: () => { api.close(); p.onrestore(); S.external = false; } }, "Restaurar de todos modos") : h("button.go", { onclick: () => { api.close(); commit(); } }, "Guardar el mío"),
        h("button", { onclick: () => { api.close(); takeExternal(); } }, "Quedarme con el nuevo"),
        h("button", { onclick: api.close }, "Cancelar")),
      h("p.hint", restore ? "«Restaurar de todos modos» pisa lo nuevo del archivo con los valores por defecto." : "«Guardar el mío» sobrescribe lo que cambió en el archivo."));
  });
  NET.dialog("install-apply", (p, api) => h("div.dlgb", { "data-title": "Aplicar los cambios" },
    h("h2", "Aplicar los cambios"),
    h("p", "Se escribirá en ~/.claude, ~/.codex y ~/.cursor (" + p.n + (p.n === 1 ? " parte" : " partes") + "). Antes se guarda una copia previa de lo que cambie."),
    h("div.acts", h("button", { onclick: api.close }, "Cancelar"), h("button.go", { onclick: () => { api.close(); p.onok(); } }, "Sí, aplicar los cambios"))));

  /* ---------- comandos y estados ---------- */
  const openSet = (sec) => { S.section = sec; S.q = ""; NET.go("settings"); };
  NET.cmd({ id: "settings.open", title: "Abrir Ajustes", group: "Ajustes", keys: "Alt+S", run: () => NET.go("settings") });
  NET.cmd({ id: "config.reload", title: "Recargar la configuración", group: "Ajustes", run: () => { NET.go("settings"); reload(); } });
  NET.cmd({ id: "config.save", title: "Guardar los ajustes", group: "Ajustes", run: () => { NET.go("settings"); save(); } });
  NET.cmd({ id: "config.colors", title: "Abrir Colores", group: "Ajustes", run: () => openSet("theme") });
  NET.cmd({ id: "config.keys", title: "Abrir Atajos", group: "Ajustes", run: () => openSet("keys") });
  NET.cmd({ id: "config.obsidian", title: "Abrir Obsidian", group: "Ajustes", run: () => openSet("obsidian") });
  const touch = (sk, v) => { S.cur[sk] = v; revalidate(BY[sk]); };
  NET.demo("Ajustes", "Cargando la configuración", () => { S.phase = "loading"; NET.go("settings"); });
  NET.demo("Ajustes", "Error al leer el archivo", () => { S.phase = "error"; NET.go("settings"); });
  NET.demo("Ajustes", "Estado normal", () => { S.phase = "ready"; NET.go("settings"); });
  NET.demo("Ajustes", "Conflicto: archivo cambió fuera", () => { S.phase = "ready"; S.external = true; touch("claude.model", "opus"); S.section = "claude"; NET.go("settings"); save(); });
  NET.demo("Ajustes", "Conflicto al restaurar sección", () => { S.phase = "ready"; S.external = true; S.section = "ui"; NET.go("settings"); restoreSection("ui"); });
  NET.demo("Ajustes", "Riesgo: quita protecciones", () => { S.phase = "ready"; touch("claude.permission_mode", "bypassPermissions"); touch("codex.sandbox", "danger-full-access"); S.section = "claude"; NET.go("settings"); save(); });
  NET.demo("Ajustes", "Validación con errores", () => { S.phase = "ready"; touch("sessions.silent_after_secs", "-5"); touch("theme.accent", "verde"); touch("keys.quit", "q"); touch("obsidian.vault", "/no/existe"); S.section = "sessions"; NET.go("settings"); save(); });
  NET.demo("Ajustes", "Aviso: vault sin .obsidian", () => { S.phase = "ready"; touch("obsidian.vault", "/home/wiwo/Notas"); S.section = "obsidian"; NET.go("settings"); });
  NET.demo("Ajustes", "Cambios sin guardar en varias secciones", () => { S.phase = "ready"; touch("ui.busy_tick_ms", "200"); touch("claude.max_sessions", "20"); touch("theme.accent", "#ff3cac"); S.section = "theme"; NET.go("settings"); });
  NET.demo("Ajustes", "Descartar todos los cambios", () => { resetCur(); S.external = false; S.phase = "ready"; if (NET.state.view === "settings") NET.go("settings"); });
  NET.demo("Permisos", "Cargando permisos", () => { P.phase = "loading"; S.section = "permissions"; NET.go("settings", "permissions"); });
  NET.demo("Permisos", "Error al leer permisos", () => { P.phase = "error"; NET.go("settings", "permissions"); });
  NET.demo("Permisos", "Error en un ámbito", () => { P.phase = "ready"; P.scopes[2].error = "settings.local.json no es un JSON válido (línea 4)"; P.scopes[2].editable = false; P.projErr = null; NET.go("settings", "permissions"); });
  NET.demo("Permisos", "Sin sesión: proyecto no disponible", () => { P.phase = "ready"; P.projErr = "no hay un proyecto activo"; NET.go("settings", "permissions"); });
  NET.demo("Permisos", "Regla amplia (aviso)", () => { P.phase = "ready"; P.list = "allow"; P.tool = "Bash"; P.spec = "*"; P.ack = null; NET.go("settings", "permissions"); });
  NET.demo("Permisos", "Restablecer ámbitos", () => { P.phase = "ready"; P.scopes[2].error = null; P.scopes[2].editable = true; P.projErr = null; P.tool = ""; P.spec = ""; P.notice = null; NET.go("settings", "permissions"); });
  NET.demo("Instalación", "Cambios pendientes", () => { installReset("pending"); NET.go("settings", "install"); });
  NET.demo("Instalación", "Todo está al día", () => { installReset("ok"); NET.go("settings", "install"); });
  NET.demo("Instalación", "Con fallos y avisos", () => { installReset("fail"); NET.go("settings", "install"); });
  NET.demo("Instalación", "Verificando", () => { NET.go("settings", "install"); verify("pending"); });
})();
