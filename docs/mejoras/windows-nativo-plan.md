# Plan: DeskPilot en Windows nativo (sin WSL), un solo instalador

Fecha: 2026-12-16. Base: `master` en `4cfcdac`. Estado: plan, sin cambios de código.

## 0. Punto de partida (verificado)

- Arquitectura actual: `agent-team-desktop.exe` lanza `wsl.exe --exec <bin> bridge` (`crates/desktop-tauri/src-tauri/src/transport/wsl.rs:48-64`), el puente habla NDJSON por stdio y abre una conexión por petición al socket Unix del servicio (`src/bridge.rs:1-7`, `src/service.rs:190`). El puente arranca el servicio desacoplado si `status` falla (`src/service.rs:265-304`).
- Los agentes (claude, codex, cursor-agent) se lanzan **por tuberías**, no por PTY (`src/backend.rs:277-283`, `src/host.rs:192`, `src/codex.rs:597`, `src/cursor.rs:955`). No hace falta ConPTY para el servicio.
- `cargo check --target x86_64-pc-windows-msvc`: `agent-team-core`, `agent-team-protocol` y `agent-team-platform` compilan ya (0 errores). El primer bloqueo es `crates/client/src/lib.rs:4` (`std::os::unix::net`); el crate raíz no llega a comprobarse.
- Toolchain en WSL: targets `x86_64-pc-windows-msvc` y `-gnu` instalados; `cargo-xwin`, `cargo-tauri`, `lld-link`, `makensis` y `llvm-rc` (en `~/.local/mm/root/envs/tauri/bin`) presentes. `scripts/desktop/build-windows.sh` ya genera `DeskPilot_0.1.0_x64-setup.exe` (NSIS, último 2026-12-15) con `cargo tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis`. No hace falta runner Windows para compilar.
- `tauri.conf.json`: NSIS, `installMode: currentUser`, `webviewInstallMode: skip`, sin `externalBin`. `tauri-plugin-updater` ya es dependencia.

## 1. Inventario de dependencias Unix

Esfuerzo: S (<0,5 día), M (1-2 días), L (3+ días). Las líneas de tests (`#[cfg(test)]`) se tratan aparte.

### Servicio (crate raíz `src/`) y crates compartidos

