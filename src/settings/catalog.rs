//! Catálogo de las opciones del panel CONFIG: ayuda, valores cerrados, validación, riesgo y
//! cuándo tiene efecto cada cambio. Es la única fuente de esos metadatos.

use std::path::Path;

use toml::Value;

use crate::config::{APPROVE_MODES, MODULES};
use crate::keys::KeySpec;

/// Secciones en el orden en que se muestran, con su nombre visible.
pub const SECTIONS: [(&str, &str); 9] = [
    ("sessions", "Sesiones"),
    ("claude", "Claude"),
    ("codex", "Codex"),
    ("cursor", "Cursor"),
    ("ui", "Interfaz"),
    ("layout", "Panel"),
    ("theme", "Colores"),
    ("keys", "Atajos"),
    ("obsidian", "Obsidian"),
];

/// Sección comodín: la entrada vale para `claude`, `codex` y `cursor` si no hay una propia.
const AGENT: &str = "*agent";

/// Modos de cada agente, del más seguro al más permisivo.
const CLAUDE_MODES: &[&str] = &["plan", "default", "acceptEdits", "auto", "dontAsk", "bypassPermissions"];
const CODEX_MODES: &[&str] = &["untrusted", "on-request", "never"];
const CURSOR_MODES: &[&str] = &["ask", "plan", "default", "force"];
const SANDBOXES: &[&str] = &["read-only", "workspace-write", "danger-full-access"];

/// Valores que quitan las protecciones del agente: piden confirmación.
const DANGEROUS_VALUES: &[(&str, &str, &str)] = &[
    ("claude", "permission_mode", "bypassPermissions"),
    ("codex", "permission_mode", "never"),
    ("codex", "sandbox", "danger-full-access"),
    ("cursor", "permission_mode", "force"),
];

/// Argumentos que por sí solos saltan permisos o sandbox si se pasan en `extra_args`.
const DANGEROUS_FLAGS: &[&str] = &["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--dangerously-bypass-approvals-and-sandbox", "--yolo", "--force", "-f", "--approve-mcps"];

/// Opciones con valor (`--opción valor` o `--opción=valor`) que fijan un modo o sandbox.
const MODE_FLAGS: &[&str] = &["--permission-mode", "--sandbox", "-s", "--ask-for-approval", "-a"];

/// Valores de `-c clave=valor` (Codex) que quitan protecciones.
const RISKY_OVERRIDES: &[&str] = &["approval_policy=never", "approval_policy=\"never\"", "sandbox_mode=danger-full-access", "sandbox_mode=\"danger-full-access\""];

/// Modos o sandbox que quitan protecciones, de cualquier agente.
fn risky_mode(value: &str) -> bool {
    DANGEROUS_VALUES.iter().any(|(_, _, d)| *d == value)
}

/// Formato de los atajos, común a toda la sección `[keys]`.
pub const KEY_FORMAT: &str = "formato: ctrl+w · alt+pageup · f2 · shift+tab; letras, Enter o Tab necesitan Ctrl o Alt; no se repiten";

/// Cuándo tiene efecto un cambio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Apply {
    /// Al momento, sin reiniciar nada.
    Live,
    /// En las sesiones que se abran después (las abiertas siguen como estaban).
    NewSessions,
}

impl Apply {
    /// Texto para el usuario.
    pub fn label(self) -> &'static str {
        match self {
            Apply::Live => "se aplica al momento",
            Apply::NewSessions => "vale para las sesiones nuevas",
        }
    }
}

/// Comprobación extra de un valor antes de guardarlo.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Check {
    None,
    /// `#rrggbb` o vacío.
    Color,
    /// Lista de cajas conocidas, sin repetir; vacía = las del tema.
    Modules,
    /// Entero entre los dos límites, ambos incluidos.
    Range(i64, i64),
    /// Como `Range`, o 0 = el valor del tema.
    RangeOrTheme(i64, i64),
    /// Porcentaje 0-100.
    Pct,
    /// Programa: no vacío; avisa si no está en el PATH.
    Command,
    /// Carpetas: avisa de las que no existen.
    Dirs,
    /// Carpeta de una vault de Obsidian: vacía = sin vault; si no, debe existir; avisa si no es una vault.
    Vault,
    /// Nombre de una carpeta dentro de la vault: sin rutas, sin `..`.
    Folder,
    /// Combinación de teclas.
    Key,
    /// Modificador de ir-a-pestaña.
    KeyModifier,
}

