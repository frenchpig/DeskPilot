/* Apariencia (DECK): pieles por familia, variante NET, movimiento, sonido, mascota, tamaño e importar/exportar.
   Los cambios se ven en vivo; Guardar los fija, Cancelar vuelve a lo guardado. */
(function () {
  "use strict";
  const { h, clear } = NET;
  const doc = document.documentElement;

  const FORMAT = "agent-team-appearance", VERSION = 1, MAX_IMPORT = 8 * 1024;
  const SIZES = [["sm", "Compacto", "Más contenido por pantalla.", 0.9], ["md", "Normal", "El tamaño de diseño.", 1], ["lg", "Grande", "Texto un 12 % mayor.", 1.12], ["xl", "Muy grande", "Texto un 25 % mayor y controles más altos.", 1.25]];
  const MOTIONS = [["full", "Completo", "Todas las animaciones: robots, escritura, transiciones."], ["subtle", "Sutil", "Solo cambios de opacidad; sin desplazamientos."], ["none", "Sin movimiento", "Todo cambia de golpe; nada se anima."]];
  const VARIANTS = [["net", "Net"], ["arasaka", "Arasaka"], ["militech", "Militech"], ["afterlife", "Afterlife"]];
  const SOUNDS = [["ask", "Duda", "cuando un agente pide permiso o decisión", [660, 520], 90, "triangle"], ["fail", "Fallo", "cuando algo falla", [220, 165], 140, "sawtooth"],
    ["done", "Fin de turno", "cuando un agente termina", [392, 523, 659], 80, "sine"], ["send", "Envío", "al enviar un mensaje", [880], 40, "sine"], ["ok", "Confirmación", "al confirmar una acción", [523, 784], 70, "sine"]];
  /* [id, nombre, familia, muestra (fondo, acento, texto), mascotas [kind, nombre]] */
  const SKINS = [
    ["net", "NET · Cyberdeck", "net", ["#04050a", "#fcee0a", "#00f0ff"], [["net-daemon", "Daemon"], ["net-chip", "Chip"], ["net-orbe", "Orbe"]]],
    ["aero", "Frutiger Aero", "clasica", ["#d8f0ff", "#2f8fe0", "#5cc46a"], [["monitor", "Monitor CRT"], ["clip", "Koi asistente"], ["drop", "Gota"]]],
    ["crt", "CRT naranja", "clasica", ["#120a00", "#ff8a00", "#ffcf80"], [["terminal", "Terminal VT100"], ["owl", "Búho"], ["cassette", "Casete"]]],
    ["glass", "Neo Wiwo", "clasica", ["#0b0d1a", "#4242ff", "#f8fad7"], [["orb", "Thinking Orb"], ["prism", "Thinking Orb (marca)"], ["lens", "Thinking Orb (compacto)"]]],
    ["tui", "TUI simulada", "clasica", ["#0a0f0a", "#00ff9c", "#bff5d6"], [["robot", "Robot"], ["owl", "Búho"], ["cassette", "Casete"]]],
    ["bitacora", "Bitácora", "alma", ["#2a1d12", "#e8a33d", "#f2e2c4"], [["bitacora-malvavisco", "Malvavisco"], ["bitacora-sonda", "Sonda"], ["bitacora-fogata", "Fogata"]]],
    ["consejo", "Consejo", "alma", ["#1c2a3a", "#d9b24c", "#e8eef5"], [["consejo-alcalde", "Alcalde"], ["consejo-semaforo", "Semáforo"], ["consejo-torre", "Torre"]]],
    ["expediente", "Expediente", "alma", ["#e9e1c9", "#8a1c1c", "#2a2a2a"], [["expediente-corbata", "Corbata"], ["expediente-dado", "Dado"], ["expediente-placa", "Placa"]]],
    ["golpe", "Golpe de Teatro", "alma", ["#14040a", "#e0233e", "#f6e9d0"], [["golpe-mascara", "Máscara"], ["golpe-tarjeta", "Tarjeta de aviso"], ["golpe-cuervo", "Cuervo con antifaz"]]],
    ["goo", "Goo", "alma", ["#0e1a14", "#8aff3b", "#d9ffb0"], [["goo-gota", "Gota"], ["goo-perilla", "Perilla"], ["goo-mojon", "Mojón"]]],
    ["guru", "Gurú", "alma", ["#1a1a1a", "#ff3b3b", "#f0f0f0"], [["guru-boing", "Boing"], ["guru-disquete", "Disquete"], ["guru-puntero", "Puntero"]]],
    ["llama", "Llama", "alma", ["#1a1330", "#ff6a3d", "#ffe27a"], [["llama-llama", "Llama"], ["llama-disco", "Disco"], ["llama-auriculares", "Auriculares"]]],
    ["manivela", "Manivela", "alma", ["#24201a", "#c9953b", "#efe3c8"], [["manivela-pato", "Pato de cuerda"], ["manivela-gato", "Gato dormilón"], ["manivela-robot", "Robot de cuerda"]]],
    ["pestana", "Pestaña Amarilla", "alma", ["#fff7c2", "#e0b400", "#3a3000"], [["pestana-ventana", "Ventana"], ["pestana-caja", "Caja"], ["pestana-pila", "Pila"]]],
    ["turbo", "Turbo Azul", "alma", ["#0000a8", "#ffff55", "#ffffff"], [["turbo-bicho", "Bicho"], ["turbo-dialogo", "Diálogo"], ["turbo-cursor", "Cursor"]]],
    ["unix", "Es un sistema Unix", "alma", ["#101418", "#4de0b0", "#d8e2ec"], [["unix-cubo", "Cubo"], ["unix-torre", "Torre"], ["unix-demonio", "Demonio"]]],
    ["verbos", "Verbos", "alma", ["#1b2b3a", "#e6c34a", "#e8f0f6"], [["verbos-loro", "Loro"], ["verbos-calavera", "Calavera"], ["verbos-cangrejo", "Cangrejo"]]],
  ];
  const FAMILIES = [["net", "NET // piel activa (plantilla nueva)"], ["clasica", "Clásica"], ["alma", "Alma"]];
  const SK = Object.fromEntries(SKINS.map((s) => [s[0], s]));
  const LABELS = { skin: "piel", variant: "variante", motion: "movimiento", size: "tamaño", mascot: "mascota", sound: "sonido" };
  const DEFAULTS = { skin: "net", variant: "net", motion: "full", size: "md", mascot: "net-daemon", sound: { ask: true, fail: true, done: true, send: false, ok: true } };
  const KEY = "net.appearance";
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* ---------- estado ---------- */
  const A = { saved: clone(DEFAULTS), draft: null, ioText: "", ioDirty: false, ioMsg: null, ap: null, rerender: null };
  try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s && SK[s.skin]) A.saved = { ...clone(DEFAULTS), ...s, sound: { ...DEFAULTS.sound, ...(s.sound || {}) } }; } catch (e) { /* sin almacenamiento */ }
  A.draft = clone(A.saved);
  const diff = () => Object.keys(LABELS).filter((k) => JSON.stringify(A.draft[k]) !== JSON.stringify(A.saved[k]));
  const scaleOf = (id) => (SIZES.find((s) => s[0] === id) || SIZES[1])[3];

  /** Aplica el borrador al documento y al contenedor de la vista (tamaño solo en la vista). */
  function apply() {
    doc.dataset.variant = A.draft.variant;
    doc.dataset.motion = A.draft.motion;
    document.querySelectorAll("#var button[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === A.draft.variant)));
    if (A.ap && A.ap.isConnected) A.ap.style.setProperty("--ap-s", String(scaleOf(A.draft.size)));
  }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(A.saved)); } catch (e) { /* sin almacenamiento */ } }
  apply();

  function change(patch) {
    Object.assign(A.draft, patch);
    if (patch.skin && !SK[A.draft.skin][4].some((m) => m[0] === A.draft.mascot)) A.draft.mascot = SK[A.draft.skin][4][0][0];
    A.ioDirty = false; A.ioMsg = null;
    apply();
    if (A.rerender) A.rerender();
  }
  function save() { A.saved = clone(A.draft); persist(); if (A.rerender) A.rerender(); NET.toast("Apariencia guardada", { kind: "ok" }); }
  function cancel() { A.draft = clone(A.saved); A.ioDirty = false; A.ioMsg = null; apply(); if (A.rerender) A.rerender(); }
  function restore() { A.draft = clone(DEFAULTS); A.ioDirty = false; A.ioMsg = null; apply(); if (A.rerender) A.rerender(); NET.toast("Valores restaurados (sin guardar)", { kind: "info" }); }
  /** Comando de paleta: aplica y guarda al momento. */
  function quick(patch, label) {
    change(patch); A.saved = clone(A.draft); persist(); if (A.rerender) A.rerender();
    NET.toast(label, { kind: "ok" });
  }

  /* ---------- exportar / importar ---------- */
  const exportObj = () => ({ format: FORMAT, version: VERSION, skin: A.draft.skin, variant: A.draft.variant, motion: A.draft.motion, size: A.draft.size, mascot: A.draft.mascot, sound: A.draft.sound });
  /** Valida un JSON importado; devuelve {ok, value} o {ok:false, error}. */
  function parseImport(text) {
    if (!text.trim()) return { ok: false, error: "Pega un JSON o carga un archivo." };
    if (new Blob([text]).size > MAX_IMPORT) return { ok: false, error: "El archivo es demasiado grande (máximo 8 KiB)." };
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, error: "JSON inválido: " + e.message }; }
    if (!o || o.format !== FORMAT) return { ok: false, error: "No es un archivo de apariencia de Agent Team (falta format: «" + FORMAT + "»)." };
    if (o.version !== VERSION) return { ok: false, error: "Versión no compatible: " + o.version + " (se espera " + VERSION + ")." };
    if (!SK[o.skin]) return { ok: false, error: "La piel «" + o.skin + "» no existe." };
    if (!MOTIONS.some((m) => m[0] === o.motion)) return { ok: false, error: "El movimiento «" + o.motion + "» no es válido (full, subtle, none)." };
    if (!SIZES.some((s) => s[0] === o.size)) return { ok: false, error: "El tamaño «" + o.size + "» no es válido (sm, md, lg, xl)." };
    if (o.variant != null && !VARIANTS.some((v) => v[0] === o.variant)) return { ok: false, error: "La variante «" + o.variant + "» no es válida." };
    const mascots = SK[o.skin][4].map((m) => m[0]);
    const mascot = mascots.includes(o.mascot) ? o.mascot : mascots[0];
    const sound = { ...DEFAULTS.sound };
    SOUNDS.forEach(([k]) => { if (o.sound && typeof o.sound[k] === "boolean") sound[k] = o.sound[k]; });
    return { ok: true, value: { skin: o.skin, variant: o.variant || A.draft.variant, motion: o.motion, size: o.size, mascot, sound } };
  }

  /* ---------- sonido y movimiento ---------- */
  let actx = null;
  function beep(id) {
    const v = SOUNDS.find((s) => s[0] === id);
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime;
      v[3].forEach((f) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = v[5]; o.frequency.value = f; g.gain.value = 0.05;
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + v[4] / 1000); t += v[4] / 1000 + 0.03;
      });
    } catch (e) { NET.toast("Este navegador no puede reproducir sonido", { kind: "warn" }); }
  }
  function tryMotion(box, note) {
    const lvl = A.draft.motion;
    note.textContent = lvl === "none" ? "Sin movimiento: el bloque cambia de golpe." : lvl === "subtle" ? "Sutil: solo opacidad." : "Completo: desplazamiento, escala y opacidad.";
    if (lvl === "none" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (lvl !== "none") note.textContent += " Tu sistema pide reducir el movimiento: no se anima.";
      box.style.opacity = "0.4"; setTimeout(() => (box.style.opacity = ""), 400);
      return;
    }
    const frames = lvl === "subtle" ? [{ opacity: 0.25 }, { opacity: 1 }] : [{ transform: "translateX(0) scale(1)", opacity: 0.3 }, { transform: "translateX(220px) scale(1.25)", opacity: 1, offset: 0.6 }, { transform: "translateX(0) scale(1)", opacity: 1 }];
    box.animate(frames, { duration: lvl === "subtle" ? 500 : 1100, easing: "ease-in-out" });
  }

  /* ---------- sprites de mascota (identicon determinista, no son los activos de marca) ---------- */
  function sprite(kind, color, px) {
    let seed = 0; for (const c of kind) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 5 5"); svg.setAttribute("width", px || 36); svg.setAttribute("height", px || 36); svg.setAttribute("aria-hidden", "true");
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      if ((seed >>> 16) & 1 || (y === 2 && x === 2)) {
        [x, 4 - x].filter((v, i, a) => a.indexOf(v) === i).forEach((xx) => { const r = document.createElementNS(NS, "rect"); r.setAttribute("x", xx); r.setAttribute("y", y); r.setAttribute("width", 1); r.setAttribute("height", 1); r.setAttribute("fill", color); svg.append(r); });
      }
    }
    return svg;
  }

  /* ---------- vista ---------- */
  function view(el) {
    const ap = h("div.ap"); A.ap = ap; el.append(ap);
    const paint = () => {
      const top = el.scrollTop;
      clear(ap);
      const d = A.draft, sk = SK[d.skin], changed = diff();
      apply();
      const status = h("p.ap-st", { role: "status", class: changed.length ? "dirty" : "" }, changed.length ? "Sin guardar: " + changed.map((k) => LABELS[k]).join(", ") : "Todo guardado");
      ap.append(h("div.pg-h", h("h2", "Apariencia"), h("small", "DECK // SKIN")),
        h("div.ap-bar", status, h("span.sp"), h("button.btn", { onclick: restore }, "Restaurar valores"), h("button.btn", { disabled: !changed.length, onclick: cancel }, "Cancelar"), h("button.btn.go", { disabled: !changed.length, onclick: save }, "Guardar")));
      /* pieles */
      ap.append(h("h3.ap-sec", "Piel ", h("small", "paleta: «Siguiente piel»")));
      FAMILIES.forEach(([fid, fname]) => {
        const list = SKINS.filter((s) => s[2] === fid);
        ap.append(h("div.ap-fam", h("p.cap", fname + " · " + list.length), h("div.ap-skins", { role: "radiogroup", "aria-label": "Pieles " + fname }, list.map((s) =>
          h("button.skin", { role: "radio", "aria-checked": String(s[0] === d.skin), onclick: () => change({ skin: s[0] }) },
            h("span.sw3", { "aria-hidden": "true" }, s[3].map((c) => h("i", { style: "background:" + c }))), h("b", s[1]), h("small", s[0] + " · " + s[4].length + " mascotas"))))));
      });
      if (d.skin !== "net") ap.append(h("p.note.info", { role: "status" }, "La maqueta solo implementa la piel NET: «" + sk[1] + "» se muestra como muestra de colores en la vista previa."));
      else ap.append(h("div.ap-var", h("p.cap", "Variante de NET"), h("div.seg", { role: "radiogroup", "aria-label": "Variante" }, VARIANTS.map(([id, n]) => h("button", { role: "radio", "aria-checked": String(d.variant === id), onclick: () => change({ variant: id }) }, n)))));
      /* vista previa */
      const [pbg, pac, pfg] = sk[3];
      ap.append(h("div.ap-prev", { style: "--pv-bg:" + pbg + ";--pv-ac:" + pac + ";--pv-fg:" + pfg, "aria-label": "Vista previa de " + sk[1], role: "img" },
        h("div.pv-h", h("b", sk[1].toUpperCase()), h("span", d.size + " · " + d.motion)),
        h("div.pv-b", sprite(d.mascot, pac, 44), h("div", h("p", "Hola, soy ", h("b", SK[d.skin][4].find((m) => m[0] === d.mascot)[1]), "."), h("p.pv-m", "Trabajando en src/auth/token.rs"), h("span.pv-btn", "Aprobar")))));
      /* movimiento */
      const mbox = h("div.mbox", { "aria-hidden": "true" }, "▶"), mnote = h("p.hint", { role: "status" }, "Pulsa «Probar movimiento» para ver el nivel elegido.");
      ap.append(h("h3.ap-sec", "Movimiento"),
        h("div.ap-opts", { role: "radiogroup", "aria-label": "Movimiento" }, MOTIONS.map(([id, n, t]) => h("button.opt", { role: "radio", "aria-checked": String(d.motion === id), onclick: () => change({ motion: id }) }, h("b", n), h("small", t), h("code", id)))),
        h("div.mtry", h("button.btn", { onclick: () => tryMotion(mbox, mnote) }, "Probar movimiento"), h("div.mtrack", mbox), mnote));
      /* sonido */
      ap.append(h("h3.ap-sec", "Sonido"), h("div.ap-snd", SOUNDS.map(([id, n, t]) => h("div.snd", h("button.sw", { role: "switch", "aria-label": "Sonido: " + n, "aria-checked": String(!!d.sound[id]), onclick: () => change({ sound: { ...d.sound, [id]: !d.sound[id] } }) }, h("i")),
        h("div", h("b", n), h("small", t)), h("button.btn.mini", { "aria-label": "Probar sonido de " + n, onclick: () => beep(id) }, "Probar")))));
      /* mascota */
      ap.append(h("h3.ap-sec", "Mascota ", h("small", "una por piel · " + sk[1])),
        h("div.ap-opts", { role: "radiogroup", "aria-label": "Mascota" }, sk[4].map(([kind, n]) => h("button.opt.mas", { role: "radio", "aria-checked": String(d.mascot === kind), onclick: () => change({ mascot: kind }) }, sprite(kind, pac === pbg ? "#888" : pac, 40), h("b", n), h("code", kind)))));
      /* tamaño */
      ap.append(h("h3.ap-sec", "Tamaño ", h("small", "se aplica a esta vista")),
        h("div.ap-opts", { role: "radiogroup", "aria-label": "Tamaño" }, SIZES.map(([id, n, t, k]) => h("button.opt", { role: "radio", "aria-checked": String(d.size === id), onclick: () => change({ size: id }) }, h("b", n), h("small", t), h("code", id + " · ×" + k)))));
      /* importar / exportar */
      if (!A.ioDirty) A.ioText = JSON.stringify(exportObj(), null, 2);
      const ta = h("textarea.in", { rows: "9", spellcheck: "false", "aria-label": "JSON de apariencia", oninput: () => { A.ioText = ta.value; A.ioDirty = true; } }, A.ioText);
      ta.value = A.ioText;
      const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: () => {
        const f = file.files[0]; if (!f) return;
        if (f.size > MAX_IMPORT) { A.ioMsg = ["err", "El archivo es demasiado grande (máximo 8 KiB)."]; paint(); return; }
        f.text().then((t) => { A.ioText = t; A.ioDirty = true; A.ioMsg = ["info", "Archivo «" + f.name + "» cargado: pulsa Aplicar."]; paint(); });
      } });
      ap.append(h("h3.ap-sec", "Importar y exportar ", h("small", "JSON · máx. 8 KiB")),
        h("div.ap-io", ta, file, h("div.acts",
          h("button.btn", { onclick: () => { (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(() => NET.toast("JSON copiado", { kind: "ok" }), () => NET.toast("No se pudo copiar: selecciona el texto a mano", { kind: "warn" })); } }, "Copiar"),
          h("button.btn", { onclick: () => { const a = h("a", { href: URL.createObjectURL(new Blob([ta.value], { type: "application/json" })), download: "apariencia.json" }); document.body.append(a); a.click(); a.remove(); } }, "Descargar"),
          h("button.btn", { onclick: () => file.click() }, "Cargar archivo"),
          h("button.btn.go", { onclick: () => {
            const r = parseImport(ta.value);
            if (!r.ok) { A.ioMsg = ["err", r.error]; A.ioDirty = true; paint(); return; }
            change(r.value); A.ioMsg = ["ok", "Importado: revisa los cambios y pulsa Guardar."]; paint();
          } }, "Aplicar")),
        A.ioMsg ? h("p.note." + (A.ioMsg[0] === "err" ? "danger" : A.ioMsg[0]), { role: A.ioMsg[0] === "err" ? "alert" : "status" }, A.ioMsg[1]) : null));
      el.scrollTop = top;
    };
    A.rerender = paint;
    paint();
  }
  NET.view("appearance", { mount(el) { A.draft = A.draft || clone(A.saved); A.draft.variant = doc.dataset.variant || A.draft.variant; view(el); } });

  /* ---------- comandos y estados ---------- */
  SKINS.forEach((s) => NET.cmd({ id: "skin." + s[0], title: "Piel: " + s[1], group: "Apariencia", run: () => quick({ skin: s[0] }, "Piel: " + s[1]) }));
  NET.cmd({ id: "skin.next", title: "Siguiente piel", group: "Apariencia", run: () => { const i = SKINS.findIndex((s) => s[0] === A.draft.skin); const n = SKINS[(i + 1) % SKINS.length]; quick({ skin: n[0] }, "Piel: " + n[1]); } });
  VARIANTS.forEach(([id, n]) => NET.cmd({ id: "skin.variant." + id, title: "Variante NET: " + n, group: "Apariencia", run: () => quick({ variant: id }, "Variante: " + n) }));
  MOTIONS.forEach(([id, n]) => NET.cmd({ id: "motion." + id, title: "Movimiento: " + n, group: "Apariencia", run: () => quick({ motion: id }, "Movimiento: " + n) }));
  SIZES.forEach(([id, n]) => NET.cmd({ id: "size." + id, title: "Tamaño: " + n, group: "Apariencia", run: () => quick({ size: id }, "Tamaño: " + n) }));
  NET.cmd({ id: "appearance.restore", title: "Restaurar valores de apariencia", group: "Apariencia", run: () => { NET.go("appearance"); restore(); } });
  const demoDirty = () => { NET.go("appearance"); change({ skin: "unix", motion: "subtle", size: "lg" }); };
  NET.demo("Apariencia", "Sin guardar (piel, movimiento, tamaño)", demoDirty);
  NET.demo("Apariencia", "Todo guardado", () => { NET.go("appearance"); A.draft = clone(A.saved); apply(); A.rerender && A.rerender(); });
  NET.demo("Apariencia", "Importación: JSON inválido", () => { NET.go("appearance"); A.ioText = "{ esto no es json"; A.ioDirty = true; A.ioMsg = ["err", parseImport(A.ioText).error]; A.rerender(); });
  NET.demo("Apariencia", "Importación: formato ajeno", () => { NET.go("appearance"); A.ioText = JSON.stringify({ format: "otra-cosa", version: 1 }); A.ioDirty = true; A.ioMsg = ["err", parseImport(A.ioText).error]; A.rerender(); });
  NET.demo("Apariencia", "Importación válida (Unix, grande)", () => { NET.go("appearance"); A.ioText = JSON.stringify({ format: FORMAT, version: 1, skin: "unix", motion: "subtle", size: "lg", mascot: "unix-torre" }); A.ioDirty = true; A.ioMsg = ["info", "Listo para aplicar."]; A.rerender(); });
  NET.demo("Apariencia", "Tamaño XL", () => { NET.go("appearance"); change({ size: "xl" }); });
})();