| Módulo | Archivo:línea | Dependencia | Sustituto Windows | Esf. |
|---|---|---|---|---|
| Cliente IPC | `crates/client/src/lib.rs:4,85`; `crates/client/src/transport.rs:21-47` | `UnixStream::connect(socket)` | abstracción `ipc::connect(endpoint)` (named pipe) | S |
| Servicio: socket | `src/service.rs:18-19,329,361,474-479,622` | `UnixListener`/`UnixStream`, `set_read_timeout`, socket 0600 | listener de named pipe con DACL de usuario; timeouts (ver riesgo 2) | M |
| Servicio: señales | `src/service.rs:433-447,635` | `libc::signal(SIGTERM/SIGHUP)` | `stop` por RPC + evento con nombre `Local\agent-team-stop-<dir-hash>`; ventana oculta para `WM_ENDSESSION` | M |
| Servicio: permisos/HOME | `src/service.rs:271,276,279,463,469` | `0o700/0o600`, `HOME` | no-op (ACL de `%LOCALAPPDATA%` ya es privada); `home_dir()` común | S |
| Arranque desacoplado | `src/service_restart.rs:11-13,149-152` | `setsid` en `pre_exec` | `creation_flags(DETACHED_PROCESS \| CREATE_NEW_PROCESS_GROUP \| CREATE_NO_WINDOW \| CREATE_BREAKAWAY_FROM_JOB)` | S |
| Reinicio/upgrade | `src/service_restart.rs:145,330-345` | `/proc/self/exe` (borrado), `kill(pid,0)`, `/proc/<pid>/stat` (hora de arranque) | `OpenProcess`+`GetExitCodeProcess`, `GetProcessTimes`; en Windows el exe en uso no se borra: el upgrade lo dirige el instalador (sección 3) | M |
| Forzar reinicio | `src/service_force.rs:15,51,95-116` | `/proc/<pid>/cmdline`, `kill SIGTERM→SIGKILL` | `QueryFullProcessImageNameW` (+ pidfile con token), `stop` RPC → `TerminateProcess` | M |
| Guardia de memoria | `src/service_guard.rs:169-176` | `/proc/self/statm`, `sysconf` | `GetProcessMemoryInfo` (feature ya usada en desktop) | S |
| PATH de login | `src/service_path.rs:15,26-92,97` | `$SHELL -lc`, `/bin/bash`, separador `:` | PATH de registro (`HKCU\Environment` + `HKLM\...\Environment`) + extras (`%USERPROFILE%\.local\bin`, `%APPDATA%\npm`), `std::env::join_paths` | M |
| Biblioteca (lectura segura) | `src/service_library.rs:13,305-308` | `O_NOFOLLOW\|O_NONBLOCK` + `/proc/self/fd` | `FILE_FLAG_OPEN_REPARSE_POINT` + `GetFinalPathNameByHandleW`; rechazar reparse points | M (seguridad) |
| Puente | `src/bridge.rs:12`; `src/bridge.rs:1110-1135` | permisos Unix; `wslpath` | no-op; `wslpath` → identidad en Windows | S |
| Puentes huérfanos | `src/bridge_pids.rs:46,51,71,76-111` | `/proc/<pid>/{cmdline,stat}`, `kill` | ppid por `CreateToolhelp32Snapshot`, imagen por `QueryFullProcessImageNameW`, `TerminateProcess` | M |
| Store | `src/store.rs:75,182-183` (132, 839 ya con `cfg(unix)`) | `HOME`, `kill(pid,0)` | `state_dir()` → `%LOCALAPPDATA%\agent-team`; vivacidad común en `proc_util` | S |
| Hijos de sesión | `src/host.rs:143-156` | `process_group(0)` + `PR_SET_PDEATHSIG` | Job Object por sesión (`KILL_ON_JOB_CLOSE`) + job del servicio | M |
| Plugins Claude | `src/host.rs:176,198` | `plugin_dirs.join(":")` | separador `;` en Windows (supuesto: confirmar cómo lo parte Claude Code) | S |
| Backend común | `src/backend.rs:209-210,298-303,311-316,345-360,545` | `ExitStatusExt::signal`, `kill(-pid,SIGKILL)`, `DirBuilderExt/OpenOptionsExt::mode` | `signal: None` (código NTSTATUS), cerrar job, sin modos | S |
| Cursor / Codex | `src/cursor.rs:712,730,897,955`; `src/codex.rs:597` | `HOME`, `ExitStatusExt`, `Command::new(bin)` | resolución de CLI (sección 2.4) | S + resolución |
| GitHub | `src/github.rs:160-161,206-207` | `process_group`/`kill(-pid)` ya con `cfg(unix)`; en Windows no mata nietos | job object | S |
| Sesiones compartidas | `src/shared_sessions.rs:2326,2361-2370` | `ExitStatusExt`, nombres `libc::SIG*` | `cfg(unix)`; en Windows mostrar código de salida hex | S |
| Escrituras privadas | `src/missions.rs:5`, `src/session_trim.rs:10` | `OpenOptionsExt::mode` | helper `private_open()` con `cfg` | S |
| Sync de skills | `src/sync/mod.rs:275,313,318,376` | `symlink`, permisos, `/proc/<pid>` | junction para carpetas (sin privilegios) o copia; `symlink_file` exige modo desarrollador | M |
| MCP | `src/mcp.rs:97,103,501,503` | `/proc`, `HOME`, `python3` | `proc_util`, `home_dir()`, `py -3`/`python` | S |
| Config | `src/config.rs:693` | `XDG_CONFIG_HOME`/`HOME` | `%APPDATA%\agent-team\config.toml` | S |
| Uso | `src/usage.rs:76` | `curl` | `curl.exe` existe en Win10 1803+; mejor cliente HTTP en Rust a medio plazo | S |
| TUI RPC | `src/tui_rpc.rs:4,56,72,87,134` | socket Unix | fase 1: `cfg(unix)`; luego mismo `ipc` | S |
| TUI | `src/app.rs:256` | `HOME` | `home_dir()` (la TUI no entra en el instalador) | S |
| Portapapeles/adjuntos | `crates/platform/src/{attach,clipboard}.rs` | ya usan `powershell.exe` | nada | 0 |
| Tests | `src/service_force.rs:196-209`, `src/bridge_pids.rs:155`, `src/github.rs:269-280`, `src/permission_rules.rs:319-371`, `src/sync/mod.rs:635-714`, `src/sync/ecc.rs:150`, `src/service_library.rs:401-442`, `src/mcp.rs:616`, `crates/client/src/*` tests | `sh`, `sleep`, `mkfifo`, `symlink`, `/tmp` | `#[cfg(unix)]` y equivalentes Windows donde aporten | M |