/// Metadatos de una opción.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OptionMeta {
    pub section: &'static str,
    pub key: &'static str,
    pub help: &'static str,
    /// Valores cerrados (vacío = libre).
    pub choices: &'static [&'static str],
    /// Los `choices` se eligen como conjunto (varios a la vez).
    pub multi: bool,
    pub apply: Apply,
    pub check: Check,
    /// Existe en la estructura pero no aplica a ese agente.
    pub hidden: bool,
}

const fn opt(section: &'static str, key: &'static str, help: &'static str) -> OptionMeta {
    OptionMeta { section, key, help, choices: &[], multi: false, apply: Apply::Live, check: Check::None, hidden: false }
}

impl OptionMeta {
    const fn new_sessions(mut self) -> Self {
        self.apply = Apply::NewSessions;
        self
    }

    const fn choices(mut self, choices: &'static [&'static str]) -> Self {
        self.choices = choices;
        self
    }

    const fn set(mut self, choices: &'static [&'static str]) -> Self {
        self.choices = choices;
        self.multi = true;
        self
    }

    const fn check(mut self, check: Check) -> Self {
        self.check = check;
        self
    }

    const fn hidden(mut self) -> Self {
        self.hidden = true;
        self
    }
}

const RELAY_AT_HELP: &str = "tokens de contexto desde los que el servicio releva la sesión sola: traspaso a una sesión nueva al cerrar un turno (0 = desactivado)";
const RELAY_CHAIN_HELP: &str = "relevos encadenados máximos desde la sesión original (0 = ninguno)";

const MODES_HELP: &str = "modos disponibles: el atajo de modo rota solo entre ellos y solo con ellos se arranca o se aprueba un plan · Enter para elegir";

