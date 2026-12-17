//! Importación de repositorios GitHub sin bloquear el bucle de la TUI.

use std::io::Read;
use std::path::{Path, PathBuf};
use agent_team_platform::console::HideWindow;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crossterm::event::{KeyCode, KeyEvent};
use unicode_width::UnicodeWidthStr;
use crate::input::Editor;
use crate::store::expand_tilde_with;
use crate::ui::picker::ModalView;

const CLONE_TIMEOUT: Duration = Duration::from_secs(900);
const MAX_LOG: usize = 4096;

pub struct GithubImport {
    pub repository: Editor,
    pub destination: Editor,
    pub field: usize,
    pub error: Option<String>,
    home: Option<PathBuf>,
    job: Option<CloneJob>,
    /// Un clon terminado se conserva si falla el registro, para poder reintentarlo.
    pub completed: Option<PathBuf>,
}

impl GithubImport {
    pub fn new(home: Option<PathBuf>) -> Self {
        Self { repository: Editor::new(), destination: Editor::new(), field: 0,
            error: None, home, job: None, completed: None }
    }

    pub fn busy(&self) -> bool { self.job.is_some() }

    pub fn editor(&mut self) -> &mut Editor {
        if self.field == 0 { &mut self.repository } else { &mut self.destination }
    }

    /// Pega una sola línea en el campo activo; rechaza controles y saltos internos.
    pub fn paste(&mut self, text: &str) {
        let text = text.trim();
        if text.chars().any(char::is_control) {
            self.error = Some("Pega una sola ruta o repositorio, sin saltos de línea.".into());
            return;
        }
        self.editor().insert_str(text);
        self.error = None;
    }

    /// Procesa edición y envío; los errores permanecen en el formulario.
    /// `key` es una tecla de terminal. No devuelve errores ni inicia clones duplicados.
    pub fn key(&mut self, key: KeyEvent) {
        if self.busy() { return; }
        match key.code {
            KeyCode::Tab | KeyCode::BackTab => self.field = 1 - self.field,
            KeyCode::Enter if self.field == 0 => {
                match repository_url(&self.repository.text()) {
                    Ok((_, name)) => {
                        if self.destination.text().is_empty() {
                            let base = self.home.clone().unwrap_or_else(|| PathBuf::from("."));
                            self.destination.set_text(&base.join(name).to_string_lossy());
                        }
                        self.field = 1;
                        self.error = None;
                    }
                    Err(e) => self.error = Some(e),
                }
            }
            KeyCode::Enter => {
                let result = repository_url(&self.repository.text()).and_then(|(url, _)| {
                    let path = self.destination.text();
                    if path.trim().is_empty() { return Err("Indica la carpeta de destino.".into()); }
                    let destination = expand_tilde_with(path.trim(), self.home.as_deref());
                    CloneJob::start(&url, &destination)
                });
                match result {
                    Ok(job) => { self.job = Some(job); self.error = None; }
                    Err(e) => self.error = Some(e),
                }
            }
            _ => { self.editor().handle_key(key); self.error = None; }
        }
    }

    /// Consulta el hijo sin esperar; devuelve true al terminar, dejando ruta o error.
    pub fn poll(&mut self) -> bool {
        let Some(job) = &mut self.job else { return false };
        let Some(result) = job.poll() else { return false };
        match result {
            Ok(path) => self.completed = Some(path),
            Err(e) => self.error = Some(e),
        }
        self.job = None;
        true
    }

    pub fn view(&self) -> ModalView {
        let busy = self.busy();
        let editor = if self.field == 0 { &self.repository } else { &self.destination };
        let text = editor.text();
        let cursor = text.chars().take(editor.cursor().1).collect::<String>().width();
        ModalView {
            title: "CLONAR DESDE GITHUB".into(),
            rows: vec![format!("Repositorio: {}", self.repository.text()), format!("Destino: {}", self.destination.text())],
            input: (!busy && self.completed.is_none()).then_some((text, cursor)),
            input_label: if self.field == 0 { "repositorio: " } else { "destino: " }.into(),
            message: Some(if busy { "Clonando… Puedes cancelar con Esc." } else { "Usa propietario/repositorio o una URL HTTPS/SSH de GitHub. Para repos privados, Git debe tener acceso configurado." }.into()),
            error: self.error.clone(),
            hint: if busy { "Esc cancela" } else { "Tab cambia campo · Enter continúa/clona · Esc vuelve" }.into(),
            ..ModalView::default()
        }
    }
}

