//! Markdown (CommonMark + GFM) a un AST compacto y serializable. Nunca produce HTML: la UI pinta
//! nodos con componentes, sin `{@html}`.
//!
//! Los enlaces e imágenes con esquemas no permitidos (`javascript:`, `data:`, `file:`...) se
//! degradan a texto. Los bloques de código sin cerrar (`closed: false`) permiten no resaltar
//! mientras el texto aún se está recibiendo.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::num::NonZeroUsize;
use std::sync::{Arc, Mutex};

use lru::LruCache;
use pulldown_cmark::{Alignment, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Entradas del caché de documentos renderizados.
pub const CACHE_ENTRIES: usize = 256;
/// Tamaño máximo de un documento (en bytes) que se acepta renderizar.
pub const MAX_DOCUMENT_BYTES: usize = 1024 * 1024;
/// Anidamiento máximo de contenedores; lo que excede se aplana en el contenedor actual.
const MAX_DEPTH: usize = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Align {
    Left,
    Right,
    Center,
}

/// Versión del contrato del AST (`MD_AST_VERSION` en `ui/src/lib/md/ast.ts`).
pub const MD_AST_VERSION: u32 = 1;

fn default_true() -> bool {
    true
}

fn is_true(value: &bool) -> bool {
    *value
}

fn is_empty_blocks(blocks: &[Block]) -> bool {
    blocks.is_empty()
}

/// Nodo en línea. `t` es la etiqueta; `v` el texto; `c` los hijos. Los campos opcionales se omiten.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum Inline {
    Text { v: String },
    Code { v: String },
    Strong { c: Vec<Inline> },
    Em { c: Vec<Inline> },
    Del { c: Vec<Inline> },
    Link {
        href: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        title: Option<String>,
        c: Vec<Inline>,
    },
    /// La UI no descarga imágenes: muestra `alt`.
    Img { alt: String, src: String },
    /// Salto de línea duro.
    Br,
}

/// Elemento de lista: contenido en línea del primer párrafo y bloques anidados en `sub`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ListItem {
    pub c: Vec<Inline>,
    /// Casilla de tarea (`- [x]`); omitido si no lo es.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub task: Option<bool>,
    #[serde(default, skip_serializing_if = "is_empty_blocks")]
    pub sub: Vec<Block>,
}

/// Bloque del documento.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum Block {
    P { c: Vec<Inline> },
    H { level: u8, c: Vec<Inline> },
    /// `closed` se omite cuando el bloque está cerrado; `false` marca un bloque aún en streaming.
    Code {
        lang: String,
        text: String,
        #[serde(default = "default_true", skip_serializing_if = "is_true")]
        closed: bool,
    },
    List {
        ordered: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        start: Option<u64>,
        items: Vec<ListItem>,
    },
    Table { head: Vec<Vec<Inline>>, align: Vec<Align>, rows: Vec<Vec<Vec<Inline>>> },
    Quote { c: Vec<Block> },
    Hr,
}

/// Documento tal como viaja por IPC.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct MarkdownDoc {
    pub v: u32,
    pub blocks: Vec<Block>,
}

/// Destinos permitidos (misma regla que `isSafeHref` de la UI): `http(s)`, `mailto:`, rutas absolutas
/// del sitio (`/x`, nunca `//host`) y anclas (`#x`). Cualquier otro esquema o ruta relativa se degrada a texto.
pub fn is_safe_url(url: &str, allow_mailto: bool) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    if lower.is_empty() || lower.chars().any(|c| c.is_control()) {
        return false;
    }
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || (allow_mailto && lower.starts_with("mailto:"))
        || lower.starts_with('#')
        || (lower.starts_with('/') && !lower.starts_with("//"))
}

enum Kind {
    Root,
    Paragraph,
    Heading(u8),
    Code { lang: String, fenced: Option<(char, usize)>, text: String },
    Quote,
    List { ordered: bool, start: Option<u64> },
    Item { checked: Option<bool> },
    Table { align: Vec<Align> },
    TableHead,
    TableRow,
    TableCell,
    Strong,
    Em,
    Del,
    Link { href: String, title: Option<String> },
    Image { src: String },
    /// Bloque HTML: se muestra como texto, sin el salto de línea final.
    HtmlBlock,
    /// Contenedor que superó `MAX_DEPTH`: su contenido sube al padre sin envoltorio.
    Flat,
}