Además hay ~40 sitios `/proc/...` o `"/tmp"` solo en tests (por ejemplo `src/session.rs:1147-1171`, `src/shared_sessions.rs:3055-4318`); con `std::env::temp_dir()` o `cfg(unix)` basta.

### Escritorio (`crates/desktop-tauri/src-tauri/src`)

| Módulo | Archivo:línea | Hoy | Cambio | Esf. |
|---|---|---|---|---|
| Selección de transporte | `core.rs:57-70` | Windows = WSL, Unix = socket | Windows = `StdioTransport` hacia el sidecar `agent-team-claude.exe bridge`; WSL queda como opción heredada | S |
| Transporte WSL | `transport/wsl.rs` completo, `transport/mod.rs:6-7`, `transport/unix.rs:82-83` | `wsl.exe`, candidatos `$HOME/.local/bin` | nuevo `transport/native.rs` (spec local, `--kill-stale`/`--safe` iguales); reutilizar `force_restart_args` | S |
| stdio | `transport/stdio.rs:38,174` | ya pone `CREATE_NO_WINDOW` | nada | 0 |
| Terminal de usuario | `commands/shell.rs:154-205`, `bash_single_quote` | `wsl.exe ... bash -lc` | `spawn_native`: `pwsh`/`powershell.exe -NoProfile -Command` (o `cmd /C`), `CREATE_NO_WINDOW`, job para cancelar el árbol | M |
| Generador de prompts | `commands/prompt.rs:19,100-142` | `claude` vía `wsl.exe` y `cd $TMPDIR` | lanzar `claude.exe` resuelto, `current_dir(temp_dir())` | S |
| Rutas | `commands/system.rs:45-59` (`bridge_wslpath`), UI `src/features/shell/path-pick.ts`, `PathPickerDialog.svelte` | conversión Linux↔Windows | identidad en modo nativo; ~26 supuestos POSIX en `ui/src` (`startsWith('/')`, `split('/')`) | M |
| Ajustes/detección | `commands/settings.rs:206-227`, `app.rs:158-172`, `config.rs:22`, `commands/catalog.rs:106,112` | `wsl_detect`, `WslConfig` | `cli_detect` (claude/codex/cursor/git) y aviso de requisitos | S-M |
| Etiqueta de enlace | `sync_types.rs:39` | `unix` o `wsl` | añadir `native` | S |
| Dictado | `dictation.rs:13-36` | ya nativo Windows | nada | 0 |
| Adjuntos | `attachments.rs:101-118` | rama `not(unix)` existente | revisar que use `%LOCALAPPDATA%` | S |

## 2. Decisiones de diseño

### 2.1 Transporte IPC: named pipe (recomendado)

- Mantener la topología: escritorio → `agent-team-claude.exe bridge` (stdio) → servicio por IPC local. Así el escritorio y el protocolo NDJSON no cambian; solo cambia el `StdioSpec`.
- Servicio ↔ puente/cliente: **named pipe** `\\.\pipe\agent-team-<sha8(dir de servicio)>` con DACL explícita (solo el SID del usuario + SYSTEM; SDDL tipo `D:P(A;;GA;;;<SID>)(A;;GA;;;SY)`) y `PIPE_REJECT_REMOTE_CLIENTS`. La DACL por defecto da lectura a Everyone: no usarla.
- Implementación: crate `interprocess` (local sockets síncronos: socket Unix en Linux, named pipe en Windows) detrás de un módulo `ipc` compartido por `crates/client`, `src/service.rs`, `src/bridge.rs` y `src/tui_rpc.rs`. En Linux sigue siendo el mismo socket (sin regresión). Alternativa válida: `windows-sys` a mano con `CreateNamedPipeW`/`ConnectNamedPipe` (más control de timeouts y DACL, más código).
- TCP loopback con token: descartado. Expone puerto a cualquier proceso local, obliga a gestionar el token en disco y choca con firewalls/antivirus corporativos; no aporta nada con un único usuario local. AF_UNIX nativo de Windows (`uds_windows`) es otra opción, pero sin soporte en std y con menos tooling: segunda opción.
- El lock (`service.lock` con `File::try_lock`) ya es multiplataforma. El nombre del pipe sustituye a `service.sock`; el pidfile se mantiene.

