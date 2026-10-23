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
| Proyecto anterior / siguiente | `Shift+F5` / `Shift+F6` |
| Mostrar / ocultar el árbol de proyectos | `Alt+P` |
| Modo de permisos (default → acceptEdits → plan → auto, en caliente; también el botón «⇄ modo») | `Shift+Tab` |
| Modo del chat (zen → marcos → original; con `ui.chat_mode = auto` arranca en el del tema) | `F3` |
| Tema de toda la app (v1.0 → nordico → ambar → papel → synthwave → contraste; se guarda en `config.toml`) | `Alt+T` |
| Modelo en caliente (opus → sonnet → haiku, desde el próximo turno; también el botón «◆») | `F7` |
| Planes guardados (Claude + Cursor; en pestaña Cursor con plan enlazado abre ese plan primero, `Esc` lista todos): `i`/`y`/Enter implementar | `F8` |
| Historial del swarm: todas las rondas de subagentes de la sesión, la más reciente primero (la caja SWARM muestra solo la ronda actual; una ronda nueva empieza al lanzar un subagente cuando todos los anteriores terminaron) | `F12` |
| Worktrees del proyecto activo: rama, archivos con cambios (`+` indexados, `~` modificados, `?` nuevos, `!` conflictos), commits por delante/detrás de la base, último commit y cambios recientes (worktree nuevo o retirado, commits, archivos). Se relee cada `ui.worktrees_secs` (5 s); `r` relee al momento. También `/worktrees` y el botón de la caja WORKTREES, que aparece con 2+ worktrees | `Alt+W` |
| Adjuntar la imagen del portapapeles (captura con `Win+Shift+S` o archivo copiado en el Explorador; también `Ctrl+V` si la terminal lo deja pasar) | `Alt+V` |
| Copiar la última respuesta al portapapeles | `Alt+C` |
| Buscar en el chat (resalta, `↑`/`Enter` anterior, `↓` siguiente, `Esc` cierra) | `Ctrl+F` |
| Modo selección: suelta el ratón para seleccionar y copiar texto con la terminal (otra vez para volver) | `F9` |
| Reiniciar `claude` si terminó (retoma la conversación; el chat muestra el motivo de la salida) | `F4` |
| Interrumpir el turno | `Ctrl+C` |
| Salir (las sesiones se guardan solas al cambiar; con turnos en marcha pide confirmación, `F10` otra vez sale) | `F10` |
| Responder un permiso de cualquier pestaña | `Alt+y` permite · `Alt+d` deniega |
| Desplazar chat / panel | `PgUp`/`PgDn` · `Alt+PgUp`/`Alt+PgDn` |
| Enviar / salto de línea | `Enter` / `Ctrl+J` (también `Shift+Enter` o `Alt+Enter` donde el terminal los distinga) |

Ratón: clic en pestañas, botones y filas; rueda sobre el chat o el panel. El pie muestra los atajos que caben en el ancho, empezando por los más útiles para lo que pasa (interrumpir mientras se trabaja, reiniciar si el agente terminó). Con muchas pestañas, la barra muestra una ventana que siempre incluye la activa, con `‹N` y `N›` para las ocultas, y cada pestaña lleva un mini medidor de contexto. Una pestaña de fondo que termina un turno queda marcada con `✔` hasta que la mires y hace sonar la campana (`ui.notify = bell | osc9 | off`). Lo mismo pasa si pide permiso. Permisos en la pestaña activa: `y`/`Enter` permite, `s` permite y lo recuerda en la sesión, `a` permite siempre (Claude guarda la regla en `.claude/settings.local.json`), `n`/`Esc` deniega y `d` deniega con un motivo que escribes en la entrada (`Enter` lo envía, `Esc` vuelve). `s` y `a` solo aparecen cuando Claude propone reglas. Un `Edit`, `MultiEdit` o `Write` muestra el diff coloreado con contexto. Un `Bash` muestra el comando completo, y si no cabe, `↑↓` lo desplazan con un aviso de cuántas líneas faltan: nada se recorta en silencio. Mientras hay un diálogo abierto siguen funcionando las pestañas (`F5`/`F6`, `Alt+N`), `PgUp`/`PgDn` sobre el chat e interrumpir. Si llegan varios permisos a la vez se encolan («+N en cola»), y si Claude retira uno, desaparece solo. **Planes** (modo plan, `ExitPlanMode`): el plan se muestra completo con Markdown y scroll (`↑↓`, `PgUp`/`PgDn`); `y`/`Enter` lo aprueba y pasa a `claude.plan_approve_mode` (por defecto `auto`), `e` aprueba en `acceptEdits`, `m` en `default`, `d` pide cambios con un comentario y `n`/`Esc` lo rechaza. Si un atajo de tu config repite otro o taparía el tecleo normal (una letra sola), la app avisa con el nombre del campo y no arranca.

