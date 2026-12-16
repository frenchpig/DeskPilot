//! Generador de prompts: una llamada de un disparo a Claude Code (`claude -p`) que convierte una idea
//! en un prompt estructurado. No es un chat: sin sesión, sin historial y sin herramientas.
//!
//! En Linux corre en un shell de login (para resolver `claude` con el `PATH` del usuario); en Windows
//! nativo lanza `claude.exe` del `PATH` y, con el modo WSL, lo corre dentro de la distro configurada.

use std::process::Stdio;

use tokio::io::AsyncWriteExt;

use super::prompt_spec::{CLAUDE_BIN, GENERATE_TIMEOUT, IDEA_MAX, MODEL, OUTPUT_MAX, PromptKind, STDERR_MAX};
use super::shell::read_capped;
use super::{CmdResult, CoreState, require};
use crate::error::CallError;
use crate::transport::wsl::WslConfig;

/// Script de `bash -lc`: sale a una carpeta neutra (para no cargar el `CLAUDE.md` de ningún proyecto)
/// y sustituye al shell por `claude`; los argumentos llegan como parámetros posicionales, sin concatenar.
const LAUNCH_SCRIPT: &str = "cd \"${TMPDIR:-/tmp}\" && exec \"$@\"";
/// Evita que Windows abra una consola al lanzar un proceso hijo.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Ejecutables de Claude Code en Windows nativo, por orden de preferencia.
#[cfg(windows)]
const CLAUDE_CANDIDATES: [&str; 2] = ["claude.exe", "claude.cmd"];

/// Convierte `idea` en un prompt estructurado del tipo `kind` (`code`, `text`, `image`, `analysis`).
///
/// @returns el prompt en Markdown, sin sesión ni historial.
/// @throws `InvalidRequest` si la idea o el tipo no son válidos; `Unavailable` si no se pudo lanzar
/// Claude, se agotó el plazo o terminó con error.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn prompt_generate(core: CoreState<'_>, kind: String, idea: String) -> CmdResult<String> {
    let (kind, idea) = validate(&kind, &idea)?;
    let wsl = {
        let config = core.config.lock().unwrap_or_else(|e| e.into_inner());
        config.wsl_mode.then(|| config.wsl.clone())
    };
    let output = run_claude(kind, idea, wsl.as_ref()).await?;
    Ok(clean_output(&output))
}

/// Valida la petición.
///
/// @returns el tipo interpretado y la idea sin espacios sobrantes.
/// @throws `InvalidRequest` con la idea vacía, demasiado larga o con NUL, o con un tipo desconocido.
fn validate<'a>(kind: &str, idea: &'a str) -> CmdResult<(PromptKind, &'a str)> {
    require(idea, "idea", IDEA_MAX)?;
    let kind = PromptKind::parse(kind).ok_or_else(|| CallError::invalid(format!("tipo de prompt desconocido: {kind}")))?;
    Ok((kind, idea.trim()))
}

/// Argumentos de `claude` para una generación: un disparo, sin herramientas, sin sesión guardada ni
/// configuración de ningún origen, con las instrucciones del tipo como prompt de sistema.
fn claude_args(kind: PromptKind) -> Vec<String> {
    let mut args: Vec<String> = [CLAUDE_BIN, "-p", "--model", MODEL, "--system-prompt"].map(String::from).into();
    args.push(kind.system_prompt());
    args.extend(
        ["--tools", "", "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--setting-sources", ""].map(String::from),
    );
    args
}

/// Quita el bloque de código que el modelo a veces añade alrededor de todo el prompt.
fn clean_output(raw: &str) -> String {
    let text = raw.trim();
    let inner = text
        .strip_prefix("```")
        .and_then(|rest| rest.split_once('\n'))
        .and_then(|(_, body)| body.strip_suffix("```"));
    inner.unwrap_or(text).trim().to_owned()
}

/// Lanza `claude`, le entrega la idea por stdin y espera su salida o el plazo.
async fn run_claude(kind: PromptKind, idea: &str, wsl: Option<&WslConfig>) -> CmdResult<String> {
    let mut child = spawn(&claude_args(kind), wsl)?;
    let mut stdin = child.stdin.take().ok_or_else(|| CallError::unavailable("sin stdin"))?;
    let stdout = child.stdout.take().ok_or_else(|| CallError::unavailable("sin stdout"))?;
    let stderr = child.stderr.take().ok_or_else(|| CallError::unavailable("sin stderr"))?;
    let out_task = tokio::spawn(read_capped(stdout, OUTPUT_MAX));
    let err_task = tokio::spawn(read_capped(stderr, STDERR_MAX));
    let payload = idea.to_owned();
    tokio::spawn(async move {
        let _ = stdin.write_all(payload.as_bytes()).await;
    });
    let status = match tokio::time::timeout(GENERATE_TIMEOUT, child.wait()).await {
        Ok(status) => status.map_err(|e| CallError::unavailable(format!("claude no terminó: {e}")))?,
        Err(_) => {
            let _ = child.start_kill();
            let _ = child.wait().await;
            return Err(CallError::unavailable(format!("Claude no respondió en {} s", GENERATE_TIMEOUT.as_secs())));
        }
    };
    let (stdout, _) = out_task.await.unwrap_or_default();
    let (stderr, _) = err_task.await.unwrap_or_default();
    finish(status.success(), stdout, &stderr)
}

/// Resultado final: el texto si salió bien y no está vacío; si no, un error con lo que dijo stderr.
fn finish(success: bool, stdout: String, stderr: &str) -> CmdResult<String> {
    if success && !stdout.trim().is_empty() {
        return Ok(stdout);
    }
    let detail = stderr.trim();
    let message = if detail.is_empty() { "Claude no devolvió ningún prompt".to_owned() } else { format!("Claude falló: {detail}") };
    Err(CallError::unavailable(message))
}