### 2.2 Arranque y supervisión sin WSL

- Igual que hoy: el puente hace `ensure()` y arranca `service run` desacoplado (`DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW | CREATE_BREAKAWAY_FROM_JOB`). El servicio sobrevive al cierre de la ventana, como en WSL.
- El servicio crea al arrancar un Job Object propio con `KILL_ON_JOB_CLOSE` y se asigna a él: todos los agentes heredan el job y mueren si el servicio muere (equivale a `PR_SET_PDEATHSIG`). Por sesión administrada, job anidado (Windows 8+) para poder matar el árbol de una sesión sin tocar las demás (equivale a `kill(-pgid)`).
- Parada ordenada: RPC `stop` (ya existe en el bucle) y evento con nombre para `service force`. Para apagado/cierre de sesión de Windows: ventana oculta de solo mensajes que trate `WM_QUERYENDSESSION/WM_ENDSESSION` como `STOP_SIGNALED` (el debounce de 3 s de `sessions.json` acota la pérdida si no llega).
- Sin servicio de Windows (SCM) ni tarea programada: no hacen falta privilegios y el ciclo actual (arranque bajo demanda) ya funciona. Opcional: arranque al iniciar sesión con la clave `Run` de HKCU.
- Un helper `proc_util` (Unix: `/proc` + `kill`; Windows: `OpenProcess`, `GetExitCodeProcess`, `QueryFullProcessImageNameW`, `GetProcessTimes`, `TerminateProcess`) centraliza lo que hoy está repartido entre `store.rs`, `service_force.rs`, `service_restart.rs`, `bridge_pids.rs`, `mcp.rs` y `sync/mod.rs`.

### 2.3 Rutas de datos

