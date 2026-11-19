//! Chat de la sesión (columna izquierda) en tres modos, como `/chat` del mod v1.0.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::rc::Rc;

use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};

use super::boxes::kind_style;
use super::panel::{mini_box, truncate_line};
use crate::config::Theme;
use crate::markdown::{MdTheme, render, wrap_spans};
use crate::model::{ChatItem, State, ToolStatus};
use crate::robots::mini_robot;

/// Cómo se dibuja el chat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatMode {
    /// Respuestas plegadas a una línea y herramientas ocultas salvo errores.
    Zen,
    /// Respuestas enmarcadas y herramientas como insignias (antes `hacker`).
    Marcos,
    /// Texto corrido sin marcos.
    Original,
}

impl ChatMode {
    /// Lee el modo ya resuelto (`Config::chat_mode_name`); un valor desconocido da `Marcos`.
    pub fn parse(name: &str) -> ChatMode {
        match name {
            "zen" => ChatMode::Zen,
            "original" => ChatMode::Original,
            _ => ChatMode::Marcos,
        }
    }

    /// Siguiente modo del ciclo zen → marcos → original.
    pub fn next(self) -> ChatMode {
        match self {
            ChatMode::Zen => ChatMode::Marcos,
            ChatMode::Marcos => ChatMode::Original,
            ChatMode::Original => ChatMode::Zen,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ChatMode::Zen => "zen",
            ChatMode::Marcos => "marcos",
            ChatMode::Original => "original",
        }
    }
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Líneas en blanco tras un mensaje, según la densidad del tema.
fn gap(t: &Theme) -> impl Iterator<Item = Line<'static>> {
    std::iter::repeat_n(Line::from(""), t.look.structure.msg_gap as usize)
}

fn user_lines(text: &str, t: &Theme, width: usize) -> Vec<Line<'static>> {
    let spans = [Span::styled(format!("{} {text}", t.look.user), fg(t.info))];
    wrap_spans(&spans, width)
}

fn assistant(text: &str, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize) -> Vec<Line<'static>> {
    match mode {
        ChatMode::Zen => {
            let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
            let more = text.lines().filter(|l| !l.trim().is_empty()).count().saturating_sub(1);
            let suffix = if more > 0 { format!(" (+{more} líneas)") } else { String::new() };
            vec![truncate_line(Line::from(vec![Span::styled(format!("{} ", t.look.glyphs.zen), fg(t.accent)), Span::raw(first.to_string()), Span::styled(suffix, fg(t.dim))]), width)]
        }
        ChatMode::Marcos => mini_box(t.look.assistant, t.accent, render(text, width.saturating_sub(4), md), width, t.look.pane),
        ChatMode::Original => render(text, width, md),
    }
}

/// Bienvenida de un chat vacío: con qué se habla, dónde y cómo empezar.
fn welcome(state: &State, t: &Theme) -> Vec<Line<'static>> {
    let model = if state.model.is_empty() { "iniciando…".to_string() } else { state.model.strip_prefix("claude-").unwrap_or(&state.model).to_string() };
    let tip = |key: &str, what: &str| vec![Span::styled(format!("  {key} "), fg(t.accent).add_modifier(Modifier::BOLD)), Span::styled(what.to_string(), fg(t.muted))];
    vec![
        Line::from(vec![Span::styled(format!("{} sesión lista · ", t.look.glyphs.idle), fg(t.accent)), Span::styled(model, fg(t.magenta).add_modifier(Modifier::BOLD)), Span::styled(format!(" · {}", state.cwd), fg(t.muted))]),
        Line::from(""),
        Line::from(tip("Enter", "envía · Ctrl+J salto de línea · ↑ repite lo anterior")),
        Line::from(tip("/", "comandos y skills de la sesión")),
        Line::from(tip("@", "menciona un archivo del proyecto")),
        Line::from(tip(t.look.glyphs.attach, "arrastra o pega una imagen para adjuntarla")),
        Line::from(""),
    ]
}