#[derive(Default)]
struct Collected {
    blocks: Vec<Block>,
    inlines: Vec<Inline>,
    items: Vec<ListItem>,
    cells: Vec<Vec<Inline>>,
    rows: Vec<Vec<Vec<Inline>>>,
    head: Vec<Vec<Inline>>,
}

struct Frame {
    kind: Kind,
    got: Collected,
}

impl Frame {
    fn new(kind: Kind) -> Self {
        Self { kind, got: Collected::default() }
    }
}

struct Builder {
    stack: Vec<Frame>,
}

impl Builder {
    fn new() -> Self {
        Self { stack: vec![Frame::new(Kind::Root)] }
    }

    fn top(&mut self) -> &mut Frame {
        self.stack.last_mut().expect("la raíz nunca se desapila")
    }

    fn push(&mut self, kind: Kind) {
        let kind = if self.stack.len() >= MAX_DEPTH { Kind::Flat } else { kind };
        self.stack.push(Frame::new(kind));
    }

    /// Cierra bloques de párrafo implícitos: el texto suelto de una lista compacta pasa a `P`.
    fn flush_inlines(frame: &mut Frame) {
        if !frame.got.inlines.is_empty() && matches!(frame.kind, Kind::Item { .. } | Kind::Quote | Kind::Root | Kind::Flat) {
            let c = std::mem::take(&mut frame.got.inlines);
            frame.got.blocks.push(Block::P { c });
        }
    }

    fn text(&mut self, value: &str) {
        let frame = self.top();
        if let Kind::Code { text, .. } = &mut frame.kind {
            text.push_str(value);
            return;
        }
        if let Some(Inline::Text { v }) = frame.got.inlines.last_mut() {
            v.push_str(value);
        } else {
            frame.got.inlines.push(Inline::Text { v: value.to_owned() });
        }
    }

    fn inline(&mut self, node: Inline) {
        self.top().got.inlines.push(node);
    }

    fn block(&mut self, block: Block) {
        let frame = self.top();
        Self::flush_inlines(frame);
        frame.got.blocks.push(block);
    }

    fn pop(&mut self, source: &str, range: &std::ops::Range<usize>) {
        if self.stack.len() <= 1 {
            return;
        }
        let mut frame = self.stack.pop().expect("longitud comprobada");
        Self::flush_inlines(&mut frame);
        let Collected { blocks, inlines, items, cells, rows, head } = frame.got;
        match frame.kind {
            Kind::Root => {}
            Kind::Paragraph => self.block(Block::P { c: inlines }),
            Kind::HtmlBlock => {
                let mut c = inlines;
                if let Some(Inline::Text { v }) = c.last_mut() {
                    v.truncate(v.trim_end().len());
                }
                self.block(Block::P { c });
            }
            Kind::Heading(level) => self.block(Block::H { level, c: inlines }),
            Kind::Code { lang, fenced, text } => {
                let closed = fenced.is_none_or(|(ch, len)| fence_is_closed(&source[range.clone()], ch, len));
                self.block(Block::Code { lang, text, closed });
            }
            Kind::Quote => self.block(Block::Quote { c: blocks }),
            Kind::List { ordered, start } => self.block(Block::List { ordered, start, items }),
            Kind::Item { checked } => {
                let (c, sub) = split_item(blocks);
                self.top().got.items.push(ListItem { c, task: checked, sub });
            }
            Kind::Table { align } => self.block(Block::Table { align, head, rows }),
            Kind::TableHead => self.top().got.head = cells,
            Kind::TableRow => self.top().got.rows.push(cells),
            Kind::TableCell => self.top().got.cells.push(inlines),
            Kind::Strong => self.inline(Inline::Strong { c: inlines }),
            Kind::Em => self.inline(Inline::Em { c: inlines }),
            Kind::Del => self.inline(Inline::Del { c: inlines }),
            Kind::Link { href, title } => {
                if is_safe_url(&href, true) {
                    self.inline(Inline::Link { href, title, c: inlines });
                } else {
                    append_inlines(&mut self.top().got.inlines, inlines);
                }
            }
            Kind::Image { src } => {
                let alt = plain_text(&inlines);
                if is_safe_url(&src, false) {
                    self.inline(Inline::Img { alt, src });
                } else if !alt.is_empty() {
                    self.text(&alt);
                }
            }
            Kind::Flat => {
                let parent = self.top();
                parent.got.blocks.extend(blocks);
                append_inlines(&mut parent.got.inlines, inlines);
                parent.got.items.extend(items);
                parent.got.cells.extend(cells);
                parent.got.rows.extend(rows);
            }
        }
    }