/// Todas las opciones editables.
const OPTIONS: &[OptionMeta] = &[
    opt("sessions", "orchestrator", "activa la skill orquestador en sesiones normales de Claude, Codex y Cursor; Misiones conserva team-coordinator").new_sessions(),
    opt("sessions", "silent_after_secs", "segundos sin señales de un agente ocupado para avisar «sin respuesta» (0 = sin aviso); solo informa, no cierra la sesión").new_sessions().check(Check::Range(0, 86_400)),
    opt("sessions", "hibernate_after_mins", "minutos ociosa (sin turno, subagentes, preguntas ni cola) tras los que una sesión se duerme: el servicio cierra el proceso del agente y lo reanuda al escribirle (0 = nunca)").new_sessions().check(Check::Range(0, 10_080)),
    opt("sessions", "relay_grace_secs", "segundos entre el aviso de relevo automático y el traspaso, para cancelarlo (0 = sin gracia)").new_sessions().check(Check::Range(0, 3_600)),
    opt("sessions", "relay_template", "archivo con el texto que pide el traspaso al relevar una sesión; vacío = la plantilla incluida").new_sessions(),
    opt("sessions", "relay_close_old", "al terminar un relevo, duerme la sesión vieja (reversible: escribirle la despierta); desactivado la deja viva e inactiva").new_sessions(),
    opt("sessions", "relay_handoff_timeout_secs", "segundos máximos para que el agente redacte el traspaso antes de dar el relevo por fallido").new_sessions().check(Check::Range(1, 86_400)),
    opt("sessions", "relay_boot_timeout_secs", "segundos máximos para que la sesión nueva quede lista para recibir el traspaso").new_sessions().check(Check::Range(1, 3_600)),
    opt("sessions", "relay_send_retry_secs", "segundos máximos reintentando pedir el traspaso a un agente que aún no acepta mensajes").new_sessions().check(Check::Range(1, 3_600)),
    // Comunes a los tres agentes.
    opt(AGENT, "bin", "programa del agente que se lanza: nombre en el PATH o ruta").new_sessions().check(Check::Command),
    opt(AGENT, "model_cycle", "modelos por los que rota el atajo de modelo, en orden, separados por comas"),
    opt(AGENT, "extra_args", "argumentos extra al lanzar el agente, separados por comas").new_sessions(),
    // Claude.
    opt("claude", "model", "vacío = el predeterminado de claude; alias opus / sonnet / haiku o id completo").new_sessions(),
    opt("claude", "permission_mode", "modo con que arranca cada sesión nueva; solo entre los modos disponibles").new_sessions().choices(CLAUDE_MODES),
    opt("claude", "mode_cycle", MODES_HELP).set(CLAUDE_MODES),
    opt("claude", "plan_approve_mode", "modo al aprobar un plan con y/Enter; solo entre los modos disponibles").choices(APPROVE_MODES),
    opt("claude", "plugin_dirs", "rutas de plugins que cargan los claude hijos; vacío = ninguno").new_sessions().check(Check::Dirs),
    opt("claude", "plan_prompt", "pide a Claude publicar su plan por fases para la caja PLAN").new_sessions(),
    opt("claude", "ship_text", "texto que envía el botón «ship it»"),
    opt("claude", "max_sessions", "máximo de pestañas abiertas a la vez (1-99)").check(Check::Range(1, 99)),
    opt("claude", "context_window", "ventana inicial antes de que Claude informe la real (tokens)").new_sessions().check(Check::Range(1_000, 100_000_000)),
    // Codex.
    opt("codex", "model", "vacío = el de tu cuenta; p. ej. gpt-6-sol").new_sessions(),
    opt("codex", "model_cycle", "vacío = catálogo anunciado por Codex; una lista propia fija los modelos de F7"),
    opt("codex", "permission_mode", "untrusted pide aprobación casi siempre · on-request cuando el modelo lo pide · never nunca; solo entre los disponibles").new_sessions().choices(CODEX_MODES),
    opt("codex", "mode_cycle", MODES_HELP).set(CODEX_MODES),
    opt("codex", "sandbox", "qué puede tocar Codex: solo leer, escribir en el proyecto o todo").new_sessions().choices(SANDBOXES),
    opt("codex", "collaboration_mode", "default ejecuta · plan investiga y propone; independiente de los permisos; /plan y /normal cambian la sesión").new_sessions().choices(&["default", "plan"]),
    opt("codex", "reasoning_effort", "esfuerzo de razonamiento admitido por tu modelo; vacío conserva el de Codex").new_sessions(),
    opt("codex", "plan_prompt", "pide publicar el plan por fases en un bloque ```plan``` (developer_instructions)").new_sessions(),
    opt("codex", "relay_at_tokens", RELAY_AT_HELP).check(Check::Range(0, 100_000_000)),
    opt("codex", "relay_max_chain", RELAY_CHAIN_HELP).check(Check::Range(0, 20)),
    opt("cursor", "collaboration_mode", "").hidden(),
    opt("cursor", "reasoning_effort", "").hidden(),
    // Cursor.
    opt("cursor", "model", "vacío = auto; lista con `cursor-agent models`").new_sessions(),
    opt("cursor", "permission_mode", "ask solo lectura · plan planifica · default lo que diga cli-config.json · force ejecuta todo; solo entre los disponibles").new_sessions().choices(CURSOR_MODES),
    opt("cursor", "mode_cycle", MODES_HELP).set(CURSOR_MODES),
    opt("cursor", "plan_prompt", "pide un bloque ```plan``` si CreatePlan no se usa; se aplica en todos los modos").new_sessions(),
    opt("cursor", "sandbox", "").hidden(),
    opt("cursor", "relay_at_tokens", RELAY_AT_HELP).check(Check::Range(0, 100_000_000)),
    opt("cursor", "relay_max_chain", RELAY_CHAIN_HELP).check(Check::Range(0, 20)),
    // Interfaz.
    opt("ui", "busy_tick_ms", "milisegundos entre cuadros mientras se trabaja (50-1000)").check(Check::Range(50, 1000)),
    opt("ui", "motion", "animaciones (robot, escritura); --no-motion las apaga en esta ejecución"),
    opt("ui", "context_warn_pct", "% de contexto desde el que la barra pasa a ámbar (0-100)").check(Check::Pct),
    opt("ui", "context_hot_pct", "% de contexto desde el que la barra pasa a rojo (0-100, no menor que context_warn_pct)").check(Check::Pct),
    opt("ui", "chat_mode", "modo del chat: auto (el del tema), zen, marcos u original; cambia todas las pestañas").choices(&["auto", "zen", "marcos", "original"]),
    opt("ui", "compact", "cabecera compacta: auto (con menos de 36 filas) · on siempre · off nunca").choices(&["auto", "on", "off"]),
    opt("ui", "notify", "aviso cuando una pestaña de fondo termina o pide permiso: campana, notificación OSC 9 o nada").choices(&["bell", "osc9", "off"]),
    opt("ui", "worktrees_secs", "segundos entre lecturas de los worktrees del proyecto activo (0 = no vigilar, máx. 600)").check(Check::Range(0, 600)),
    // Panel lateral.
    opt("layout", "side_width_pct", "ancho del panel lateral, 10-70 %; 0 = el del tema").check(Check::RangeOrTheme(10, 70)),
    opt("layout", "modules", "cajas del panel de arriba abajo (vacío = las del tema): header, plan, team, worktrees, diff, code, origin, asked, said, flows, swarm, activity, recap, log").check(Check::Modules),
    opt("layout", "side", "lado del panel del agente (info y respuestas): right o left; el tema no lo cambia").choices(&["right", "left"]),
    opt("layout", "tabs", "barra de pestañas: auto (la del tema), top o bottom").choices(&["auto", "top", "bottom"]),
    opt("layout", "frames", "contorno de cajas y chat: auto (el del tema), box, rule o bare").choices(&["auto", "box", "rule", "bare"]),
    opt("layout", "tree", "árbol lateral de proyectos y sesiones: auto (con 2+ sesiones si cabe), show o hide; Alt+P lo alterna").choices(&["auto", "show", "hide"]),
    opt("layout", "tree_width", "ancho del árbol lateral en columnas, 18-50").check(Check::Range(crate::config::TREE_WIDTH_MIN as i64, crate::config::TREE_WIDTH_MAX as i64)),
    // Tema y colores.
    opt("theme", "preset", "tema de toda la app (colores, fondo, marcos, textos y chat); Alt+T lo cambia al vuelo").choices(&crate::theme::NAMES),
    opt("theme", "accent", "color principal, #rrggbb; vacío = el del tema").check(Check::Color),
    opt("theme", "dim", "color secundario, #rrggbb; vacío = el del tema").check(Check::Color),
    opt("theme", "warn", "color de avisos, #rrggbb; vacío = el del tema").check(Check::Color),
    opt("theme", "error", "color de errores, #rrggbb; vacío = el del tema").check(Check::Color),
    opt("theme", "info", "color informativo, #rrggbb; vacío = el del tema").check(Check::Color),
    opt("theme", "magenta", "color del modelo y detalles, #rrggbb; vacío = el del tema").check(Check::Color),
    opt("theme", "border", "bordes de las cajas, #rrggbb; vacío = dim").check(Check::Color),
    opt("theme", "focus", "borde del panel con el foco, #rrggbb; vacío = accent").check(Check::Color),
    opt("theme", "muted", "texto secundario (rutas, log), #rrggbb; vacío = dim aclarado").check(Check::Color),
    opt("theme", "code_bg", "fondo de los bloques de código, #rrggbb; vacío = accent mezclado con el fondo").check(Check::Color),
    opt("theme", "add_bg", "fondo de las líneas añadidas de un diff, #rrggbb; vacío = derivado").check(Check::Color),
    opt("theme", "del_bg", "fondo de las líneas quitadas de un diff, #rrggbb; vacío = derivado").check(Check::Color),
    // Atajos.
    opt("keys", "new_session", "abre una sesión nueva").check(Check::Key),
    opt("keys", "close_tab", "cierra la pestaña activa").check(Check::Key),
    opt("keys", "next_tab", "pasa a la pestaña siguiente").check(Check::Key),
    opt("keys", "prev_tab", "pasa a la pestaña anterior").check(Check::Key),
    opt("keys", "next_project", "salta a la primera sesión del proyecto siguiente").check(Check::Key),
    opt("keys", "prev_project", "salta a la primera sesión del proyecto anterior").check(Check::Key),
    opt("keys", "toggle_tree", "muestra u oculta el árbol lateral de proyectos y lo guarda").check(Check::Key),
    opt("keys", "chat_mode", "cambia el modo del chat (zen, marcos, original)").check(Check::Key),
    opt("keys", "theme", "pasa al siguiente tema y lo guarda").check(Check::Key),
    opt("keys", "quit", "sale de la app").check(Check::Key),
    opt("keys", "interrupt", "interrumpe el turno en marcha").check(Check::Key),
    opt("keys", "perm_allow", "permite la petición de permiso visible").check(Check::Key),
    opt("keys", "perm_deny", "deniega la petición de permiso visible").check(Check::Key),
    opt("keys", "perm_mode", "pasa al siguiente modo disponible (mode_cycle)").check(Check::Key),
    opt("keys", "restart", "relanza el agente de una pestaña cuyo proceso terminó").check(Check::Key),
    opt("keys", "model", "pasa al siguiente modelo de model_cycle").check(Check::Key),
    opt("keys", "plans", "abre los planes guardados (~/.claude/plans y ~/.cursor/plans)").check(Check::Key),
    opt("keys", "docs", "abre la documentación del proyecto de la pestaña").check(Check::Key),
    opt("keys", "swarm", "abre el historial de rondas del swarm").check(Check::Key),
    opt("keys", "worktrees", "abre los worktrees del proyecto activo y sus cambios recientes").check(Check::Key),
    opt("keys", "paste_image", "adjunta la imagen del portapapeles").check(Check::Key),
    opt("keys", "copy_last", "copia la última respuesta al portapapeles").check(Check::Key),
    opt("keys", "search", "abre y cierra la búsqueda en el chat").check(Check::Key),
    opt("keys", "select_mode", "suelta el ratón para seleccionar texto con la terminal").check(Check::Key),
    opt("keys", "chat_up", "sube el chat una página").check(Check::Key),
    opt("keys", "chat_down", "baja el chat una página").check(Check::Key),
    opt("keys", "panel_up", "sube el panel lateral").check(Check::Key),
    opt("keys", "panel_down", "baja el panel lateral").check(Check::Key),
    opt("keys", "settings", "abre este panel CONFIG").check(Check::Key),
    opt("keys", "team_menu", "abre la lista de equipos multi-proyecto (teams.toml)").check(Check::Key),
    opt("keys", "missions", "abre equipos y misiones del servicio local").check(Check::Key),
    opt("keys", "team_send", "envía el mensaje a todas las pestañas del equipo activo").check(Check::Key),
    opt("keys", "rename_session", "renombra la pestaña activa").check(Check::Key),
    opt("keys", "goto_tab_modifier", "modificador que con un dígito 1-9 salta a esa pestaña: alt, ctrl o ctrl+alt").check(Check::KeyModifier),
    // Obsidian.
    opt("obsidian", "vault", "ruta absoluta de tu vault de Obsidian, donde la skill obsidian-docs documenta tus sistemas y tu operación; vacío = sin vault").check(Check::Vault),
    opt("obsidian", "carpeta", "subcarpeta de la vault que gestiona la skill; el resto de la vault no se toca").check(Check::Folder),
];

