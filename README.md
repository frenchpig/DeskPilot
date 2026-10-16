# agent-team-claude (v2.0)

Front-end propio en Rust para Claude Code, con varios proyectos y sesiones abiertas a la vez. Lanza un `claude -p` por sesión con `stream-json` bidireccional (como hace `agent-control`, pero interactivo) y dibuja su propia interfaz, con el mismo estilo y las mismas cajas que el mod `agent-team` de Node (v1.0, que vive aparte en `~/.claude/mods/agent-team`).

## Uso

```bash
cargo build --release
./target/release/agent-team-claude                # restaura tus sesiones; si no hay, abre el selector de proyectos
./target/release/agent-team-claude --no-restore   # empieza sin restaurar
./target/release/agent-team-claude --model haiku --no-motion --config otra.toml
```

**Teclas:** `Ctrl+N` nueva sesión (selector de proyectos) · `Ctrl+W` cierra la pestaña · `Alt+←/→` o `Alt+1..9` cambian de pestaña · `Enter` envía · `Alt+Enter` salto de línea · `Ctrl+T` modo del chat (zen → hacker → original) · `Ctrl+C` interrumpe el turno · `Ctrl+Q` sale (guarda las sesiones) · `PgUp/PgDn` chat · `Alt+PgUp/PgDn` panel · `Alt+y/n` responde un permiso de cualquier pestaña. Ratón: clic en pestañas y botones, rueda sobre el chat o el panel. Permisos: `y`/`Enter` permite, `n`/`Esc` deniega.

**Proyectos:** la lista es tuya. En el selector, `a` agrega una ruta (acepta `~`), `d` la quita de la lista (no borra nada del disco), `r` la renombra. Al elegir un proyecto puedes abrir una sesión nueva o retomar una anterior (se listan leyendo los transcripts de `~/.claude/projects`). Al salir se guardan las pestañas abiertas y al volver se retoman con `--resume`, conservando el contexto.

Estado en `~/.local/state/agent-team-claude/` (`projects.toml`, `sessions.toml`). Configuración en `~/.config/agent-team-claude/config.toml` (ver `config.example.toml`). `NO_COLOR` apaga los colores.

## Qué se ve (paridad con el mod v1.0)

Cabecera con robot animado según la acción, prompt, barra de actividad, hex, comentario `💭`, contexto con color por nivel, costo real en USD y botones `compactar` (`/compact`), `ship it` (doble pulsación) e `interrumpir` · PLAN por fases con el trabajo atribuido a cada una (herramientas, Δ líneas, archivos, subagentes con modelo y comentario final) · formulario de preguntas del modelo (`AskUserQuestion`: opción única o múltiple, campo «otra», ENVIAR) · cajas `usuario` y `orquestador` (Markdown, plegable) · DIFF · CODE (simulador de tecleo) · ULTRACODE (workflows con sus fases reales, leídos de `~/.claude/projects/.../workflows`) · SWARM · ACTIVIDAD · RECAP · LOG · alertas de contexto ≥85 % y turno >2 min. Un `Bash` que escribe archivos (`cat >`, `sed -i`, `tee`…) cuenta como edición.

Los hijos `claude` arrancan sin el mod v1.0 (se fija `CLAUDE_CODE_PLUGIN_DIRS` con `--settings`); `claude.plugin_dirs` permite cargar otros, p. ej. `model-router`.

## Diferencias y límites

- **Fases del PLAN:** `TodoWrite` no existe en modo headless; la app pide al modelo (con `--append-system-prompt`) que publique su plan en un bloque ` ```plan ` (`- [ ]`, `- [~]`, `- [x]`). Si el modelo no lo hace, la caja PLAN no aparece. Desactivable con `claude.plan_prompt = false`.
- Al retomar una sesión, el chat empieza vacío (Claude conserva el contexto, pero no reenvía el historial para dibujarlo).
- Las sesiones que ya tengas abiertas en otras terminales no se pueden controlar ni listar: cada una es otro proceso.
- Los comandos `/` de plugins y los mods de Claude no dibujan aquí; solo funciona lo que ejecuta `claude -p` (`/compact` sí).
- `ship it` envía ese texto como mensaje; que se active la skill depende de tu configuración de Claude.

## Rendimiento

Con 2 sesiones inactivas: ~4,5 MB de RAM, 0 % de CPU, 3 hilos. Redibuja solo si algo cambia, o cada `busy_tick_ms` mientras alguna sesión trabaja.

## Desarrollo

`cargo test` (187 pruebas; los fixtures de `tests/fixtures` son salidas reales de `claude -p` y JSON de workflows con el mismo formato pero sin contenido), `cargo clippy --all-targets -- -D warnings`. Módulos: `host` (hijo `claude`), `event` (parser), `model` (estado), `session`/`app` (pestañas), `store` (persistencia), `workflows`, `ask`, `input` (editor), `markdown`, `ui/` (cajas, panel con scroll, chat, selector).