/// Valida una referencia GitHub y devuelve URL y nombre local sugerido.
/// Rechaza otros hosts, credenciales embebidas, opciones y rutas adicionales.
pub(crate) fn repository_url(input: &str) -> Result<(String, String), String> {
    let input = input.trim();
    let ssh = input.starts_with("git@github.com:") || input.starts_with("ssh://git@github.com/");
    let path = input.strip_prefix("https://github.com/")
        .or_else(|| input.strip_prefix("git@github.com:"))
        .or_else(|| input.strip_prefix("ssh://git@github.com/"))
        .unwrap_or(input).trim_end_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    let parts: Vec<_> = path.split('/').collect();
    let valid = |s: &str| !s.is_empty() && s != "." && s != ".." && !s.starts_with('-')
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c));
    if parts.len() != 2 || !parts.iter().all(|s| valid(s)) {
        return Err("Repositorio inválido. Usa propietario/repositorio o una URL de GitHub sin credenciales ni ramas.".into());
    }
    let url = if ssh { format!("git@github.com:{path}.git") } else { format!("https://github.com/{path}.git") };
    Ok((url, parts[1].into()))
}

pub(crate) struct CloneJob {
    child: Child,
    destination: PathBuf,
    started: Instant,
    log: Arc<Mutex<Vec<u8>>>,
    finished: bool,
    /// Job que contiene a `git` y a sus ayudantes para matarlos juntos (Windows).
    #[cfg(windows)]
    job: Option<agent_team_platform::job::Job>,
}

impl CloneJob {
    /// Reserva un destino nuevo y lanza Git con argumentos separados, sin shell.
    /// Devuelve el trabajo o un error de ruta/proceso; nunca sobrescribe una carpeta.
    pub(crate) fn start(url: &str, destination: &Path) -> Result<Self, String> {
        let parent = destination.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
        let parent = agent_team_platform::fsx::canonicalize(parent).map_err(|e| format!("La carpeta contenedora debe existir: {e}"))?;
        let name = destination.file_name().ok_or("Indica una carpeta nueva dentro del destino.")?;
        let destination = parent.join(name);
        std::fs::create_dir(&destination).map_err(|e| format!("El destino debe ser nuevo y escribible: {e}"))?;
        let mut command = Command::new("git");
        command.args(["clone", "--progress", "--", url]).arg(&destination)
            .env("GIT_TERMINAL_PROMPT", "0").env("GCM_INTERACTIVE", "never")
            .env("GIT_ASKPASS", "false").env("SSH_ASKPASS", "false")
            .env("GIT_SSH_COMMAND", "ssh -oBatchMode=yes -oStrictHostKeyChecking=yes")
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped())
            .hide_window();
        #[cfg(unix)]
        { use std::os::unix::process::CommandExt; command.process_group(0); }
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(e) => { let _ = std::fs::remove_dir(&destination); return Err(format!("No se pudo iniciar Git: {e}")); }
        };
        let log = Arc::new(Mutex::new(Vec::new()));
        if let Some(mut stderr) = child.stderr.take() {
            let output = log.clone();
            std::thread::spawn(move || {
                let mut buffer = [0; 1024];
                while let Ok(n) = stderr.read(&mut buffer) {
                    if n == 0 { break; }
                    if let Ok(mut tail) = output.lock() {
                        tail.extend_from_slice(&buffer[..n]);
                        let excess = tail.len().saturating_sub(MAX_LOG);
                        tail.drain(..excess);
                    }
                }
            });
        }
        #[cfg(windows)]
        let job = agent_team_platform::job::Job::new_kill_on_close().ok().filter(|job| job.assign(&child).is_ok());
        Ok(Self {
            child,
            destination,
            started: Instant::now(),
            log,
            finished: false,
            #[cfg(windows)]
            job,
        })
    }

    /// Devuelve None mientras Git trabaja; al finalizar devuelve ruta o diagnóstico.
    pub(crate) fn poll(&mut self) -> Option<Result<PathBuf, String>> {
        let result = match self.child.try_wait() {
            Ok(Some(status)) => { self.finished = true; Ok(status.success()) }
            Ok(None) if self.started.elapsed() < CLONE_TIMEOUT => return None,
            Ok(None) => Err("Se agotó el tiempo de clonación (15 minutos).".to_string()),
            Err(e) => Err(format!("No se pudo consultar Git: {e}")),
        };
        Some(match result {
            Ok(true) => Ok(self.destination.clone()),
            other => {
                let log = self.log.lock().map(|s| String::from_utf8_lossy(&s).chars().filter(|c| !c.is_control() || *c == '\n').collect::<String>()).unwrap_or_default();
                let reason = other.err().unwrap_or_else(|| format!("Git no pudo clonar. Comprueba el repositorio y tus permisos. {log}"));
                Err(format!("{reason}\nSi quedó una carpeta parcial en {}, revísala o elige otro destino para reintentar.", self.destination.display()))
            }
        })
    }
}