/// Búsqueda en el chat abierta con `keys.search`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ChatSearch {
    pub query: String,
    /// Coincidencia elegida contando desde la más reciente (0 = la última).
    pub back: usize,
    /// Si hay que desplazar el chat hasta la coincidencia elegida en el próximo cuadro.
    pub jump: bool,
    /// Coincidencias del último cuadro (para el pie: «2/5»).
    pub total: usize,
}

/// Texto plano de una línea.
fn plain(line: &Line) -> String {
    line.spans.iter().map(|s| s.content.as_ref()).collect()
}

/// Resalta las líneas que coinciden; la elegida, más fuerte.
///
/// @param hits líneas que coinciden, en orden.
/// @param current línea elegida.
pub fn highlight(lines: &mut [Line<'static>], hits: &[usize], current: Option<usize>, t: &Theme) {
    for &i in hits {
        let style = if Some(i) == current { Style::default().fg(t.warn).add_modifier(Modifier::REVERSED | Modifier::BOLD) } else { Style::default().add_modifier(Modifier::UNDERLINED) };
        if let Some(line) = lines.get_mut(i) {
            for span in &mut line.spans {
                span.style = span.style.patch(style);
            }
        }
    }
}

/// Lo ya dibujado del chat, para que un cuadro cueste lo visible y no todo el historial.
///
/// - `entries`: respuestas convertidas por hash de su texto (se vacía si cambian ancho o modo y solo guarda las que siguen en el chat).
/// - `body`: todas las líneas del chat, rearmadas solo cuando cambia su huella.
/// - `stream`: parte estable del texto en streaming ya convertida.
/// - `plain`: texto en minúsculas del cuerpo, para la búsqueda.
#[derive(Debug, Default)]
pub struct ChatCache {
    width: usize,
    mode: Option<ChatMode>,
    /// Tema con el que se convirtieron las respuestas (si cambia, se vuelven a convertir).
    theme: String,
    entries: HashMap<u64, Rc<[Line<'static>]>>,
    fingerprint: Option<u64>,
    body: Rc<Vec<Line<'static>>>,
    stream: Option<(u64, Vec<Line<'static>>)>,
    plain: Option<(u64, Vec<String>)>,
}

impl ChatCache {
    /// Suelta todo lo guardado (pestañas que no están a la vista no necesitan su chat dibujado).
    pub fn release(&mut self) {
        if self.fingerprint.is_some() || !self.entries.is_empty() {
            *self = ChatCache::default();
        }
    }

    fn hash(text: &str) -> u64 {
        let mut h = DefaultHasher::new();
        text.hash(&mut h);
        h.finish()
    }
}

/// Elementos finales cuyo texto se compara completo en la huella (lo que cambia suele estar al final).
const FINGERPRINT_TAIL: usize = 2;

/// Huella barata del chat: forma de cada elemento (tipo, largos, estado) y el contenido de los últimos.
///
/// Recorre el chat sin copiar ni dibujar nada; con 500 elementos son microsegundos. Incluye el tema: cambiar los
/// colores en CONFIG redibuja con los nuevos.
fn fingerprint(state: &State, width: usize, mode: ChatMode, t: &Theme) -> u64 {
    let mut h = DefaultHasher::new();
    (width, mode.label(), state.trimmed, state.chat.len(), format!("{t:?}")).hash(&mut h);
    for item in &state.chat {
        match item {
            ChatItem::User(text) => (0u8, text.len()).hash(&mut h),
            ChatItem::Assistant(text) => (1u8, text.len()).hash(&mut h),
            ChatItem::Note(text) => (2u8, text.len()).hash(&mut h),
            ChatItem::Error(text) => (3u8, text.len()).hash(&mut h),
            ChatItem::Tool { label, status, detail, .. } => (4u8, label.len(), *status as u8, detail.len()).hash(&mut h),
            ChatItem::Thinking(text) => (5u8, text.len()).hash(&mut h),
        }
    }
    for item in state.chat.iter().rev().take(FINGERPRINT_TAIL) {
        format!("{item:?}").hash(&mut h);
    }
    h.finish()
}

/// Líneas de un elemento del chat (las respuestas, desde la caché).
fn item_lines(item: &ChatItem, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache, previous: &mut HashMap<u64, Rc<[Line<'static>]>>) -> Vec<Line<'static>> {
    match item {
        ChatItem::User(text) => {
            let mut out = user_lines(text, t, width);
            out.extend(gap(t));
            out
        }
        ChatItem::Assistant(text) => {
            let key = ChatCache::hash(text);
            let rendered = match cache.entries.get(&key) {
                Some(lines) => Rc::clone(lines),
                None => {
                    let lines = previous.remove(&key).unwrap_or_else(|| assistant(text, mode, t, md, width).into());
                    cache.entries.insert(key, Rc::clone(&lines));
                    lines
                }
            };
            let mut out = rendered.to_vec();
            out.extend(gap(t));
            out
        }
        ChatItem::Tool { label, kind, status, detail, .. } => {
            if mode == ChatMode::Zen && *status != ToolStatus::Failed && *status != ToolStatus::Running {
                return Vec::new();
            }
            let (icon, tag, color) = kind_style(*kind, t);
            let g = t.look.glyphs;
            let mark = match status {
                ToolStatus::Running => ("…", t.warn),
                ToolStatus::Done => (g.ok, t.dim),
                ToolStatus::Failed => (g.fail, t.error),
            };
            let indent = " ".repeat(t.look.structure.tool_indent as usize);
            let mut out = vec![truncate_line(
                Line::from(vec![Span::styled(format!("{indent}[{icon} {tag}] "), fg(color)), Span::styled(label.clone(), fg(t.dim)), Span::styled(format!(" {}", mark.0), fg(mark.1))]),
                width,
            )];
            out.extend(detail.lines().map(|line| truncate_line(Line::from(vec![Span::styled(format!("{indent}   ▏ "), fg(t.error)), Span::styled(line.to_string(), fg(t.dim))]), width)));
            out
        }
        ChatItem::Thinking(_) if mode == ChatMode::Zen => Vec::new(),
        ChatItem::Thinking(text) => vec![truncate_line(Line::from(Span::styled(format!("· razonamiento ({} líneas)", text.lines().count().max(1)), fg(t.dim))), width)],
        // Compatibilidad con historiales que guardaban el estado transitorio como nota.
        ChatItem::Note(text) if text == "requesting" => Vec::new(),
        ChatItem::Note(text) => vec![Line::from(Span::styled(format!("· {text}"), fg(t.warn)))],
        ChatItem::Error(text) => text
            .lines()
            .enumerate()
            .map(|(i, line)| {
                let lead = if i == 0 { format!("▌ {} ", t.look.glyphs.fail) } else { "▌   ".to_string() };
                Line::from(vec![Span::styled(lead, fg(t.error)), Span::styled(line.to_string(), fg(t.error).add_modifier(Modifier::BOLD))])
            })
            .collect(),
    }
}

/// Rearma el cuerpo del chat si cambió su huella (o el ancho o el modo).
fn refresh_body(state: &State, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache) {
    let fp = fingerprint(state, width, mode, t);
    if cache.fingerprint == Some(fp) {
        return;
    }
    let mut previous = std::mem::take(&mut cache.entries);
    let theme = format!("{t:?}");
    if cache.width != width || cache.mode != Some(mode) || cache.theme != theme {
        cache.theme = theme;
        previous.clear();
        cache.width = width;
        cache.mode = Some(mode);
        cache.stream = None;
    }
    let mut body: Vec<Line<'static>> = Vec::new();
    if state.trimmed > 0 {
        body.push(Line::from(Span::styled(format!("· {} mensajes anteriores no se muestran (tope de {})", state.trimmed, crate::model::MAX_CHAT), fg(t.muted))));
    }
    for item in &state.chat {
        body.extend(item_lines(item, mode, t, md, width, cache, &mut previous));
    }
    cache.body = Rc::new(body);
    cache.fingerprint = Some(fp);
    cache.plain = None;
}

/// Fin de la parte estable de un texto en streaming: tras la última línea en blanco fuera de un bloque de código.
fn stable_prefix_len(text: &str) -> usize {
    let mut in_code = false;
    let mut offset = 0;
    let mut stable = 0;
    for line in text.split_inclusive('\n') {
        offset += line.len();
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_code = !in_code;
        }
        if !in_code && line.trim().is_empty() && line.ends_with('\n') {
            stable = offset;
        }
    }
    stable
}

/// Texto en streaming: los párrafos cerrados salen de la caché y solo se reinterpreta el último.
fn stream_lines(text: &str, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache) -> Vec<Line<'static>> {
    let mode = if mode == ChatMode::Zen { ChatMode::Original } else { mode };
    let inner = if mode == ChatMode::Marcos { width.saturating_sub(4) } else { width };
    let cut = stable_prefix_len(text);
    let key = ChatCache::hash(&text[..cut]) ^ (inner as u64).rotate_left(32);
    let stable = match &cache.stream {
        Some((k, lines)) if *k == key => lines.clone(),
        _ => {
            let lines = if cut == 0 { Vec::new() } else { render(&text[..cut], inner, md) };
            cache.stream = Some((key, lines.clone()));
            lines
        }
    };
    let mut body = stable;
    if !body.is_empty() {
        body.push(Line::from(""));
    }
    body.extend(render(&format!("{}{}", &text[cut..], t.look.motion.cursor[0]), inner, md));
    match mode {
        ChatMode::Marcos => mini_box(t.look.assistant, t.accent, body, width, t.look.pane),
        _ => body,
    }
}

/// Lo que cambia en cada cuadro bajo el cuerpo: bienvenida, texto en streaming o el robot trabajando.
fn tail_lines(state: &State, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache) -> Vec<Line<'static>> {
    if !state.thinking.is_empty() {
        let preview: String = state.thinking.chars().take(240).collect();
        return vec![Line::from(vec![
            Span::styled("💭 ", fg(t.dim)),
            Span::styled(preview, fg(t.dim).add_modifier(Modifier::ITALIC)),
        ])];
    }
    if !state.streaming.is_empty() {
        return stream_lines(&state.streaming, mode, t, md, width, cache);
    }
    cache.stream = None;
    if state.busy {
        let m = t.look.motion;
        let robot = match m.mascot {
            Some(mascot) => mini_robot(mascot, m.step(state.frame), state.current_action().is_some()),
            None => m.spin(state.frame).to_string(),
        };
        let label = if state.requesting { "consultando modelo…" } else { "trabajando…" };
        return vec![Line::from(vec![Span::styled(format!("{robot} "), fg(t.accent)), Span::styled(label, fg(t.dim).add_modifier(Modifier::ITALIC))])];
    }
    if state.chat.is_empty() { welcome(state, t) } else { Vec::new() }
}

/// Líneas del chat listas para mostrar: el cuerpo compartido (caché) y la cola que cambia cada cuadro.
pub struct ChatView {
    pub body: Rc<Vec<Line<'static>>>,
    pub tail: Vec<Line<'static>>,
}

impl ChatView {
    pub fn len(&self) -> usize {
        self.body.len() + self.tail.len()
    }

    /// Copia solo las líneas `[start, start + n)`.
    pub fn window(&self, start: usize, n: usize) -> Vec<Line<'static>> {
        self.body.iter().chain(self.tail.iter()).skip(start).take(n).cloned().collect()
    }
}

/// Chat de la sesión para dibujar, reutilizando lo que no cambió desde el cuadro anterior.
///
/// @param state estado de la sesión.
/// @param mode modo del chat.
/// @param t colores.
/// @param md estilos de Markdown.
/// @param width ancho disponible.
/// @param cache caché de la pestaña; se actualiza.
pub fn view(state: &State, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache) -> ChatView {
    refresh_body(state, mode, t, md, width, cache);
    let tail = tail_lines(state, mode, t, md, width, cache);
    ChatView { body: Rc::clone(&cache.body), tail }
}

/// Índices de las líneas del chat que contienen `query`; el texto del cuerpo se prepara una vez por versión del chat.
pub fn view_hits(view: &ChatView, query: &str, cache: &mut ChatCache) -> Vec<usize> {
    let wanted = query.trim().to_lowercase();
    if wanted.is_empty() {
        return Vec::new();
    }
    let fp = cache.fingerprint.unwrap_or_default();
    if cache.plain.as_ref().is_none_or(|(k, _)| *k != fp) {
        cache.plain = Some((fp, view.body.iter().map(|l| plain(l).to_lowercase()).collect()));
    }
    let body = cache.plain.as_ref().map(|(_, p)| p.as_slice()).unwrap_or_default();
    let tail = view.tail.iter().map(|l| plain(l).to_lowercase());
    body.iter().cloned().chain(tail).enumerate().filter(|(_, l)| l.contains(&wanted)).map(|(i, _)| i).collect()
}

/// Todas las líneas del chat (solo para las pruebas; al dibujar se usa `view` y se copia lo visible).
#[cfg(test)]
pub fn lines(state: &State, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache) -> Vec<Line<'static>> {
    let v = view(state, mode, t, md, width, cache);
    v.window(0, v.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text_of(lines: &[Line]) -> String {
        lines.iter().map(|l| l.spans.iter().map(|s| s.content.as_ref()).collect::<String>()).collect::<Vec<_>>().join("\n")
    }

    #[test]
    fn la_cache_da_lo_mismo_se_poda_y_se_invalida_con_el_ancho() {
        let t = Theme::mono();
        let md = super::super::md_theme(&t);
        let mut s = State::default();
        for i in 0..300 {
            s.chat.push(ChatItem::Assistant(format!("## Respuesta {i}\n\n- **uno** `código`\n- dos\n\n```rust\nfn f() {{}}\n```")));
        }
        let mut cache = ChatCache::default();
        let start = std::time::Instant::now();
        let first = lines(&s, ChatMode::Marcos, &t, &md, 80, &mut cache);
        let cold = start.elapsed();
        let start = std::time::Instant::now();
        let second = lines(&s, ChatMode::Marcos, &t, &md, 80, &mut cache);
        let warm = start.elapsed();
        println!("en frío {cold:?} · con caché {warm:?}");
        assert_eq!(text_of(&first), text_of(&second));
        assert_eq!(cache.entries.len(), 300);
        s.chat.drain(..200);
        lines(&s, ChatMode::Marcos, &t, &md, 80, &mut cache);
        assert_eq!(cache.entries.len(), 100, "solo guarda lo que sigue en el chat");
        let narrow = lines(&s, ChatMode::Marcos, &t, &md, 40, &mut cache);
        assert_eq!(text_of(&narrow), text_of(&lines(&s, ChatMode::Marcos, &t, &md, 40, &mut ChatCache::default())));
    }

    #[test]
    fn un_cuadro_sin_cambios_no_rearma_el_cuerpo_y_un_cambio_de_estado_si() {
        let t = Theme::mono();
        let md = super::super::md_theme(&t);
        let mut s = State::default();
        for i in 0..500 {
            s.chat.push(ChatItem::Assistant(format!("respuesta {i}\n\n```rust\nfn f() {{}}\n```")));
        }
        s.chat.push(ChatItem::Tool { id: "t".into(), name: "Bash".into(), label: "ejecutando".into(), kind: crate::model::Kind::Shell, status: ToolStatus::Running, detail: String::new() });
        let mut cache = ChatCache::default();
        let first = view(&s, ChatMode::Marcos, &t, &md, 80, &mut cache);
        let start = std::time::Instant::now();
        let again = view(&s, ChatMode::Marcos, &t, &md, 80, &mut cache);
        let warm = start.elapsed();
        println!("cuadro sin cambios con 500 respuestas: {warm:?}");
        assert!(Rc::ptr_eq(&first.body, &again.body), "el cuerpo se reutiliza tal cual");
        if let Some(ChatItem::Tool { status, .. }) = s.chat.iter_mut().find(|c| matches!(c, ChatItem::Tool { .. })) {
            *status = ToolStatus::Failed;
        }
        let changed = view(&s, ChatMode::Marcos, &t, &md, 80, &mut cache);
        assert!(!Rc::ptr_eq(&first.body, &changed.body));
        assert!(text_of(&changed.window(changed.len() - 2, 2)).contains('✗'), "el cambio de estado se ve");
    }

    #[test]
    fn el_streaming_solo_reinterpreta_el_ultimo_parrafo_y_da_lo_mismo() {
        let t = Theme::mono();
        let md = super::super::md_theme(&t);
        let mut s = State::default();
        s.busy = true;
        s.streaming = "# Título\n\nprimer párrafo\n\n```rust\nlet a = 1;\n\nlet b = 2;\n".to_string();
        assert_eq!(stable_prefix_len(&s.streaming), "# Título\n\nprimer párrafo\n\n".len(), "una línea en blanco dentro del código no corta");
        let mut cache = ChatCache::default();
        let incremental = lines(&s, ChatMode::Original, &t, &md, 60, &mut cache);
        let text = text_of(&incremental);
        assert!(text.contains("Título") && text.contains("let b = 2;") && text.ends_with('█'), "{text}");
        assert!(cache.stream.is_some());
        s.streaming.push_str("let c = 3;");
        let next = lines(&s, ChatMode::Original, &t, &md, 60, &mut cache);
        assert!(text_of(&next).contains("let c = 3;█"));
        s.streaming.clear();
        s.busy = false;
        s.chat.push(ChatItem::Assistant("fin".into()));
        lines(&s, ChatMode::Original, &t, &md, 60, &mut cache);
        assert!(cache.stream.is_none(), "al cerrar el turno se suelta");
    }

    #[test]
    fn requesting_es_un_indicador_temporal_sin_notas_amarillas() {
        use crate::event::Event;
        let t = Theme::mono();
        let md = super::super::md_theme(&t);
        for mode in [ChatMode::Zen, ChatMode::Marcos, ChatMode::Original] {
            let mut s = State::default();
            s.user_sent("hola");
            s.chat.push(ChatItem::Note("requesting".into()));
            s.chat.push(ChatItem::Note("aviso importante".into()));
            let count = s.chat.len();
            for _ in 0..10 { s.apply(Event::Status("requesting".into())); }
            assert_eq!(s.chat.len(), count, "no acumula estados en el historial");
            let mut cache = ChatCache::default();
            let pending = view(&s, mode, &t, &md, 60, &mut cache);
            assert!(!text_of(&pending.body).contains("requesting"));
            assert!(text_of(&pending.body).contains("aviso importante"));
            assert_eq!(pending.tail.len(), 1);
            assert!(text_of(&pending.tail).contains("consultando modelo…"));
            assert_eq!(pending.tail[0].spans.last().unwrap().style.fg, Some(t.dim));
            s.apply(Event::TextDelta { parent: None, text: "Respuesta".into() });
            assert!(!s.requesting);
            let streaming = view(&s, mode, &t, &md, 60, &mut cache);
            assert!(!text_of(&streaming.tail).contains("consultando modelo"));
            assert!(text_of(&streaming.tail).contains("Respuesta"));
            s.apply(Event::Status("requesting".into()));
            s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "end_turn".into(), duration_ms: 0, context_window: 0, usage: Default::default() });
            assert!(!s.requesting);
            assert!(view(&s, mode, &t, &md, 60, &mut cache).tail.is_empty());
        }
    }
}