/// Metadatos de `section.key`: la entrada propia o, para un agente, la común.
pub fn meta(section: &str, key: &str) -> Option<&'static OptionMeta> {
    let own = OPTIONS.iter().find(|m| m.section == section && m.key == key);
    let is_agent = matches!(section, "claude" | "codex" | "cursor");
    own.or_else(|| if is_agent { OPTIONS.iter().find(|m| m.section == AGENT && m.key == key) } else { None })
}

/// Nombre visible de una sección.
pub fn section_label(section: &str) -> &'static str {
    SECTIONS.iter().find(|(s, _)| *s == section).map(|(_, l)| *l).unwrap_or("")
}

/// Textos de una lista TOML (los que no son texto se ignoran).
pub fn strings(value: &Value) -> Vec<&str> {
    value.as_array().map(|items| items.iter().filter_map(Value::as_str).collect()).unwrap_or_default()
}

/// Por qué un cambio quita protecciones al agente, si lo hace; solo cuenta lo que no estaba ya.
///
/// @param section sección de la opción.
/// @param key nombre de la opción.
/// @param value valor nuevo.
/// @param current valor vigente.
/// @returns el motivo legible, o `None` si el cambio no añade riesgo.
pub fn danger(section: &str, key: &str, value: &Value, current: &Value) -> Option<String> {
    let risky = |v: &str| DANGEROUS_VALUES.iter().any(|(s, k, d)| *s == section && *k == key && *d == v);
    let risky_cycle_mode = |v: &str| DANGEROUS_VALUES.iter().any(|(s, k, d)| *s == section && *k == "permission_mode" && *d == v);
    let before = strings(current);
    match (key, value) {
        (_, Value::String(v)) if risky(v) => Some(format!("{section}.{key} = {v} quita las protecciones del agente")),
        ("mode_cycle", Value::Array(_)) => strings(value).into_iter().find(|m| risky_cycle_mode(m) && !before.contains(m)).map(|m| format!("activar {m} permite que el agente ejecute sin pedir permiso")),
        ("extra_args", Value::Array(_)) => {
            let old = risky_args(&before);
            risky_args(&strings(value)).into_iter().find(|a| !old.contains(a)).map(|a| format!("«{a}» salta los permisos o el sandbox del agente"))
        }
        _ => None,
    }
}