impl Drop for CloneJob {
    fn drop(&mut self) {
        if !self.finished {
            #[cfg(unix)]
            unsafe { libc::kill(-(self.child.id() as i32), libc::SIGKILL); }
            #[cfg(windows)]
            if let Some(job) = &self.job { job.terminate(); }
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valida_referencias_github() {
        for input in ["owner/repo", "https://github.com/owner/repo.git", "https://github.com/owner/repo/"] {
            assert_eq!(repository_url(input).unwrap(), ("https://github.com/owner/repo.git".into(), "repo".into()));
        }
        assert_eq!(repository_url("git@github.com:owner/repo.git").unwrap().0, "git@github.com:owner/repo.git");
        for input in ["", "--upload-pack=x", "a/..", "a/b/c", "https://evil.com/a/b", "https://token@github.com/a/b", "a/b?x", "a/b\nx", "/a"] {
            assert!(repository_url(input).is_err(), "{input}");
        }
    }

    #[test]
    fn formulario_rechaza_multilinea_y_sugiere_destino() {
        let mut form = GithubImport::new(Some(PathBuf::from("/home/test")));
        form.paste("owner/repo\nother/repo");
        assert!(form.error.is_some());
        assert!(form.repository.text().is_empty());
        form.paste("owner/repo\n");
        form.key(KeyEvent::new(KeyCode::Enter, crossterm::event::KeyModifiers::NONE));
        assert_eq!(form.destination.text(), "/home/test/repo");
        assert_eq!(form.field, 1);
    }

    #[test]
    fn clona_repo_local_y_rechaza_destino_existente() {
        let root = std::env::temp_dir().join(format!("atc-github-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let source = root.join("source");
        assert!(Command::new("git").args(["init", "--bare", "--quiet"]).arg(&source).status().unwrap().success());
        let destination = root.join("cloned");
        let mut job = CloneJob::start(source.to_str().unwrap(), &destination).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(result) = job.poll() { assert_eq!(result.unwrap(), destination); break; }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(10));
        }
        assert!(destination.join(".git").is_dir());
        assert!(CloneJob::start(source.to_str().unwrap(), &destination).is_err());
        let mut failed = CloneJob::start(root.join("missing").to_str().unwrap(), &root.join("failed")).unwrap();
        loop {
            if let Some(result) = failed.poll() { assert!(result.is_err()); break; }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(10));
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn cancelar_y_timeout_terminan_el_proceso() {
        for timeout in [false, true] {
            let mut command = Command::new("sleep");
            command.arg("30");
            #[cfg(unix)]
            { use std::os::unix::process::CommandExt; command.process_group(0); }
            let child = command.spawn().unwrap();
            let pid = child.id();
            let mut job = CloneJob { child, destination: PathBuf::from("/unused"),
                started: Instant::now() - CLONE_TIMEOUT, log: Arc::new(Mutex::new(Vec::new())), finished: false,
                #[cfg(windows)] job: None };
            if timeout { assert!(job.poll().unwrap().unwrap_err().contains("tiempo")); }
            drop(job);
            #[cfg(unix)]
            assert_eq!(unsafe { libc::kill(pid as i32, 0) }, -1, "el hijo debe estar terminado y recogido");
        }
    }
}