**Imágenes y PDF:** `Alt+V` adjunta lo que haya en el portapapeles (en WSL lo lee con `powershell.exe`; en Linux con `wl-paste` o `xclip`, eligiendo el mejor formato disponible). También puedes arrastrar a la ventana archivos PNG, JPEG, GIF, WebP o PDF, o pegar su ruta (de Windows o de Linux). Aparecen sobre la entrada como `[📎 nombre · 1920×1080 · tamaño]` y se envían con el próximo mensaje (Enter con la entrada vacía los manda solos). `Retroceso` con la entrada vacía quita el último. Una imagen que pasa del límite de la API (3,75 MB) o de 3136 px se reduce a 1568 px y se recomprime en JPEG en vez de rechazarse (la etiqueta dice «reducida»). Los PDF van a Claude como documento, y a Codex y Cursor por ruta. Esos archivos se escriben en `~/.local/state/agent-team-claude/adjuntos` (0700) y se borran al día siguiente.

**Errores y salida:** si un turno falla, el chat muestra el motivo real (sin créditos, prompt demasiado largo, API caída…) en rojo. Una herramienta que falla muestra el final de su salida debajo. Si un envío falla o la sesión terminó, el texto vuelve a la entrada. Con Codex y Cursor, un mensaje escrito con el turno en marcha queda en cola (`⧗N` en la pestaña) y sale al terminar.

**Comandos locales:** `/export [ruta]` guarda la conversación en Markdown en la carpeta del proyecto (`chat-<fecha>.md` por defecto) sin mandarla al agente. Al retomar una sesión, `↑` en la entrada recorre también lo que escribiste antes.

**Autocompletar:** al empezar el mensaje con `/` aparece la lista de comandos de la sesión (skills, comandos de plugins e integrados, con su descripción). `@` en cualquier parte del mensaje abre los archivos y carpetas del proyecto (`git ls-files` si es un repo; si no, recorre la carpeta sin `target`, `node_modules`…). `↑↓` eligen, `Tab`/`Enter` completan y `Esc` cierra. Una `@mención` le pasa a Claude el contenido del archivo junto con tu mensaje, sin que tenga que leerlo con herramientas: «revisa @src/app.rs y dime…».

**Proyectos:** la lista es tuya y el selector tiene buscador: escribe y se filtra al instante (difuso, sin importar mayúsculas ni acentos; `pp` encuentra «Primeros Pueblos»). `↑↓` eligen, `Enter` abre, `Esc` limpia la búsqueda y luego cierra. `Ctrl+A` agrega una ruta (acepta `~`; también está la fila «＋ agregar proyecto»), `Supr` quita el elegido de la lista (no borra nada del disco), `Ctrl+R` lo renombra. Al elegir un proyecto ves sus sesiones anteriores, también con buscador por título, o abres una nueva (se listan leyendo los transcripts de `~/.claude/projects`). Al salir se guardan las pestañas abiertas y al volver se retoman con `--resume`, conservando el contexto.

Estado en `~/.local/state/agent-team-claude/` (`projects.toml`, `sessions.toml`). Configuración en `~/.config/agent-team-claude/config.toml` (ver `config.example.toml`). `NO_COLOR` apaga los colores.

**Misiones multi-proyecto:** equipos editables con Claude, Codex y Cursor. Elige un coordinador separado y su modelo; cada miembro propone su plan, el coordinador los alinea y solicita aprobación antes de ejecutar. Las misiones tienen su sección **◆ MISIONES** arriba del árbol de proyectos y una vista propia que no bloquea las pestañas (`Alt+M` o `/mision` la alternan): barra de etapas, un carril por agente con la línea de tiempo de sus tareas, eventos en vivo, detalle de cada tarea, plan y tarjetas de permisos y preguntas. El servicio local conserva el trabajo al cerrar la TUI y también se utiliza desde MCP. [Uso, permisos y recuperación](docs/misiones.md).

**Codex:** el botón **modo: normal/plan** y los comandos `/plan` y `/normal` cambian la colaboración desde el próximo turno. El modo plan investiga y propone; para implementar, vuelve a normal y envía la instrucción. La elección se conserva al reabrir la pestaña. Las preguntas de Codex usan el formulario de opciones y texto libre de la app; Esc las cancela. Los avances de `update_plan` se muestran en las fases del panel.

`F7` usa el catálogo anunciado por Codex cuando `codex.model_cycle` está vacío; una lista explícita conserva tu rotación propia. El catálogo no garantiza acceso a cada modelo: Codex valida su uso al comenzar el turno.