/// Argumentos (o pares `opción valor`) de una lista que quitan protecciones.
///
/// Reconoce las banderas sueltas, `--opción valor`, `--opción=valor` y los `-c clave=valor` de Codex.
fn risky_args(args: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    for (i, arg) in args.iter().enumerate() {
        let (name, inline) = match arg.split_once('=') {
            Some((n, v)) if n.starts_with('-') => (n, Some(v)),
            _ => (*arg, None),
        };
        let next = inline.or_else(|| args.get(i + 1).copied()).unwrap_or_default();
        let risky = DANGEROUS_FLAGS.contains(&name)
            || (MODE_FLAGS.contains(&name) && risky_mode(next.trim_matches('"')))
            || (matches!(name, "-c" | "--config") && RISKY_OVERRIDES.contains(&next.replace(' ', "").as_str()));
        if risky {
            out.push(if inline.is_some() || DANGEROUS_FLAGS.contains(&name) { arg.to_string() } else { format!("{arg} {next}") });
        }
    }
    out
}

/// Valida un valor según su opción.
///
/// @param meta metadatos de la opción.
/// @param value valor nuevo.
/// @returns avisos que no impiden guardar.
/// @throws el motivo legible si el valor no es válido.
pub fn check_value(meta: &OptionMeta, value: &Value) -> Result<Vec<String>, String> {
    if !meta.multi && !meta.choices.is_empty() && !value.as_str().is_some_and(|v| meta.choices.contains(&v)) {
        return Err(format!("opciones: {}", meta.choices.join(", ")));
    }
    match meta.check {
        Check::None => Ok(Vec::new()),
        Check::Color => check_color(value).map(|()| Vec::new()),
        Check::Modules => check_modules(value).map(|()| Vec::new()),
        Check::Range(lo, hi) => check_range(value, lo, hi).map(|()| Vec::new()),
        Check::RangeOrTheme(..) if value.as_integer() == Some(0) => Ok(Vec::new()),
        Check::RangeOrTheme(lo, hi) => check_range(value, lo, hi).map_err(|e| format!("{e}, o 0 para el del tema")).map(|()| Vec::new()),
        Check::Pct => check_pct(value).map(|()| Vec::new()),
        Check::Command => check_command(value),
        Check::Dirs => Ok(missing_dirs(value)),
        Check::Vault => check_vault(value),
        Check::Folder => check_folder(value).map(|()| Vec::new()),
        Check::Key => KeySpec::parse(value.as_str().unwrap_or_default()).map(|_| Vec::new()),
        Check::KeyModifier => KeySpec::parse(&format!("{}+1", value.as_str().unwrap_or_default())).map(|_| Vec::new()).map_err(|_| "usa alt, ctrl o ctrl+alt".to_string()),
    }
}

