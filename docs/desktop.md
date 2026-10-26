---
title: Escritorio (Tauri)
description: App de escritorio Tauri 2 + Svelte 5 para Windows, decisiones, presupuesto y matriz de paridad pendiente
order: 80
updated: 2026-10-26
---

# Escritorio (Tauri 2 + Svelte 5)

El escritorio Slint (rama `feat/desktop-parity`) y su sistema de plugins WASM se
retiraron: incumplían la RAM (213 MiB frente a 200 MiB) y el p95 de cuadro
(20 ms frente a 16,7 ms) y las animaciones quedaban toscas. Lo sustituye una app
Tauri 2 + Svelte 5 para Windows nativo (WebView2). La TUI no cambia. La historia
y las mediciones de Slint están en el historial de git (`docs/desktop-parity.md`).

## Decisiones

- Slint y los plugins WASM se eliminan (`crates/desktop`, `crates/plugin-*`,
  `plugins/`). Los plugins de Claude Code (`claude.plugin_dirs`,
  `CLAUDE_CODE_PLUGIN_DIRS`) no tienen relación y se conservan.
- La app conecta mediante `wsl.exe agent-team-claude bridge` por stdio. Si el
  servicio no corre, lo arranca; nunca lo reinicia ni envía `stop`.
- Atajos de la TUI (`[keys]` de la configuración) más una paleta Ctrl+K.
- Movimiento en tres niveles (completo, sutil, ninguno) que respeta además
  `prefers-reduced-motion`; solo se animan `transform` y `opacity`.
- Cuatro pieles completas: CRT naranja, TUI simulada, Glassmorphism y Frutiger Aero.
- Build cruzada con cargo-xwin, instalador NSIS y updater sobre GitHub Releases.
  Publicar un release requiere autorización del usuario.
- El servicio es propietario único de sesiones y persistencia. Cerrar un cliente
  no termina agentes; borradores, pestaña activa, selección y scroll son locales.
  Una caída no provoca reenvío automático de mensajes ni aprobaciones.

## Arquitectura

```
UI Svelte 5 ──Channel<SyncMsg>──▶ núcleo Tauri (Rust) ──stdio──▶ wsl.exe … bridge ──Unix──▶ servicio
```

- `src/bridge.rs`: puente NDJSON v1 multiplexado por `id` (`hello`, `reply`,
  `ping`, `transport_error`). Una conexión Unix por petición, máximo 16 en
  vuelo, sin red, con lista de rechazo (`stop`, `service`, `run`) y límites de
  subida y bajada. Métodos locales `bridge_put_file` y `bridge_wslpath`.
- Ampliaciones compatibles del servicio, anunciadas en `FEATURES`:
  `sessions_watch_wait_v1` (espera larga), `snapshot_delta_v1` (snapshot
  incremental) y `library_v1` (planes, docs, uso, carpetas, GitHub e inicio).
  Con un servicio antiguo la app sondea cada 500 ms con snapshot completo.