Los permisos son independientes: `Shift+Tab` rota `untrusted`, `on-request` y `never`. En `Alt+S → Codex` puedes fijar `permission_mode = never` para las nuevas sesiones; debe estar incluido en `mode_cycle`. `never` evita las aprobaciones de ejecución, pero conserva el sandbox configurado. `sandbox = danger-full-access` elimina ese aislamiento. Los controles de colaboración, sandbox y razonamiento de CONFIG afectan a nuevas sesiones; las políticas administradas de Codex siguen vigentes. El botón compactar y `/compact` solicitan compactación nativa cuando el turno está libre.

**Clonar desde GitHub:** en el selector de proyectos (`F2`), elige «＋ clonar desde GitHub» o pulsa `Ctrl+G`. Escribe `propietario/repositorio`, una URL `https://github.com/propietario/repositorio` o `git@github.com:propietario/repositorio.git`. Enter propone una carpeta dentro de tu directorio personal; puedes cambiarla y confirmar con Enter. Tab cambia de campo. La carpeta contenedora debe existir y el destino debe ser nuevo. La clonación no bloquea la interfaz y, al terminar, guarda el proyecto y abre el selector de sesiones. Esc cancela; un fallo o cancelación puede dejar una carpeta parcial que debes revisar o sustituir por otro destino. Para repos privados, configura antes las credenciales de Git o una clave SSH: no se solicitan contraseñas dentro de la TUI. La operación vence a los 15 minutos.

## Qué se ve (paridad con el mod v1.0)

Cabecera con robot animado según la acción, prompt, barra de actividad, hex, comentario `💭`, contexto con color por nivel, costo real en USD y botones `compactar` (`/compact`), `ship it` (doble pulsación) e `interrumpir` · PLAN por fases con el trabajo atribuido a cada una (herramientas, Δ líneas, archivos, subagentes con modelo y comentario final) · formulario de preguntas del modelo (`AskUserQuestion`: opción única o múltiple, campo «otra», ENVIAR) · cajas `usuario` y `orquestador` (Markdown, plegable) · DIFF · CODE (simulador de tecleo) · ULTRACODE (workflows con sus fases reales, leídos de `~/.claude/projects/.../workflows`) · SWARM · ACTIVIDAD · RECAP · LOG · alertas de contexto ≥85 % y turno >2 min. Un `Bash` que escribe archivos (`cat >`, `sed -i`, `tee`…) cuenta como edición.

Las barras de la cabecera (`CTX`, `SEM` y `5H`) tienen resolución de 1/8 de celda y ocupan el ancho del panel. `CTX` marca los umbrales de aviso. `SEM` y `5H` marcan con `┃` dónde estarías a ritmo parejo y dicen si vas por encima o por debajo. Con poca altura (o `ui.compact = on`) la cabecera omite el personaje del tema y deja el estado y los botones. ACTIVIDAD tiene una franja de los últimos 60 s coloreada por tipo de acción. RECAP lleva sparklines de tiempo, tokens, herramientas y costo por turno. DIFF muestra `@@ archivo +N −M` con contexto y fondo. Los bloques de código del chat llevan barra lateral, lenguaje, resaltado y fondo. El historial del swarm (`F12`) dibuja un Gantt por ronda. `theme.preset` elige el tema de toda la app (`Alt+T` lo cambia al vuelo). Cada tema cambia los colores, el fondo y los bordes, y además:

- **Estructura:** lado del panel, posición de las pestañas, cajas completas, como regla (`── PLAN ──`) o solo con título, densidad y cajas que muestra.
- **Personaje y animación:** mascota, indicador de trabajo, cursor, barra de actividad, ruido de datos, velocidad del tecleo y si hay parpadeo.
- **Glifos:** iconos de estado y de herramientas, caracteres de barras y sparklines, y viñetas, citas y reglas del Markdown.

| Tema | Estructura | Personaje y animación |
|---|---|---|
| `v1.0` | el clásico: todo enmarcado | robot, braille, barrido `█▓▒░` y hex |
| `nordico` | cajas en regla, chat sin marco, menos cajas | búho, animación pausada |
| `ambar` | pestañas abajo, denso y en MAYÚSCULAS | terminal VT100, ASCII y tecleo lento |
| `papel` | tema claro, cajas solo con título | sin personaje ni parpadeo, texto instantáneo |
| `synthwave` | panel ancho | casete con bobinas que giran y ecualizador |
| `contraste` | bordes dobles, margen amplio | nada se mueve ni parpadea |

El lado del panel del agente (info y respuestas) lo eliges tú con `layout.side = "right" | "left"`; ningún tema lo cambia. El resto de `[layout]` (`tabs`, `frames`, `side_width_pct`, `modules`) manda en todos los temas si lo escribes; en `auto`, `0` o `[]` decide el tema. Cada color básico escrito en `[theme]` anula el del tema, y los roles (`border`, `focus`, `muted` y fondos) se derivan de ellos mezclando hacia el fondo del tema, así que también funcionan en el tema claro. Con `NO_COLOR` se quitan los colores y se conservan la estructura, los marcos y los textos del tema.