fn check_color(value: &Value) -> Result<(), String> {
    let text = value.as_str().unwrap_or_default().trim();
    let hex = text.strip_prefix('#').unwrap_or(text);
    if text.is_empty() || (hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit())) { Ok(()) } else { Err(format!("«{text}» no es un color: usa #rrggbb, p. ej. #00ff9c")) }
}

fn check_modules(value: &Value) -> Result<(), String> {
    let names = strings(value);
    if let Some(bad) = names.iter().find(|n| !MODULES.contains(n)) {
        return Err(format!("«{bad}» no es una caja; usa: {}", MODULES.join(", ")));
    }
    match names.iter().enumerate().find(|(i, n)| names[..*i].contains(n)) {
        Some((_, dup)) => Err(format!("«{dup}» está repetida")),
        None => Ok(()),
    }
}

fn check_range(value: &Value, lo: i64, hi: i64) -> Result<(), String> {
    match value.as_integer() {
        Some(n) if (lo..=hi).contains(&n) => Ok(()),
        _ => Err(format!("usa un número entre {lo} y {hi}")),
    }
}

fn check_pct(value: &Value) -> Result<(), String> {
    match value.as_float() {
        Some(p) if p.is_finite() && (0.0..=100.0).contains(&p) => Ok(()),
        _ => Err("usa un porcentaje entre 0 y 100".into()),
    }
}