/// Lanza `claude` según la plataforma: shell de login en Linux, el ejecutable nativo en Windows y
/// la distro de WSL en Windows con modo WSL (`wsl` es `Some`).
fn spawn(args: &[String], wsl: Option<&WslConfig>) -> Result<tokio::process::Child, CallError> {
    #[cfg(windows)]
    {
        match wsl {
            Some(wsl) => spawn_wsl(args, wsl),
            None => spawn_native(args),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = wsl;
        spawn_local(args)
    }
}

#[cfg(not(windows))]
fn spawn_local(args: &[String]) -> Result<tokio::process::Child, CallError> {
    let mut cmd = tokio::process::Command::new("bash");
    cmd.args(["-lc", LAUNCH_SCRIPT, "_"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    cmd.process_group(0);
    cmd.spawn().map_err(|e| CallError::unavailable(format!("no se pudo lanzar bash: {e}")))
}

/// Windows nativo: `claude.exe` (o su shim `.cmd`) del `PATH`, desde la carpeta temporal para no
/// cargar el `CLAUDE.md` de ningún proyecto. `args[0]` es el nombre genérico del binario y se omite.
#[cfg(windows)]
fn spawn_native(args: &[String]) -> Result<tokio::process::Child, CallError> {
    for binary in CLAUDE_CANDIDATES {
        let mut cmd = tokio::process::Command::new(binary);
        cmd.args(&args[1..])
            .current_dir(std::env::temp_dir())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .creation_flags(CREATE_NO_WINDOW);
        match cmd.spawn() {
            Ok(child) => return Ok(child),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(CallError::unavailable(format!("no se pudo lanzar {binary}: {error}"))),
        }
    }
    Err(CallError::unavailable("no se encontró claude en el PATH; instala Claude Code"))
}

#[cfg(windows)]
fn spawn_wsl(args: &[String], wsl: &WslConfig) -> Result<tokio::process::Child, CallError> {
    let mut cmd = tokio::process::Command::new("wsl.exe");
    if let Some(distro) = wsl.distro.as_deref().filter(|d| !d.is_empty()) {
        if distro.starts_with('-') || distro.contains('\0') {
            return Err(CallError::invalid("nombre de distro inválido"));
        }
        cmd.args(["-d", distro]);
    }
    cmd.args(["--exec", "/bin/bash", "-lc", LAUNCH_SCRIPT, "_"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(CREATE_NO_WINDOW);
    cmd.spawn().map_err(|e| CallError::unavailable(format!("no se pudo lanzar wsl.exe: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rechaza_idea_vacia_larga_o_con_nul() {
        assert!(validate("code", "   ").is_err());
        assert!(validate("code", &"a".repeat(IDEA_MAX + 1)).is_err());
        assert!(validate("code", "hola\0").is_err());
    }

    #[test]
    fn rechaza_tipo_desconocido() {
        let err = validate("poema", "una idea").unwrap_err();
        assert!(matches!(err, CallError::InvalidRequest { .. }), "{err}");
    }

    #[test]
    fn acepta_los_cuatro_tipos_y_recorta_la_idea() {
        for (id, kind) in [("code", PromptKind::Code), ("text", PromptKind::Text), ("image", PromptKind::Image), ("analysis", PromptKind::Analysis)] {
            assert_eq!(validate(id, "  idea  ").unwrap(), (kind, "idea"));
        }
    }

    #[test]
    fn cada_tipo_tiene_su_prompt_de_sistema() {
        let all = [PromptKind::Code, PromptKind::Text, PromptKind::Image, PromptKind::Analysis].map(PromptKind::system_prompt);
        for (i, a) in all.iter().enumerate() {
            assert!(a.contains("ingeniero de prompts"), "falta la parte común");
            for b in &all[i + 1..] {
                assert_ne!(a, b);
            }
        }
        assert!(all[2].contains("generador de imágenes"));
    }

    #[test]
    fn los_argumentos_son_de_un_solo_disparo_sin_herramientas() {
        let args = claude_args(PromptKind::Text);
        assert_eq!(&args[..5], [CLAUDE_BIN, "-p", "--model", MODEL, "--system-prompt"]);
        assert_eq!(args[5], PromptKind::Text.system_prompt());
        let tools = args.iter().position(|a| a == "--tools").unwrap();
        assert_eq!(args[tools + 1], "");
        assert!(args.contains(&"--no-session-persistence".to_owned()));
    }

    #[test]
    fn quita_la_valla_de_codigo_que_envuelve_todo() {
        assert_eq!(clean_output("```markdown\n## Rol\nHola\n```\n"), "## Rol\nHola");
        assert_eq!(clean_output("  ## Rol\nHola  "), "## Rol\nHola");
        assert_eq!(clean_output("Texto con ```codigo``` dentro"), "Texto con ```codigo``` dentro");
    }

    #[tokio::test]
    #[ignore = "llama a Claude de verdad: requiere la CLI con sesión iniciada"]
    async fn genera_un_prompt_con_claude_real() {
        let out = run_claude(PromptKind::Code, "una app de notas", None).await.unwrap();
        assert!(!clean_output(&out).is_empty());
    }

    #[test]
    fn un_fallo_o_una_salida_vacia_es_error_con_el_detalle() {
        assert_eq!(finish(true, "ok".into(), "").unwrap(), "ok");
        let err = finish(false, String::new(), "no hay sesión\n").unwrap_err();
        assert!(err.to_string().contains("no hay sesión"), "{err}");
        assert!(finish(true, "  \n".into(), "").is_err());
    }
}