    fn finish(mut self) -> Vec<Block> {
        while self.stack.len() > 1 {
            self.pop("", &(0..0));
        }
        let mut root = self.stack.pop().expect("raíz");
        Self::flush_inlines(&mut root);
        root.got.blocks
    }
}

/// Añade nodos en línea fusionando el texto contiguo.
fn append_inlines(dest: &mut Vec<Inline>, nodes: Vec<Inline>) {
    for node in nodes {
        match (dest.last_mut(), node) {
            (Some(Inline::Text { v }), Inline::Text { v: next }) => v.push_str(&next),
            (_, node) => dest.push(node),
        }
    }
}

/// Texto plano de unos nodos en línea (para el `alt` de una imagen).
fn plain_text(nodes: &[Inline]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Inline::Text { v } | Inline::Code { v } => out.push_str(v),
            Inline::Strong { c } | Inline::Em { c } | Inline::Del { c } | Inline::Link { c, .. } => out.push_str(&plain_text(c)),
            Inline::Img { alt, .. } => out.push_str(alt),
            Inline::Br => out.push(' '),
        }
    }
    out
}

/// Reparte el contenido de un elemento de lista: el primer párrafo va en línea (`c`) y el resto en `sub`.
fn split_item(mut blocks: Vec<Block>) -> (Vec<Inline>, Vec<Block>) {
    if matches!(blocks.first(), Some(Block::P { .. })) {
        let Block::P { c } = blocks.remove(0) else { unreachable!("comprobado arriba") };
        return (c, blocks);
    }
    (Vec::new(), blocks)
}

/// Un bloque con vallas está cerrado si su última línea es una valla del mismo carácter y longitud suficiente.
fn fence_is_closed(raw: &str, ch: char, open_len: usize) -> bool {
    let trimmed = raw.trim_end();
    let mut lines = trimmed.lines();
    let Some(_opening) = lines.next() else { return false };
    let Some(last) = lines.last() else { return false };
    let last = last.trim();
    last.len() >= open_len && last.chars().all(|c| c == ch)
}

fn fence_of(source: &str, range: &std::ops::Range<usize>) -> (char, usize) {
    let first = source[range.clone()].trim_start().chars().next().unwrap_or('`');
    let len = source[range.clone()].trim_start().chars().take_while(|c| *c == first).count();
    (first, len.max(3))
}