fn check_command(value: &Value) -> Result<Vec<String>, String> {
    let bin = value.as_str().unwrap_or_default().trim();
    if bin.is_empty() {
        return Err("indica el programa (nombre en el PATH o ruta)".into());
    }
    Ok(if command_exists(bin) { Vec::new() } else { vec![format!("aviso: «{bin}» no está en el PATH; la sesión fallará al lanzarse")] })
}

/// Si el programa existe: la ruta si trae `/`, si no en alguna carpeta del PATH.
fn command_exists(bin: &str) -> bool {
    if bin.contains('/') {
        return Path::new(bin).exists();
    }
    std::env::var_os("PATH").is_some_and(|paths| std::env::split_paths(&paths).any(|dir| dir.join(bin).is_file()))
}

/// Valida la ruta de la vault: vacía vale (sin vault); si no, absoluta y existente.
///
/// @param value ruta escrita por el usuario.
/// @returns avisos (p. ej. la carpeta no tiene `.obsidian`), que no impiden guardar.
/// @throws el motivo legible si la ruta no es absoluta o no es una carpeta.
fn check_vault(value: &Value) -> Result<Vec<String>, String> {
    let text = value.as_str().unwrap_or_default().trim();
    if text.is_empty() {
        return Ok(Vec::new());
    }
    let path = Path::new(text);
    if !path.is_absolute() {
        return Err("usa una ruta absoluta, p. ej. /home/tu-usuario/vault".into());
    }
    if !path.is_dir() {
        return Err(format!("la carpeta {text} no existe"));
    }
    Ok(if path.join(".obsidian").is_dir() { Vec::new() } else { vec![format!("aviso: {text} no tiene .obsidian; ábrela una vez en Obsidian para que sea una vault")] })
}

/// Valida el nombre de la carpeta gestionada dentro de la vault.
///
/// @param value nombre escrito por el usuario.
/// @throws el motivo legible si está vacío, trae separadores o es `.`/`..`.
fn check_folder(value: &Value) -> Result<(), String> {
    let text = value.as_str().unwrap_or_default().trim();
    let invalid = text.is_empty() || text == "." || text == ".." || text.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']);
    if invalid { Err("usa un nombre de carpeta simple, sin rutas ni caracteres como / \\ : * ? \" < > |".into()) } else { Ok(()) }
}