- Campos aditivos para los paneles (los anteriores no cambian; sin la feature,
  el cliente los trata como ausentes). Los tiempos son marcas absolutas en
  epoch ms (`*_at_ms`, `at_ms`) y el cliente calcula la edad con su reloj; así
  `panels_rev` no cambia mientras no haya novedades:
  - `panel_data_v2`: en `panels` de `sessions_snapshot`/`sessions_state`,
    `log[].at_ms`; `recap[].tokens_in`, `tokens_out`, `cost_usd`;
    `agents[].started_at_ms`, `ended_at_ms` (`null` si corre) y `last_tool`;
    `agents[].elapsed_ms` solo informa la duración al terminar (0 mientras
    corre: usa `started_at_ms`). `phases[]` y `past_rounds[][]` también
    cambian `started`/`ended` (edades) por `started_at_ms`/`ended_at_ms`. Y
    `team` solo si la carpeta de la sesión pertenece a
    un miembro de una misión abierta (no cancelada ni en etapa `done`; si hay
    varias, la más reciente): `{team_id, team_name, mission_id, stage,
    members[{id, label, path, backend, model, busy, task_state, phase,
    session}], log[{kind, text, task_id, at_ms}]}`. `session` es el id de la
    sesión del servicio en esa carpeta (`null` si no hay) y `log` son hasta 20
    hitos de la misión, el más nuevo primero. El panel se refresca al cambiar
    la misión.
  - `panel_items_v1`: `sessions_panel` devuelve además `items` (la respuesta
    sigue trayendo `content` en texto) para `worktrees` (`[{label, path,
    branch, head, main, bare, locked, prunable, staged, modified, untracked,
    conflicts, dirty, dirty_label, ahead, behind, distance_label, subject,
    commit_ts}]`) y `flows` (`[{run_id, name, status, started_ms, duration_ms,
    phases, total_tokens, total_tool_calls, error, agents[{index, label,
    phase_title, model, state, last_tool, last_summary, started_ms}]}]`).
    `documentation` y `file_index` no traen `items`.
  - `task_blocker_v1`: cada tarea de `mission_board.mission.tasks[]` trae
    `blocked_by`: `null`, o `{kind: "dependency" | "folder", task_id,
    member_id, label, state, folder}` con la tarea detenida que la bloquea
    (`folder` es la carpeta compartida; `kind:"folder"` es el
    «sin conciliar en la carpeta» de la TUI).
  - `models_v1`: método `models_list {agent: "claude"|"codex"|"cursor",
    config?}` (respuesta `{ok}` como el resto de `sessions_*`) devuelve
    `{agent, models[], detected, default, current[]}`: los modelos que
    anuncian las sesiones activas de ese agente (`detected: true`) o, si no
    hay, `model_cycle` y `model` de la configuración; `models` va ordenado y
    sin repetidos; `current` son los modelos en uso. Agente desconocido:
    `invalid_request`.
- Núcleo en `crates/desktop-tauri/src-tauri`: trait `Transport` (Unix en Linux,
  stdio de WSL en Windows), supervisor con backoff, `sync.rs` con delta a 20 Hz
  como máximo, Markdown a AST compacto con `pulldown-cmark` (nunca HTML).
- Frontend en `crates/desktop-tauri/ui`: stores `*.svelte.ts`, `VirtualList`,
  keymap portado de la TUI, temas registrados por manifiesto.
- Seguridad: CSP estricta y capabilities mínimas, sin shell ni acceso a fs.

## Presupuesto

| Métrica | Meta |
|---|---|
| RAM (Rust + WebView2), uso normal | ≤150 MiB p95 por piel (TUI 120, CRT 130, Glass 140, Aero 145) |
| p95 de cuadro en streaming y scroll | ≤16,7 ms |
| Tecla a pintado | ≤50 ms p95 |
| CPU en reposo | ≤1 % |
| Puente | `status` ≤15 ms, delta ≤30 ms p95 |
| JS inicial | ≤180 KB gzip |

## Estado

| Fase | Estado |
|---|---|
| Retirada de Slint y plugins | Hecha (esta rama) |
| Puente y ampliaciones del servicio | Pendiente |
| Núcleo Tauri y fundaciones del frontend | Pendiente |
| Paridad por vistas (matriz inferior) | Pendiente |
| Pulido por piel, rendimiento en Windows y entrega | Pendiente |

## Verificar

```sh
cargo test --workspace --all-targets
cargo clippy --workspace --all-targets -- -D warnings
python3 tests/sessions_e2e.py target/debug/agent-team-claude
python3 tests/missions_e2e.py target/debug/agent-team-claude
```

## Matriz de paridad

Heredada de la matriz P01…L01 del escritorio Slint. Cada escenario debe cumplirse
en Tauri; ninguno está verificado todavía en esta app. “Servicio listo” indica
que el comportamiento ya lo cubren el servicio y sus pruebas E2E.