fn heading(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

fn align_of(alignment: Alignment) -> Align {
    match alignment {
        Alignment::Right => Align::Right,
        Alignment::Center => Align::Center,
        Alignment::None | Alignment::Left => Align::Left,
    }
}

fn title_of(title: &pulldown_cmark::CowStr<'_>) -> Option<String> {
    (!title.is_empty()).then(|| title.to_string())
}

/// Convierte Markdown en bloques.
///
/// @param source texto del documento (el llamador acota su tamaño con `MAX_DOCUMENT_BYTES`).
pub fn parse(source: &str) -> Vec<Block> {
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let mut builder = Builder::new();
    for (event, range) in Parser::new_ext(source, options).into_offset_iter() {
        match event {
            Event::Start(tag) => match tag {
                Tag::Paragraph => builder.push(Kind::Paragraph),
                Tag::Heading { level, .. } => builder.push(Kind::Heading(heading(level))),
                Tag::BlockQuote(_) => builder.push(Kind::Quote),
                Tag::CodeBlock(CodeBlockKind::Fenced(info)) => {
                    let lang = info.split_whitespace().next().unwrap_or("").to_owned();
                    builder.push(Kind::Code { lang, fenced: Some(fence_of(source, &range)), text: String::new() });
                }
                Tag::CodeBlock(CodeBlockKind::Indented) => builder.push(Kind::Code { lang: String::new(), fenced: None, text: String::new() }),
                Tag::List(start) => builder.push(Kind::List { ordered: start.is_some(), start }),
                Tag::Item => builder.push(Kind::Item { checked: None }),
                Tag::Table(aligns) => builder.push(Kind::Table { align: aligns.into_iter().map(align_of).collect() }),
                Tag::TableHead => builder.push(Kind::TableHead),
                Tag::TableRow => builder.push(Kind::TableRow),
                Tag::TableCell => builder.push(Kind::TableCell),
                Tag::Emphasis => builder.push(Kind::Em),
                Tag::Strong => builder.push(Kind::Strong),
                Tag::Strikethrough => builder.push(Kind::Del),
                Tag::Link { dest_url, title, .. } => builder.push(Kind::Link { href: dest_url.to_string(), title: title_of(&title) }),
                Tag::Image { dest_url, .. } => builder.push(Kind::Image { src: dest_url.to_string() }),
                Tag::HtmlBlock => builder.push(Kind::HtmlBlock),
                _ => builder.push(Kind::Flat),
            },
            Event::End(end) => {
                if matches!(end, TagEnd::Paragraph) {
                    // Un párrafo vacío (solo HTML ignorado) no genera bloque.
                    if builder.top().got.inlines.is_empty() {
                        builder.stack.pop();
                        continue;
                    }
                }
                builder.pop(source, &range);
            }
            Event::Text(text) => builder.text(&text),
            Event::Code(code) => builder.inline(Inline::Code { v: code.to_string() }),
            Event::Html(html) | Event::InlineHtml(html) => builder.text(&html),
            Event::SoftBreak => builder.text(" "),
            Event::HardBreak => builder.inline(Inline::Br),
            Event::Rule => builder.block(Block::Hr),
            Event::TaskListMarker(checked) => {
                if let Some(Frame { kind: Kind::Item { checked: slot }, .. }) = builder.stack.last_mut() {
                    *slot = Some(checked);
                }
            }
            Event::FootnoteReference(label) => builder.text(&format!("[^{label}]")),
            _ => {}
        }
    }
    builder.finish()
}

/// Clave del caché: la entrada del chat y su revisión, más el hash del texto como salvaguarda.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct CacheKey {
    pub session: String,
    pub sequence: u64,
    pub rev: u64,
    pub text_hash: u64,
}

impl CacheKey {
    pub fn new(session: &str, sequence: u64, rev: u64, text: &str) -> Self {
        let mut hasher = DefaultHasher::new();
        text.hash(&mut hasher);
        Self { session: session.to_owned(), sequence, rev, text_hash: hasher.finish() }
    }
}

