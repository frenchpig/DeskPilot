# agent-team-claude (v2.0)

Front-end propio en Rust para Claude Code, con varios proyectos y sesiones abiertas a la vez. Lanza un `claude -p` por sesión con `stream-json` bidireccional (como hace `agent-control`, pero interactivo) y dibuja su propia interfaz, con el mismo estilo y las mismas cajas que el mod `agent-team` de Node (v1.0, que vive aparte en `~/.claude/mods/agent-team`).

## Uso

```bash
cargo build --release
./target/release/agent-team-claude                # restaura tus sesiones; si no hay, abre el selector de proyectos
./target/release/agent-team-claude --no-restore   # empieza sin restaurar
./target/release/agent-team-claude --model haiku --no-motion --config otra.toml
```

**Abrirla como una app de Windows** (sin Zellij ni pestañas de terminal de por medio, igual que el gestor): el acceso directo «Agent Team» del menú Inicio abre una ventana propia de Windows Terminal en modo enfoque, con paleta hacker y icono propio. Se crea con `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w scripts/install-wsl.ps1)" -Distro "$WSL_DISTRO_NAME" -Binary "$HOME/.local/bin/agent-claude" -Icon "$(wslpath -w res/agent-team.ico)"` (añade `-Desktop` para un acceso directo en el escritorio). No instala ningún .exe: llama a `wt.exe` y `wsl.exe`, y el perfil va en un fragmento de Windows Terminal que no toca tu configuración. Windows Terminal se queda con `Alt+Enter` (pantalla completa) y `F11`, por eso el salto de línea es `Ctrl+J`.

**Teclas** (todas se pueden cambiar en `[keys]` del config; los valores por defecto evitan los de Zellij):

| Acción | Tecla |
|---|---|
| Nueva sesión (selector de proyectos) | `F2` |
| Cerrar pestaña | `Ctrl+W` |
| Pestaña anterior / siguiente | `F5` / `F6` |
| Ir a la pestaña N | `Alt+1..9` |
| Modo de permisos (default → acceptEdits → plan → auto, en caliente; también el botón «⇄ modo») | `Shift+Tab` |
| Modo del chat (zen → hacker → original) | `F3` |
| Modelo en caliente (opus → sonnet → haiku, desde el próximo turno; también el botón «◆») | `F7` |
| Planes guardados (`~/.claude/plans`): buscar, leer con Markdown y pedir a la sesión que implemente uno (`i`) | `F8` |
| Historial del swarm: todas las rondas de subagentes de la sesión, la más reciente primero (la caja SWARM muestra solo la ronda actual; una ronda nueva empieza al lanzar un subagente cuando todos los anteriores terminaron) | `F12` |
| Adjuntar la imagen del portapapeles (captura con `Win+Shift+S` o archivo copiado en el Explorador; también `Ctrl+V` si la terminal lo deja pasar) | `Alt+V` |
| Copiar la última respuesta al portapapeles | `Alt+C` |
| Buscar en el chat (resalta, `↑`/`Enter` anterior, `↓` siguiente, `Esc` cierra) | `Ctrl+F` |
| Modo selección: suelta el ratón para seleccionar y copiar texto con la terminal (otra vez para volver) | `F9` |
| Reiniciar `claude` si terminó (retoma la conversación; el chat muestra el motivo de la salida) | `F4` |
| Interrumpir el turno | `Ctrl+C` |
| Salir (guarda las sesiones) | `F10` |
| Responder un permiso de cualquier pestaña | `Alt+y` permite · `Alt+d` deniega |
| Desplazar chat / panel | `PgUp`/`PgDn` · `Alt+PgUp`/`Alt+PgDn` |
| Enviar / salto de línea | `Enter` / `Ctrl+J` (también `Shift+Enter` o `Alt+Enter` donde el terminal los distinga) |