| ID | Área | Escenario de aceptación | Tauri |
|---|---|---|---|
| P01 | Proyectos | Registrar carpeta, rechazar inválida/duplicada, buscar, renombrar y restaurar | Pendiente (servicio listo) |
| P02 | Sesiones | Crear Claude/Codex/Cursor, renombrar, agrupar, alternar y retomar | Pendiente (servicio listo) |
| P03 | Sesiones | Diferenciar ocultar pestaña, desconectar cliente y finalizar sesión | Pendiente |
| P04 | Concurrencia | Dos clientes ven el mismo turno y responden una petición una sola vez | Pendiente (servicio listo) |
| P05 | Recuperación | Reconectar desde cursor; snapshot si se perdió la ventana o cambió instancia | Pendiente |
| P06 | Recuperación | Reiniciar servicio sin reenviar mensajes ni autorizaciones | Pendiente (servicio listo) |
| C01 | Entrada | Multilínea, historial, Unicode, IME y borrador por cliente/sesión | Pendiente |
| C02 | Comandos | Autocompletar `/` y `@`, cancelar sugerencia y respetar capacidades | Pendiente |
| C03 | Chat | Streaming, búsqueda, copia fiel y selección entre bloques | Pendiente |
| C04 | Chat | Renderizar Markdown parcial, tablas, código, enlaces y errores | Pendiente |
| C05 | Adjuntos | Pegar, arrastrar, retirar y enviar imágenes/PDF; tratar formatos y rutas inválidos | Pendiente (subida por el puente) |
| C06 | Historial | Paginar 10.000 mensajes sin montar todas las filas; exportar conversación | Pendiente |
| A01 | Agentes | Interrumpir, reiniciar y conservar la cola cuando corresponda | Pendiente (servicio listo) |
| A02 | Agentes | Modelo y catálogo, colaboración, razonamiento, permisos y sandbox reales | Pendiente |
| A03 | Agentes | Compactar cuando esté disponible, mostrar ausencia de capacidad | Pendiente |
| A04 | Permisos | Aprobar, reglas de sesión, denegar con motivo y cancelar petición retirada | Pendiente (servicio listo) |
| A05 | Preguntas | Opción única, múltiple, texto libre, campos secretos y cancelar | Pendiente |
| A06 | Planes | Ver, aceptar, pedir cambios y reabrir planes de los tres agentes (`i`/`y` solo en la sesión propia) | Pendiente (`library_v1`) |
| V01 | Panel | Header, plan, team, worktrees, diff, code y origin | Pendiente |
| V02 | Panel | Asked, said, flows, swarm, activity, recap y log | Pendiente |
| V03 | Información | Costos, contexto, límites, gráficas, Gantt y alertas con datos reales | Pendiente (`usage_get`) |
| M01 | Equipos | Crear/editar miembros, proyectos, proveedores y modelos con validación | Pendiente |
| M02 | Misiones | Crear, planificar, aprobar, pedir cambios y mostrar etapas | Pendiente |
| M03 | Misiones | Carriles, dependencias, detalle, artefactos, eventos, permisos y preguntas | Pendiente |
| M04 | Misiones | Pausar, continuar, cancelar, reintentar, bloquear y resolver según disponibilidad | Pendiente |
| S01 | Configuración | Buscar, editar, validar y restaurar; conservar comentarios y `--config` | Pendiente (servicio listo) |
| S02 | Configuración | Aplicación inmediata o en sesiones nuevas; confirmaciones sensibles | Pendiente |
| S03 | Integración | F1 documentación, planes, worktrees, verificación inicial y sync | Pendiente (`library_v1`) |
| S04 | Integración | CLI/MCP siguen operativos sin la app abierta | Pendiente (servicio listo) |
| D01 | Apariencia | Cuatro pieles, previsualización, guardar/cancelar/restaurar | Pendiente |
| D02 | Movimiento | Tres niveles, reduced-motion y lectura sin saltos; p95 ≤16,7 ms | Pendiente |
| D03 | Accesibilidad | Foco, teclado completo, lector de pantalla, contraste y escalado | Pendiente |
| L01 | Windows | WebView2, escalas 100/150/200 %, instalador NSIS, updater y Smart App Control | Pendiente |

Los escenarios X01…X04 (plugins WASM) se retiraron con los plugins.