/// Recorta `text` a `MAX_DOCUMENT_BYTES` sin partir un carácter.
fn clip(text: &str) -> &str {
    if text.len() <= MAX_DOCUMENT_BYTES {
        return text;
    }
    let mut end = MAX_DOCUMENT_BYTES;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// Caché LRU de documentos ya renderizados.
pub struct MarkdownCache {
    entries: Mutex<LruCache<CacheKey, Arc<Vec<Block>>>>,
    stats: Mutex<(u64, u64)>,
}

impl Default for MarkdownCache {
    fn default() -> Self {
        Self::with_capacity(CACHE_ENTRIES)
    }
}

impl MarkdownCache {
    pub fn with_capacity(entries: usize) -> Self {
        let capacity = NonZeroUsize::new(entries.max(1)).expect("capacidad positiva");
        Self { entries: Mutex::new(LruCache::new(capacity)), stats: Mutex::new((0, 0)) }
    }

    /// Renderiza `text`, reutilizando el resultado si `key` ya está en caché.
    ///
    /// Un documento de más de `MAX_DOCUMENT_BYTES` se trunca (en un límite de carácter) antes de convertirlo.
    ///
    /// @param key `None` omite el caché (planes y documentos).
    pub fn render(&self, key: Option<CacheKey>, text: &str) -> Arc<Vec<Block>> {
        let text = clip(text);
        let Some(key) = key else { return Arc::new(parse(text)) };
        if let Some(hit) = self.entries.lock().unwrap_or_else(|e| e.into_inner()).get(&key).cloned() {
            self.stats.lock().unwrap_or_else(|e| e.into_inner()).0 += 1;
            return hit;
        }
        let blocks = Arc::new(parse(text));
        self.stats.lock().unwrap_or_else(|e| e.into_inner()).1 += 1;
        self.entries.lock().unwrap_or_else(|e| e.into_inner()).put(key, blocks.clone());
        blocks
    }

    /// `(aciertos, fallos)` acumulados.
    pub fn stats(&self) -> (u64, u64) {
        *self.stats.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn len(&self) -> usize {
        self.entries.lock().unwrap_or_else(|e| e.into_inner()).len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn golden_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/golden/markdown")
    }

    /// Cada `*.md` de `tests/golden/markdown` debe producir exactamente su `*.json`.
    /// `UPDATE_GOLDEN=1` reescribe los esperados.
    #[test]
    fn los_documentos_golden_producen_el_ast_esperado() {
        let mut checked = 0;
        for entry in std::fs::read_dir(golden_dir()).expect("directorio golden") {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|e| e != "md") {
                continue;
            }
            let source = std::fs::read_to_string(&path).unwrap();
            let actual = serde_json::to_string_pretty(&parse(&source)).unwrap() + "\n";
            let expected_path = path.with_extension("json");
            if std::env::var_os("UPDATE_GOLDEN").is_some() {
                std::fs::write(&expected_path, &actual).unwrap();
            }
            let expected = std::fs::read_to_string(&expected_path).unwrap_or_else(|_| panic!("falta {}", expected_path.display()));
            assert_eq!(actual, expected, "AST distinto en {}", path.display());
            checked += 1;
        }
        assert!(checked >= 6, "faltan documentos golden ({checked})");
    }

    #[test]
    fn los_bloques_sin_cerrar_se_marcan_para_el_streaming() {
        let open = parse("```rust\nfn main() {");
        assert_eq!(open, vec![Block::Code { lang: "rust".into(), text: "fn main() {".into(), closed: false }]);
        let only_open = parse("```rust");
        assert!(matches!(&only_open[..], [Block::Code { closed: false, .. }]));
        let closed = parse("```rust\nfn main() {}\n```\n");
        assert!(matches!(&closed[..], [Block::Code { closed: true, .. }]));
        let longer = parse("````\n```\nx\n````");
        assert!(matches!(&longer[..], [Block::Code { closed: true, .. }]), "{longer:?}");
        let tilde = parse("~~~\nx\n~~~");
        assert!(matches!(&tilde[..], [Block::Code { closed: true, .. }]));
        assert!(matches!(&parse("    sangrado")[..], [Block::Code { closed: true, .. }]));
    }

    #[test]
    fn esquemas_peligrosos_se_degradan_a_texto() {
        for bad in ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html;base64,AAAA", "file:///etc/passwd", "vbscript:x", "//evil.example/x"] {
            let blocks = parse(&format!("[clic]({bad}) y ![img]({bad})"));
            let json = serde_json::to_string(&blocks).unwrap();
            assert!(!json.contains(r#""t":"link""#) && !json.contains(r#""t":"img""#), "{bad}: {json}");
            assert!(json.contains("clic") && json.contains("img"), "{bad}: {json}");
        }
        for good in ["https://ejemplo.com/a?b=c", "HTTP://x.y", "mailto:a@b.c", "#ancla", "/ruta"] {
            let json = serde_json::to_string(&parse(&format!("[t]({good})"))).unwrap();
            assert!(json.contains(r#""t":"link""#), "{good}: {json}");
        }
        for relative in ["docs/guia.md", "./rel.md", "../x"] {
            let json = serde_json::to_string(&parse(&format!("[t]({relative})"))).unwrap();
            assert!(!json.contains(r#""t":"link""#), "las rutas relativas no son enlaces seguros: {json}");
        }
        let image_mail = serde_json::to_string(&parse("![a](mailto:x@y.z)")).unwrap();
        assert!(!image_mail.contains(r#""t":"img""#));
    }

    #[test]
    fn la_forma_serializada_cumple_el_contrato_de_la_ui() {
        let json = serde_json::to_value(parse("- [x] hecho\n  - sub\n\n```js\nx\n```\n\n1. a\n\n[l](https://a.b) ![i](https://a.b/i.png)")).unwrap();
        assert_eq!(json[0]["items"][0]["task"], true);
        assert_eq!(json[0]["items"][0]["c"][0]["v"], "hecho");
        assert_eq!(json[0]["items"][0]["sub"][0]["t"], "list");
        assert!(json[0].get("start").is_none(), "start se omite si no hay");
        assert!(json[1].get("closed").is_none(), "closed se omite cuando está cerrado");
        assert_eq!(json[2]["start"], 1);
        let inline = &json[3]["c"];
        assert!(inline[0].get("title").is_none());
        assert_eq!((inline[2]["t"].as_str(), inline[2]["alt"].as_str()), (Some("img"), Some("i")));
        assert!(inline[2].get("title").is_none());
        let doc = serde_json::to_value(MarkdownDoc { v: MD_AST_VERSION, blocks: vec![Block::Hr] }).unwrap();
        assert_eq!(doc, serde_json::json!({"v": 1, "blocks": [{"t": "hr"}]}));
    }

    #[test]
    fn el_html_crudo_nunca_sale_como_html() {
        let blocks = parse("<script>alert(1)</script>\n\nhola <b>x</b>");
        let json = serde_json::to_string(&blocks).unwrap();
        assert!(!json.contains(r#""t":"script""#) && !json.contains(r#""t":"html""#), "{json}");
        assert!(json.contains("<script>"), "se conserva como texto: {json}");
    }

    #[test]
    fn el_anidamiento_extremo_se_aplana_sin_desbordar_la_pila() {
        let deep = "> ".repeat(500) + "fondo";
        let json = serde_json::to_string(&parse(&deep)).unwrap();
        assert!(json.contains("fondo"));
        assert!(json.matches(r#""t":"quote""#).count() <= MAX_DEPTH, "las citas más hondas se aplanan");
        // pulldown-cmark ya recorta por su cuenta el anidamiento de listas; solo se exige que no se desborde.
        let list = (0..200).map(|i| format!("{}- x{i}", "  ".repeat(i))).collect::<Vec<_>>().join("\n");
        assert!(serde_json::to_string(&parse(&list)).unwrap().contains("x9"));
    }

    #[test]
    fn la_cache_acierta_por_clave_y_expulsa_lo_antiguo() {
        let cache = MarkdownCache::with_capacity(2);
        let key = |n: u64| Some(CacheKey::new("s", n, 1, "# t"));
        let first = cache.render(key(1), "# t");
        let again = cache.render(key(1), "# t");
        assert!(Arc::ptr_eq(&first, &again));
        assert_eq!(cache.stats(), (1, 1));
        cache.render(key(2), "# t");
        cache.render(key(3), "# t");
        assert_eq!(cache.len(), 2);
        cache.render(key(1), "# t");
        assert_eq!(cache.stats(), (1, 4), "la entrada 1 fue expulsada y se recalcula");
        let changed = cache.render(Some(CacheKey::new("s", 1, 1, "# otro")), "# otro");
        assert!(!Arc::ptr_eq(&first, &changed), "el texto distinto no reutiliza la entrada");
    }

    #[test]
    fn trunca_documentos_enormes_en_un_limite_de_caracter_y_acepta_vacios() {
        let cache = MarkdownCache::default();
        let big = "é".repeat(MAX_DOCUMENT_BYTES);
        let blocks = cache.render(None, &big);
        let Block::P { c } = &blocks[0] else { panic!("párrafo") };
        let Inline::Text { v } = &c[0] else { panic!("texto") };
        assert!(v.len() <= MAX_DOCUMENT_BYTES && v.chars().all(|ch| ch == 'é'));
        assert!(cache.render(None, "").is_empty());
    }
}