Ratón: clic en pestañas, botones y filas; rueda sobre el chat o el panel. Permisos en la pestaña activa: `y`/`Enter` permite, `s` permite y lo recuerda en la sesión, `a` permite siempre (Claude guarda la regla en `.claude/settings.local.json`), `n`/`Esc` deniega y `d` deniega con un motivo que escribes en la entrada (`Enter` lo envía, `Esc` vuelve). `s` y `a` solo aparecen cuando Claude propone reglas. Si llegan varios permisos a la vez se encolan («+N en cola»). **Planes** (modo plan, `ExitPlanMode`): el plan se muestra completo con Markdown y scroll (`↑↓`, `PgUp`/`PgDn`); `y`/`Enter` lo aprueba y pasa a `claude.plan_approve_mode` (por defecto `auto`), `e` aprueba en `acceptEdits`, `m` en `default`, `d` pide cambios con un comentario y `n`/`Esc` lo rechaza. Si un atajo de tu config repite otro o taparía el tecleo normal (una letra sola), la app avisa con el nombre del campo y no arranca.

**Imágenes:** `Alt+V` adjunta lo que haya en el portapapeles (en WSL lo lee con `powershell.exe`; en Linux con `wl-paste` o `xclip`). También puedes arrastrar archivos PNG, JPEG, GIF o WebP a la ventana, o pegar su ruta (de Windows o de Linux). Las imágenes aparecen sobre la entrada como `[📎 nombre · tamaño]` y se envían con el próximo mensaje (Enter con la entrada vacía las manda solas). `Retroceso` con la entrada vacía quita la última. Máximo 3,75 MB por imagen (límite de la API).

**Autocompletar:** al empezar el mensaje con `/` aparece la lista de comandos de la sesión (skills, comandos de plugins e integrados, con su descripción). `@` en cualquier parte del mensaje abre los archivos y carpetas del proyecto (`git ls-files` si es un repo; si no, recorre la carpeta sin `target`, `node_modules`…). `↑↓` eligen, `Tab`/`Enter` completan y `Esc` cierra. Una `@mención` le pasa a Claude el contenido del archivo junto con tu mensaje, sin que tenga que leerlo con herramientas: «revisa @src/app.rs y dime…».

**Proyectos:** la lista es tuya y el selector tiene buscador: escribe y se filtra al instante (difuso, sin importar mayúsculas ni acentos; `pp` encuentra «Primeros Pueblos»). `↑↓` eligen, `Enter` abre, `Esc` limpia la búsqueda y luego cierra. `Ctrl+A` agrega una ruta (acepta `~`; también está la fila «＋ agregar proyecto»), `Supr` quita el elegido de la lista (no borra nada del disco), `Ctrl+R` lo renombra. Al elegir un proyecto ves sus sesiones anteriores, también con buscador por título, o abres una nueva (se listan leyendo los transcripts de `~/.claude/projects`). Al salir se guardan las pestañas abiertas y al volver se retoman con `--resume`, conservando el contexto.

Estado en `~/.local/state/agent-team-claude/` (`projects.toml`, `sessions.toml`). Configuración en `~/.config/agent-team-claude/config.toml` (ver `config.example.toml`). `NO_COLOR` apaga los colores.

## Qué se ve (paridad con el mod v1.0)

Cabecera con robot animado según la acción, prompt, barra de actividad, hex, comentario `💭`, contexto con color por nivel, costo real en USD y botones `compactar` (`/compact`), `ship it` (doble pulsación) e `interrumpir` · PLAN por fases con el trabajo atribuido a cada una (herramientas, Δ líneas, archivos, subagentes con modelo y comentario final) · formulario de preguntas del modelo (`AskUserQuestion`: opción única o múltiple, campo «otra», ENVIAR) · cajas `usuario` y `orquestador` (Markdown, plegable) · DIFF · CODE (simulador de tecleo) · ULTRACODE (workflows con sus fases reales, leídos de `~/.claude/projects/.../workflows`) · SWARM · ACTIVIDAD · RECAP · LOG · alertas de contexto ≥85 % y turno >2 min. Un `Bash` que escribe archivos (`cat >`, `sed -i`, `tee`…) cuenta como edición.