- Estado del servicio (`state_dir`): `%LOCALAPPDATA%\agent-team\` (no roaming: hay pidfile, lock, logs y sesiones de varios MB). Config: `%APPDATA%\agent-team\config.toml`. Config local del escritorio: la que ya resuelve Tauri (`app_config_dir`).
- Un único `home_dir()` (crate `dirs` o `USERPROFILE`) reemplaza los `HOME` de `store.rs:75`, `service.rs:279`, `mcp.rs:501`, `config.rs:693`, `cursor.rs:712`, `app.rs:256`. Las CLIs usan `%USERPROFILE%\.claude`, `.codex`, `.cursor` en Windows, así que `sync` funciona con `home_dir().join(...)`.
- Migración desde WSL: fuera de alcance de la v1; como mucho, un importador opcional que lea `\\wsl$\<distro>\home\<user>\.local\state\agent-team` (pregunta abierta 3).

### 2.4 Lanzamiento de claude/codex/cursor nativos

- `std::process::Command::new("codex")` en Windows solo encuentra `codex.exe`, no los shims `.cmd` de npm. Además, desde Rust 1.77 los `.cmd/.bat` pasan por `cmd.exe` con escapado estricto y fallan con argumentos con saltos de línea (por ejemplo `--append-system-prompt`, `--settings` JSON). No hay que lanzar `.cmd`.
- Nuevo `cli_resolve.rs`: busca en el PATH de servicio, en este orden: `<bin>.exe`; si solo hay `<bin>.cmd`/`.ps1` de npm, leer el shim y lanzar `node.exe <script.js>` directamente; y error claro si no aparece. Cachear la resolución por sesión de servicio.
- claude: instalador nativo oficial → `%USERPROFILE%\.local\bin\claude.exe` (supuesto, verificar). Claude Code en Windows exige Git for Windows para su herramienta Bash (`CLAUDE_CODE_GIT_BASH_PATH`): detectarlo y avisar.
- codex: el paquete npm incluye un binario nativo de Windows; resolverlo o usar `node` + `bin/codex.js` (supuesto, verificar). Su sandbox `workspace-write` en Windows nativo es experimental: revisar el valor por defecto (`config.rs:816`).
- cursor-agent: confirmar que hay build nativa Windows y su forma de instalación (supuesto). Si no la hay, desactivar el backend en Windows y documentar la excepción en `docs/cursor-parity.md`.
- ConPTY: no hace falta (todo es stream-json por tuberías). Solo haría falta si se quisiera una terminal interactiva real en la UI.

### 2.5 Terminal de usuario (`commands/shell.rs`)

- Hoy ejecuta una línea con `bash -lc` dentro de WSL. En nativo: `pwsh -NoProfile -NonInteractive -Command <línea>` si existe, si no `powershell.exe`; `cwd` como ruta Windows. Cancelación con job object (mata el árbol, no solo el shell). Exponer la elección de shell en ajustes (PowerShell, cmd, Git Bash si está instalado).

### 2.6 Señales y salida de procesos

- `ExitStatusExt::signal` no existe: en Windows `signal = None` y el código NTSTATUS en hex (`0xC000013A` = Ctrl+C, `0xC0000005` = violación de acceso) para `shared_sessions.rs:2361-2370`.
- SIGTERM→SIGKILL (`service_force.rs`, `bridge_pids.rs`) pasa a: RPC/evento de parada → espera `term_grace` → `TerminateProcess`. No usar `GenerateConsoleCtrlEvent` (requiere consola compartida).

## 3. Empaquetado

- **Sidecar**: `bundle.externalBin: ["binaries/agent-team-claude"]` en `tauri.conf.json`. Tauri exige el archivo `binaries/agent-team-claude-x86_64-pc-windows-msvc.exe`: `build-windows.sh` debe compilar antes `cargo xwin build --release --target x86_64-pc-windows-msvc -p agent-team-claude` y copiarlo con ese nombre. NSIS lo instala junto a `agent-team-desktop.exe` (sin sufijo); el escritorio lo resuelve con `current_exe().parent().join("agent-team-claude.exe")`. El servicio debe compilarse con `windows_subsystem = "console"` pero lanzarse siempre con `CREATE_NO_WINDOW`.
- **Instalación per-user**: mantener `installMode: currentUser` (sin UAC, en `%LOCALAPPDATA%\Programs\DeskPilot`), coherente con datos en `%LOCALAPPDATA%`.
- **Actualizaciones**: el instalador no puede sobrescribir un `agent-team-claude.exe` en ejecución. Añadir `bundle.windows.nsis.installerHooks` (`.nsh` con `NSIS_HOOK_PREINSTALL`) que ejecute `agent-team-claude.exe service stop` (y `taskkill /F` de respaldo) antes de copiar. Esto sustituye la detección de "exe reemplazado" de `service_restart.rs:145` en Windows.
- **WebView2**: cambiar `webviewInstallMode` de `skip` a `embedBootstrapper` (+~1,8 MB; descarga el runtime si falta, requiere red la primera vez). `offlineInstaller` (+~127 MB) solo si hay equipos sin red. Windows 11 y casi todo Windows 10 actualizado ya traen WebView2.
- **Firma y SmartScreen**: sin firma, SmartScreen muestra "Windows protegió su PC" hasta acumular reputación. Opciones: certificado OV/EV, o Azure Trusted Signing (económico; requiere entidad verificable). Firmar ambos exe y el instalador; desde WSL vale `osslsigncode` (con certificado en archivo) o la `signCommand` de Tauri con `jsign`/`AzureSignTool`. Defender puede marcar un exe sin firma que lanza procesos y crea pipes: otra razón para firmar. La firma del updater (minisign, `tauri-plugin-updater`) es independiente.
- **Compilación**: se puede todo desde WSL con `cargo-xwin` + `makensis` + `llvm-rc` (ya funciona hoy). Runner Windows (GitHub Actions `windows-latest`) solo recomendable para CI reproducible y para firmar con HSM; no es imprescindible.

## 4. Fases

Regla común: tras cada fase, `cargo test` y `cargo clippy` en Linux siguen verdes (sin regresión en WSL/Linux).

| Fase | Contenido | Verificación | Dónde |
|---|---|---|---|
| F1 Compila | Módulo `ipc` con `interprocess` (cliente, servicio, puente; `tui_rpc` con `cfg(unix)`); helpers `proc_util`, `home_dir()`, `private_open()`; `cfg(unix)` en señales, permisos, `/proc`, `ExitStatusExt`, `setsid`, `prctl`, symlinks; stubs Windows que devuelven error explícito donde aún no hay implementación | `cargo check --target x86_64-pc-windows-msvc -p agent-team-claude` (y `-p agent-team-client`) sin errores; `cargo xwin clippy` limpio | WSL |
| F2 Servicio vivo en Windows | Named pipe con DACL; arranque desacoplado; job del servicio y por sesión; `proc_util` real; `service_path` por registro; parada por RPC/evento; `state_dir` en `%LOCALAPPDATA%` | `cargo xwin test --target x86_64-pc-windows-msvc` ejecutando los `.exe` por interop de WSL; prueba manual: `agent-team-claude.exe service run` + `agent-team-claude.exe bridge` responde `status`; matar el servicio mata a sus hijos | WSL (interop) |
| F3 CLIs nativos | `cli_resolve.rs`; `;` en `CLAUDE_CODE_PLUGIN_DIRS`; detección de Git Bash; codex y cursor (o desactivar cursor) | sesión claude real con permiso y reanudación; codex y cursor ídem; prompts multilínea | Windows real (interop sirve para la primera pasada) |
| F4 Escritorio nativo | `transport/native.rs`; `core.rs` selecciona nativo; `shell.rs` y `prompt.rs` sin WSL; `bridge_wslpath` identidad; `cli_detect`; rutas Windows en la UI | `cargo xwin check` del escritorio; tests de `transport` y `shell` (las de `bash` pasan a `cfg(unix)`); `pnpm test` de la UI | WSL + Windows real |
| F5 Instalador | `externalBin`, hook NSIS de parada, `embedBootstrapper`, `build-windows.sh` compila y copia el sidecar | instalar, actualizar encima con el servicio en marcha y desinstalar en una VM/Windows Sandbox **sin WSL** y con PATH limpio | Windows real limpio |
| F6 Firma y publicación | certificado, `signCommand`, updater | SmartScreen sin aviso (o con aviso esperado), Defender sin alertas | Windows real |

Desde WSL se puede: compilar todo, comprobar tipos, ejecutar tests nativos de Windows por interop (pipes, jobs, procesos). Exige Windows real limpio: ausencia de WSL en el PATH y el entorno, instalación/actualización NSIS, WebView2 ausente, SmartScreen/Defender, y CLIs instalados por sus instaladores Windows.

## 5. Riesgos y preguntas abiertas

Riesgos:
1. Resolución de CLIs en Windows (shims `.cmd`, escapado de argumentos de Rust ≥ 1.77, Git Bash para Claude, sandbox de codex). Es lo que más puede romper sesiones reales.
2. Timeouts de lectura/escritura por conexión (`service.rs:364-367`): los named pipes síncronos no tienen `set_read_timeout`. Hace falta un vigilante que cierre el handle al vencer el plazo, o I/O solapada. Afecta la protección contra clientes colgados.
3. Seguridad de `service_library.rs:305-308` (anti-symlink/FIFO) y del pipe (DACL): requiere revisión con `security-review`.
4. Upgrade con el servicio vivo y sesiones en curso: el hook NSIS las cortará; el modo de reanudación debe cubrirlo.
5. UI con supuestos POSIX en rutas (~26 sitios) y paridad Claude|Codex|Cursor si cursor-agent no tiene build Windows estable.

Preguntas para el usuario (máx. 5):
1. ¿Mantener WSL como modo alternativo en ajustes, o eliminarlo cuando el nativo funcione?
2. ¿cursor-agent es imprescindible en Windows nativo, o se acepta desactivarlo si no hay build estable?
3. ¿Hace falta migrar sesiones/misiones existentes desde la distro WSL, o se empieza de cero?
4. Firma: ¿hay certificado de firma de código o se contrata Azure Trusted Signing (requiere entidad verificable)?
5. Terminal de usuario: ¿PowerShell por defecto, o Git Bash si está instalado (más parecido a hoy)?