fn missing_dirs(value: &Value) -> Vec<String> {
    strings(value).into_iter().filter(|d| !Path::new(d).is_dir()).map(|d| format!("aviso: la carpeta {d} no existe")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &str) -> Value {
        Value::String(v.into())
    }

    fn list(items: &[&str]) -> Value {
        Value::Array(items.iter().map(|i| s(i)).collect())
    }

    #[test]
    fn busca_la_entrada_propia_y_la_comun_de_los_agentes() {
        assert_eq!(meta("codex", "sandbox").map(|m| m.choices), Some(SANDBOXES));
        assert_eq!(meta("cursor", "extra_args").map(|m| m.apply), Some(Apply::NewSessions), "común a los agentes");
        assert!(meta("claude", "mode_cycle").is_some_and(|m| m.multi));
        assert!(meta("ui", "extra_args").is_none(), "la entrada común no vale fuera de los agentes");
    }

    #[test]
    fn valida_la_vault_de_obsidian_y_su_carpeta() {
        let m = |k: &str| *meta("obsidian", k).expect("meta");
        let dir = std::env::temp_dir().join(format!("vault-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".obsidian")).unwrap();
        let plain = std::env::temp_dir().join(format!("vault-plain-{}", std::process::id()));
        std::fs::create_dir_all(&plain).unwrap();
        let path = |p: &std::path::Path| s(p.to_str().unwrap());
        assert!(check_value(&m("vault"), &s("")).unwrap().is_empty(), "vacío = sin vault");
        assert!(check_value(&m("vault"), &path(&dir)).unwrap().is_empty());
        assert_eq!(check_value(&m("vault"), &path(&plain)).unwrap().len(), 1, "sin .obsidian solo avisa");
        assert!(check_value(&m("vault"), &s("relativa/vault")).is_err());
        assert!(check_value(&m("vault"), &s("/ruta/que/no/existe-xyz")).is_err());
        assert!(check_value(&m("carpeta"), &s("Agent Team")).is_ok());
        for bad in ["", "..", "a/b", "../x", "a|b"] {
            assert!(check_value(&m("carpeta"), &s(bad)).is_err(), "{bad:?} no vale");
        }
        std::fs::remove_dir_all(dir).unwrap();
        std::fs::remove_dir_all(plain).unwrap();
    }

    #[test]
    fn valida_colores_cajas_rangos_y_porcentajes() {
        let m = |s: &str, k: &str| *meta(s, k).expect("meta");
        assert!(check_value(&m("theme", "accent"), &s("#00ff9c")).is_ok());
        assert!(check_value(&m("theme", "border"), &s("")).is_ok(), "vacío = derivado");
        assert!(check_value(&m("theme", "accent"), &s("ab€c")).is_err());
        assert!(check_value(&m("layout", "modules"), &list(&["header", "log"])).is_ok());
        assert!(check_value(&m("layout", "modules"), &list(&["header", "nada"])).is_err());
        assert!(check_value(&m("layout", "modules"), &list(&["log", "log"])).is_err());
        assert!(check_value(&m("layout", "modules"), &list(&[])).is_ok(), "vacío = las del tema");
        assert!(check_value(&m("layout", "side_width_pct"), &Value::Integer(99)).is_err());
        assert!(check_value(&m("layout", "side_width_pct"), &Value::Integer(0)).is_ok(), "0 = el del tema");
        assert!(check_value(&m("layout", "side_width_pct"), &Value::Integer(5)).is_err());
        assert!(check_value(&m("claude", "max_sessions"), &Value::Integer(0)).is_err());
        assert!(check_value(&m("ui", "context_hot_pct"), &Value::Float(f64::NAN)).is_err());
        assert!(check_value(&m("claude", "bin"), &s(" ")).is_err());
        assert!(check_value(&m("keys", "quit"), &s("q")).is_err(), "taparía el tecleo");
        assert!(check_value(&m("keys", "goto_tab_modifier"), &s("ctrl")).is_ok());
        assert!(check_value(&m("claude", "plan_approve_mode"), &s("bypassPermissions")).is_err(), "solo valores de la lista");
    }

    #[test]
    fn avisa_del_riesgo_solo_si_es_nuevo() {
        assert!(danger("claude", "permission_mode", &s("bypassPermissions"), &s("auto")).is_some());
        assert!(danger("claude", "permission_mode", &s("plan"), &s("auto")).is_none());
        assert!(danger("codex", "mode_cycle", &list(&["untrusted", "never"]), &list(&["untrusted"])).is_some());
        assert!(danger("codex", "mode_cycle", &list(&["never"]), &list(&["untrusted", "never"])).is_none(), "ya estaba");
        assert!(danger("claude", "extra_args", &list(&["--dangerously-skip-permissions"]), &list(&[])).is_some());
    }

    #[test]
    fn reconoce_argumentos_que_quitan_protecciones() {
        let found = |args: &[&str]| !risky_args(args).is_empty();
        assert!(found(&["--permission-mode", "bypassPermissions"]));
        assert!(found(&["--permission-mode=bypassPermissions"]));
        assert!(found(&["--dangerously-skip-permissions=true"]));
        assert!(found(&["-s", "danger-full-access"]));
        assert!(found(&["-a", "never"]));
        assert!(found(&["-c", "approval_policy=never"]));
        assert!(found(&["-f"]));
        assert!(!found(&["--add-dir", "/ruta", "--permission-mode", "plan"]));
        assert!(found(&["--approve-mcps"]));
    }
}