La cabecera muestra también el uso de la cuenta (`SEM` semanal con su reinicio y `5H`), compartido entre pestañas y guardado en `usage.toml` para verlo al abrir la app; la ventana de contexto arranca con la última vista (o `claude.context_window`). La caja ORIGEN (`origin` en `layout.modules`) guarda la primera solicitud de la conversación.

### Panel CONFIG

`Alt+S` (o el botón `⚙ config` de la cabecera, también desde el selector de proyectos) abre todas las opciones de `config.toml` por sección (Claude, Codex, Cursor, Interfaz, Panel, Colores, Atajos) con buscador. Enter edita o alterna, ←/→ rota las opciones cerradas, Supr vuelve al valor por defecto. Cada cambio se valida (TOML y atajos repetidos) y se guarda al momento; colores, atajos, interfaz y panel se aplican en caliente, lo de los agentes vale para las sesiones nuevas. Al guardar desde el panel se pierden los comentarios del archivo.

### Codex y Cursor como agente principal

Al elegir proyecto, el selector ofrece `＋ nueva sesión · Claude / Codex / Cursor`. Cada pestaña recuerda su agente al reabrir. Configuración en `[codex]` y `[cursor]` (ver `config.example.toml`) y protocolos en `docs/backends.md`.

- **Codex** (`codex app-server`): streaming, comandos y ediciones con aprobación en la caja de permisos (permitir, «siempre» = para la sesión, denegar), interrupción, imágenes, cambio de modelo y de política de aprobación, uso semanal. Sin costo en USD.
- **Cursor** (`cursor-agent -p`): un proceso por mensaje, sigue la conversación con `--resume`. Sin aprobaciones por turno: el modo (`ask`, `plan`, `default`, `force`) decide qué puede hacer. Interrumpir mata el proceso. Imágenes por ruta. Sin costo, ventana de contexto ni uso de cuenta.
- En ambos no hay `/compact`, PLAN por fases, preguntas del modelo ni historial visible al retomar (la conversación sí se retoma).

Los hijos `claude` arrancan sin el mod v1.0 (se fija `CLAUDE_CODE_PLUGIN_DIRS` con `--settings`); `claude.plugin_dirs` permite cargar otros, p. ej. `model-router`.

## Diferencias y límites

- **Fases del PLAN:** `TodoWrite` no existe en modo headless; la app pide al modelo (con `--append-system-prompt`) que publique su plan en un bloque ` ```plan ` (`- [ ]`, `- [~]`, `- [x]`). Si el modelo no lo hace, la caja PLAN no aparece. Desactivable con `claude.plan_prompt = false`.
- Al retomar una sesión, el chat se reconstruye desde el transcript de `~/.claude/projects` (mensajes, herramientas y el último PLAN; hasta 500 elementos, en segundo plano). Los subagentes, el costo y las cajas de actividad del pasado no se recuperan.
- Las sesiones que ya tengas abiertas en otras terminales no se pueden controlar ni listar: cada una es otro proceso.
- Los comandos `/` de plugins y los mods de Claude no dibujan aquí; solo funciona lo que ejecuta `claude -p` (`/compact`, `/clear`, `/context` y `/cost` sí; `/clear` también limpia el chat y el panel).
- `ship it` envía ese texto como mensaje; que se active la skill depende de tu configuración de Claude.

## Rendimiento

Con 2 sesiones inactivas: ~4,5 MB de RAM, 0 % de CPU, 3 hilos. Redibuja solo si algo cambia, o cada `busy_tick_ms` mientras alguna sesión trabaja.

## Desarrollo

`cargo test` (187 pruebas; los fixtures de `tests/fixtures` son salidas reales de `claude -p` y JSON de workflows con el mismo formato pero sin contenido), `cargo clippy --all-targets -- -D warnings`. Módulos: `host` (hijo `claude`), `event` (parser), `model` (estado), `session`/`app` (pestañas), `store` (persistencia), `workflows`, `ask`, `input` (editor), `markdown`, `ui/` (cajas, panel con scroll, chat, selector).