La cabecera muestra el uso de la cuenta (`SEM` / `5H`) y el contexto (`CTX`) **del agente de la pestaña**: Claude y Codex informan límites y ventana; Cursor pinta `CTX` con los tokens del `result` y una ventana inferida del modelo (`1M` en el nombre, `[context=…]`, o 200k por defecto). El límite de plan (`SEM`) aún no llega por el CLI headless. `usage.toml` guarda límites y ventanas por agente (un archivo antiguo plano se migra solo a Claude). CTX no se inventa si la ventana es 0. La caja ORIGEN (`origin` en `layout.modules`) guarda la primera solicitud de la conversación.

### Panel CONFIG

`Alt+S` (o el botón `⚙ config` de la cabecera, también desde el selector de proyectos) abre todas las opciones de `config.toml` por sección (Claude, Codex, Cursor, Interfaz, Panel, Colores, Atajos) con buscador. Enter edita o alterna, ←/→ rota las opciones cerradas, Supr vuelve al valor por defecto; `●` marca lo que difiere del valor por defecto y cada opción muestra su ayuda (en Atajos, también el formato). Cada cambio se valida (tipo, rango, colores, cajas, atajos repetidos) y se guarda al momento en el archivo que se cargó (`--config` incluido), conservando sus comentarios; la línea de estado confirma qué quedó y si se aplica al momento (colores, atajos, interfaz, panel, ciclos) o vale para las sesiones nuevas (binario, modelo, modo de arranque). Los valores que quitan protecciones (`bypassPermissions`, `danger-full-access`, `force`…) piden un segundo Enter.

`mode_cycle` de cada agente es la lista de **modos disponibles**: Enter abre casillas (←/→ elige, Espacio activa o desactiva). Shift+Tab rota solo entre los activos, la sesión arranca en uno de ellos y al aprobar un plan solo se ofrecen esos (con `["auto", "plan"]` desaparecen `e`/acceptEdits y `m`/default). Si se edita `config.toml` a mano con la app abierta, se recarga solo en un segundo y el pie dice qué cambió.

### Codex y Cursor como agente principal

Al elegir proyecto, el selector ofrece `＋ nueva sesión · Claude / Codex / Cursor`. Cada pestaña recuerda su agente al reabrir. Configuración en `[codex]` y `[cursor]` (ver `config.example.toml`) y protocolos en `docs/backends.md`.

- **Codex** (`codex app-server`): streaming, comandos y ediciones con aprobación en la caja de permisos (permitir, «siempre» = para la sesión, denegar), interrupción, imágenes, cambio de modelo y de política de aprobación, uso semanal. Sin costo en USD.
- **Cursor** (`cursor-agent -p`): un proceso por mensaje, sigue la conversación con `--resume`. Sin aprobaciones por turno: el modo (`ask`, `plan`, `default`, `force`) decide qué puede hacer. **Planes:** CreatePlan en el stream y `.plan.md` en disco alimentan la caja PLAN; `[cursor] plan_prompt` antepone el bloque ` ```plan ` como respaldo. No hay `ExitPlanMode` (ver `docs/cursor-parity.md`). Interrumpir mata el proceso. Imágenes por ruta. Sin costo USD ni SEM en el stream; CTX es estimado.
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

`cargo test` (369 pruebas; los fixtures de `tests/fixtures` son salidas reales de `claude -p` y JSON de workflows con el mismo formato pero sin contenido), `cargo clippy --all-targets -- -D warnings`. Vista previa en texto de la pantalla: `ATC_SIZE=120x40 cargo test vista_previa -- --ignored --nocapture`.

Módulos:
- Procesos y protocolo: `host` (hijo `claude`), `codex`, `cursor`, `backend` (despacho, perfil por agente, `ChildProc`), `event` (parser).
- Estado: `model`, `session`/`app` (pestañas; `app/modals` con las ventanas), `startup` (verificación al arrancar), `task` (trabajo en otro hilo).
- Datos: `store` (persistencia), `history` (transcripts), `workflows`, `plans`, `docs` (vista F1), `ask`, `input` (editor), `export`, `attach`, `diff`, `markdown`.
- Interfaz: `ui/` (cajas, `gauge` con barras, sparklines y Gantt, `diffview`, panel con scroll, chat con caché, selector).

## Documentación

Índice en [docs/index.md](docs/index.md): [uso y atajos](docs/uso.md), [arquitectura](docs/arquitectura.md), [desarrollo](docs/desarrollo.md), [backends](docs/backends.md), [MCP](docs/mcp.md) y [sync](docs/sync.md). Dentro de la app, **F1** abre la documentación del proyecto de la pestaña activa (`README.md` + `docs/`), normalizada con la skill `normalizar-docs`.
