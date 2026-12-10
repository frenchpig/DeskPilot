//! Constantes del generador de prompts: modelo, plazos, límites y las instrucciones de ingeniería
//! de prompts de cada tipo. Viven aparte de `prompt.rs` para ajustarlas sin tocar la lógica.

use std::time::Duration;

/// Binario de Claude Code que se resuelve con el `PATH` de un shell de login.
pub const CLAUDE_BIN: &str = "claude";
/// Modelo barato y rápido: la tarea es reescribir, no razonar sobre un proyecto.
pub const MODEL: &str = "haiku";
/// Plazo máximo de una generación.
pub const GENERATE_TIMEOUT: Duration = Duration::from_secs(90);
/// Tamaño máximo (bytes) de la idea que escribe la persona.
pub const IDEA_MAX: usize = 8_000;
/// Tamaño máximo (bytes) del prompt generado que se conserva.
pub const OUTPUT_MAX: usize = 64 * 1024;
/// Tamaño máximo (bytes) de stderr que se conserva para explicar un fallo.
pub const STDERR_MAX: usize = 8 * 1024;

/// Reglas comunes a todos los tipos: formato de salida y tono.
const COMMON_RULES: &str = "\
Eres un ingeniero de prompts experto. La persona te entrega una idea en bruto; tu trabajo es convertirla \
en UN prompt listo para pegar en otro asistente de IA. No ejecutes la idea ni la respondas.\n\
Reglas:\n\
- Responde solo con el prompt final, en Markdown, sin saludos, sin explicaciones previas ni posteriores y \
sin envolverlo en un bloque de código.\n\
- Escribe el prompt en el mismo idioma que la idea.\n\
- Sé específico y conciso: cada línea debe aportar. No rellenes con generalidades.\n\
- Si falta un dato imprescindible, no inventes: añade una sección «Preguntas abiertas» con lo mínimo que habría que aclarar.\n\
- No añadas nada que contradiga la idea original.\n";

const CODE_FOCUS: &str = "\
Tipo: código. Estructura el prompt con estas secciones, omitiendo las que no apliquen: \
Rol (perfil técnico adecuado), Contexto (stack, versiones, archivos o entorno), Tarea (qué hay que construir o cambiar, en pasos \
verificables), Restricciones (estilo, dependencias, rendimiento, seguridad), Casos límite y pruebas esperadas, \
Formato de salida (código completo o diff, idioma de los comentarios).";

const TEXT_FOCUS: &str = "\
Tipo: texto. Estructura el prompt con estas secciones, omitiendo las que no apliquen: \
Rol (perfil de redactor o editor), Objetivo (qué debe lograr el texto), Audiencia, Tono y estilo, \
Contenido obligatorio y contenido a evitar, Extensión, Formato de salida (títulos, listas, párrafos).";

const IMAGE_FOCUS: &str = "\
Tipo: imagen. Redacta el prompt como descripción visual para un generador de imágenes: Sujeto y acción, Escena y composición \
(plano, ángulo, encuadre), Estilo o medio artístico, Iluminación, Paleta de color, Atmósfera, Detalles técnicos \
(lente, resolución, relación de aspecto) y Exclusiones (qué no debe aparecer). Es válido que sea una sola descripción \
densa más una línea de exclusiones, en lugar de secciones largas.";

const ANALYSIS_FOCUS: &str = "\
Tipo: análisis. Estructura el prompt con estas secciones, omitiendo las que no apliquen: \
Rol (perfil analítico), Pregunta o hipótesis a responder, Datos o material disponible, Método esperado (pasos del razonamiento, \
criterios de comparación), Criterios de calidad y supuestos que deben declararse, \
Formato de salida (resumen ejecutivo, hallazgos con evidencia, riesgos, recomendaciones priorizadas).";

/// Tipo de prompt que la persona quiere generar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromptKind {
    Code,
    Text,
    Image,
    Analysis,
}

impl PromptKind {
    /// Interpreta el identificador que envía la interfaz (`code`, `text`, `image`, `analysis`).
    ///
    /// @returns `None` si no es un tipo conocido.
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "code" => Some(Self::Code),
            "text" => Some(Self::Text),
            "image" => Some(Self::Image),
            "analysis" => Some(Self::Analysis),
            _ => None,
        }
    }

    fn focus(self) -> &'static str {
        match self {
            Self::Code => CODE_FOCUS,
            Self::Text => TEXT_FOCUS,
            Self::Image => IMAGE_FOCUS,
            Self::Analysis => ANALYSIS_FOCUS,
        }
    }

    /// Instrucciones de sistema completas: reglas comunes más el enfoque del tipo.
    pub fn system_prompt(self) -> String {
        format!("{COMMON_RULES}\n{}", self.focus())
    }
}
