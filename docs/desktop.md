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
- Cuatro pieles completas: CRT naranja, TUI simulada, Neo Wiwo y Frutiger Aero.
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
  Con un servicio antiguo es el núcleo quien sondea (snapshot completo, con reposo degradado).
- Sincronización con una sola fuente: el núcleo Tauri sigue la sesión visible (`set_visible_session`) y es el único
  que pide `sessions_snapshot`/`sessions_watch`; la UI solo recibe `SyncMsg` por el canal y nunca pide snapshots por su
  cuenta (una respuesta propia desordenada con un empuje pisaba entradas ya recibidas). `sync_reset_follow` (IPC nuevo)
  pide al núcleo reiniciar el seguimiento (cada cambio de sesión visible o reinicio incrementa una generación y fuerza un
  `Follow` nuevo): la UI lo usa ante un delta sin copia local, con backoff exponencial (1 s a 30 s) si falla. El chat ignora
  completos con revisión menor y solo conserva páginas anteriores si el completo se solapa con la copia; `VirtualList`
  recalcula medidas con una firma (total, primera y última clave). El protocolo del servicio no cambia.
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
| JS inicial | ≤100 KB gzip |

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

## Desarrollo con hot reload

`scripts/desktop/dev-windows.sh` evita cerrar y abrir la app en Windows con cada cambio de UI. Detalle en
`crates/desktop-tauri/ui/README.md` (secciones «Desarrollo en Windows con recarga en caliente» y «Recargar sin perder progreso»).

```sh
scripts/desktop/dev-windows.sh            # Vite (:5173) + exe dev + lanzarlo; Ctrl+C lo detiene todo
scripts/desktop/dev-windows.sh --cdp      # además abre el depurador remoto de WebView2 (scripts/desktop/cdp-eval.sh)
```

- **Perfil dev.** Exe aparte (`agent-team-desktop-dev.exe`, identificador `me.wiwo.agent-team-desktop.dev`) compilado sin
  `custom-protocol` con `src-tauri/tauri.dev.conf.json`: carga `build.devUrl` (Vite en WSL, HMR de Svelte) y usa
  `app.security.devCsp`. Convive con la app instalada; el CSP de producción no lo menciona
  (`cargo test -p agent-team-desktop --test release_csp` lo comprueba).
- **Qué se recarga.** Un `.svelte` o un CSS se aplican por HMR sin tocar el puente. Un store, `main.ts` o `index.html`
  recargan la página entera: el estado vuelve de `localStorage` (`lib/persist`) y el núcleo cierra el canal viejo y reabre
  `sync_start`. El Rust solo se recompila (y el exe dev se relanza) si cambió.
- **Recarga manual.** `Ctrl+Shift+R` o «Recargar interfaz» en la paleta recargan solo el webview, también en producción:
  el núcleo, el puente y el servicio siguen vivos y se conservan vista, pestañas, sesión visible, scroll y borradores.
- **Qué no toca.** Nunca para ni reinicia el servicio habitual: lo único que cierra es el proceso del exe dev.
- **Si `localhost` no llega desde Windows.** Hace falta `localhostForwarding` de WSL2 (el script lo comprueba y falla con ese motivo).

## Auto-actualización (Windows)

La app instalada busca versiones nuevas con `tauri-plugin-updater` en
`https://github.com/frenchpig/deskpilot-releases/releases/latest/download/latest.json` (repo público solo de lanzamientos).
Solo actúa en Windows con el servicio nativo: en Linux, modo WSL y el exe dev (`tauri.dev.conf.json` vacía la clave pública)
`update_check` responde `null` y no se ofrece nada.

- **Cuándo.** Al arrancar y cada `update_check_minutes` (`desktop.json`, 360 por defecto; `0` = solo al arrancar). También
  «Buscar actualizaciones» en la paleta.
- **Qué ve la persona.** Un aviso abajo a la derecha: «Hay una versión nueva… · Actualizar y reiniciar · Más tarde». Un
  fallo de búsqueda o de instalación queda visible hasta cerrarlo.
- **Qué hace «Actualizar y reiniciar».** `update_install` descarga el instalador NSIS y verifica su firma, ejecuta
  `agent-team-claude.exe service stop` y lanza el instalador (modo `passive`, `currentUser`); el hook NSIS vuelve a parar el
  servicio, instala, y la app se reabre sola. Las sesiones vivas se reanudan al volver el servicio.
- **Dónde está.** `src-tauri/src/updater.rs` (comandos), `ui/src/features/updates/` (aviso, almacén, paleta).

### Subir una versión nueva

1. Sube `version` en `src-tauri/tauri.conf.json` **y** en `src-tauri/Cargo.toml` (el updater compara contra la de la app instalada).
2. `DESKPILOT_RELEASE_NOTES="qué cambió" scripts/desktop/build-windows.sh` firma el instalador y deja en
   `target/x86_64-pc-windows-msvc/release/bundle/nsis/` el `*-setup.exe`, su `.sig` y `latest.json`.
3. `scripts/desktop/publish-release.sh` crea la release `v<versión>` en `frenchpig/deskpilot-releases` (cuenta `gh`
   `frenchpig`) con los tres archivos. No reescribe una versión ya publicada; en ese caso sube la versión y repite.

Las apps instaladas la recogen en su siguiente comprobación. Una instalación hecha con una clave distinta de la configurada en
`plugins.updater.pubkey` rechaza la actualización (verificación de firma).

### Clave de firma (respaldo)

- Se generó con `cargo tauri signer generate`: privada en `~/.tauri/deskpilot.key`, contraseña en `~/.tauri/deskpilot.key.pass`
  (permisos 600, fuera del repo) y pública en `~/.tauri/deskpilot.key.pub` (es la de `tauri.conf.json`).
- `build-windows.sh` usa `DESKPILOT_SIGNING_KEY` (o `TAURI_SIGNING_PRIVATE_KEY`) y la contraseña de
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; si no está definida, lee `<clave>.pass`. Nunca se imprime ni se commitea.
- **Respalda `deskpilot.key` y su contraseña** en un gestor de contraseñas o disco cifrado. Si se pierden, las apps ya
  instaladas no podrán actualizarse solas: habría que distribuir a mano un instalador con una pública nueva.
- Si la clave se filtra, genera otra, cambia `pubkey` y distribuye un instalador nuevo a mano (las firmas con la clave vieja
  seguirían siendo válidas para las apps antiguas).

## Diagnóstico de diálogos (opcional)

Con el archivo vacío `%LOCALAPPDATA%\me.wiwo.agent-team-desktop\debug-dialogs` la interfaz anota en `desktop.log`
(`%LOCALAPPDATA%\me.wiwo.agent-team-desktop\logs\`, líneas `ui dlg t=<ms> …`) cada evento de `<dialog>`
(`cancel`, `close`, clic/puntero con `trusted` y `pointerType`, Esc), cada `showModal`/`close` y cada cambio de la pila
de diálogos con su pila de llamadas, además del entorno al arrancar (WebView2, DPI, tamaño, piel). Sin el archivo no
se engancha nada. Se activa al arrancar la aplicación: crear el archivo y reiniciar. Código en
`features/shell/dialog-trace.ts` y comandos `diag_dialogs_enabled` / `diag_dialogs_log`.

## Buscar mejoras o auditar

«Buscar mejoras o auditar…» (paleta Ctrl+K) abre un formulario que lanza una sesión de Claude en el proyecto elegido con `/equipo-mejoras` o `/auditoria-suite` como primer mensaje. Cada tipo y modo trae su explicación. Los campos son: tipo, modo (o qué se audita y si es rápida), enfoque (lentes o frentes), qué se quiere mejorar, alcance y exhaustivo. Una vista previa muestra el comando exacto antes de lanzarlo. Si el envío falla, el comando queda como borrador de la sesión nueva. El catálogo y la sintaxis están en `features/analysis/prompt.ts` y deben coincidir con los `argument-hint` de ambas skills.

## Mascotas por piel

Cada piel declara su mascota en el manifiesto (`mascot`) y `features/shell/Mascot.svelte` la carga bajo demanda:

| Piel | Mascotas (Apariencia) | Dibujo |
|---|---|---|
| CRT | `terminal` (default), `owl`, `cassette` | ASCII (`mascot.rs`) |
| TUI | `robot` (default), `owl`, `cassette` | ASCII (`mascot.rs`) |
| Neo Wiwo (`glass`) | `orb` (default), `prism`, `lens` | Thinking Orb (el mismo orbe a distinta presencia) |
| Aero | `drop` (default), `monitor`, `clip` | SVG |

Cada piel ofrece al menos tres figuras (`features/shell/mascot-choice.ts`). La elección se guarda por piel en
`localStorage` `atc.mascot`, entra en Guardar/Cancelar y en el JSON de apariencia, y `?skin=&mascot=` la fija sin
guardarla. Cada figura es un chunk aparte que solo se descarga si está elegida:

- `monitor` (`MonitorMascot.svelte`): monitor CRT de carcasa aqua translúcida con cara fosforescente. Trabajando escribe
  líneas con cursor, esperando parpadea el cursor y aparece «?», terminada sonríe y destella, error muestra estática y
  glitch, detenida se apaga en una línea.
- `clip` (`ClipMascot.svelte`): pinza de papel de cristal con asas de cromo, ojos grandes y cejas expresivas. En el tamaño
  `md` (pie del árbol y Apariencia) lleva una burbuja con una frase corta; en la cabecera del panel y en el chat va sin
  burbuja. Las frases están en la tabla `CLIP_LINES` de `clip-mascot.ts` (una por estado y una por pose de herramienta).

Los seis estados (inactiva, trabajando, esperando, terminada, error, detenida) salen de `mascotState` y el estado mostrado
de una sesión es único (`features/shell/phase.ts`): con un permiso o una pregunta pendientes cabecera, pestaña,
`StatusMark`, mascota y panel dicen «esperando», no «trabajando». Las poses de la herramienta en curso (buscar, editar,
terminal, delegar, web, pensar) se ven en la cabecera del panel y en el último «mensaje» del chat mientras el turno
está en curso (como la TUI). Solo se anima transform y opacity; se pausa sin foco o sin uso y se apaga con movimiento
sutil o nulo o `prefers-reduced-motion`. Apariencia muestra los estados y poses de la piel activa.

## Matriz de paridad

Heredada de la matriz P01…L01 del escritorio Slint. Cada escenario debe cumplirse
en Tauri; ninguno está verificado todavía en esta app. “Servicio listo” indica
que el comportamiento ya lo cubren el servicio y sus pruebas E2E.

| ID | Área | Escenario de aceptación | Tauri |
|---|---|---|---|
| P01 | Proyectos | Registrar carpeta, rechazar inválida/duplicada, buscar, renombrar y restaurar | Hecho (Fase 5: selector, carpetas con `fs_dirs`/`wslpath`, GitHub; E2E mock + servicio real) |
| P02 | Sesiones | Crear Claude/Codex/Cursor, renombrar, agrupar, alternar y retomar | Hecho (lanzador con opciones y `sessions_previous`; E2E mock) |
| P03 | Sesiones | Diferenciar ocultar pestaña, desconectar cliente y finalizar sesión | Hecho (diálogo de cierre y de salida; salir solo desconecta; E2E mock) |
| P04 | Concurrencia | Dos clientes ven el mismo turno y responden una petición una sola vez | Hecho en la UI (`Resolve` con `expected_revision`, conflicto → estado real; servicio real) |
| P05 | Recuperación | Reconectar desde cursor; snapshot si se perdió la ventana o cambió instancia | Hecho (stores de `lib/`; E2E de conexión) |
| P06 | Recuperación | Reiniciar servicio sin reenviar mensajes ni autorizaciones | Hecho en la UI (`request_id` por orden; no se reenvía nada al reconectar) |
| C01 | Entrada | Multilínea, historial, Unicode, IME y borrador por cliente/sesión | Hecho (historial de 50, borrador local por sesión, IME; IME solo con pruebas unitarias) |
| C02 | Comandos | Autocompletar `/` y `@`, cancelar sugerencia y respetar capacidades | Hecho (comandos del agente + locales, `file_index`) |
| C03 | Chat | Streaming, búsqueda, copia fiel y selección entre bloques | Hecho (Ctrl+F con salto a mensajes antiguos, F9 selección, copiar mensaje) |
| C04 | Chat | Renderizar Markdown parcial, tablas, código, enlaces y errores | Hecho (Markdown de `lib/`; razonamiento parcial en fila propia) |
| C05 | Adjuntos | Pegar, arrastrar, retirar y enviar imágenes/PDF; tratar formatos y rutas inválidos | Hecho (Alt+V, clip, arrastrar; en Tauri arrastrar entrega rutas; la lectura de imagen del portapapeles de WebView2 no se ha probado en Windows) |
| C06 | Historial | Paginar 10.000 mensajes sin montar todas las filas; exportar conversación | Hecho (exportar descarga un `.md`; sin diálogo nativo de guardado) |
| A01 | Agentes | Interrumpir, reiniciar y conservar la cola cuando corresponda | Hecho (cola con pausar, reanudar y descartar; entrega dudosa bloquea reanudar) |
| A02 | Agentes | Modelo y catálogo, colaboración, razonamiento, permisos y sandbox reales | Hecho (menús de modelo/modo/colaboración; razonamiento y sandbox en el lanzador) |
| A03 | Agentes | Compactar cuando esté disponible, mostrar ausencia de capacidad | Hecho |
| A04 | Permisos | Aprobar, reglas de sesión, denegar con motivo y cancelar petición retirada | Hecho (diff de ediciones, reglas de sesión/proyecto, aprobación de plan por modo) |
| A05 | Preguntas | Opción única, múltiple, texto libre, campos secretos y cancelar | Hecho (respuesta por `id` o texto de la pregunta, como la TUI) |
| A06 | Planes | Ver, aceptar, pedir cambios y reabrir planes de los tres agentes (`i`/`y` solo en la sesión propia) | Fase 7: F8 con `LoadPlan`/`ImplementPlan` y `expected_revision`; `y`, `i` y Enter solo implementan el plan de la sesión o uno de la lista cargada para su carpeta (Playwright con `MockIpc`) |
| V01 | Panel | Header, plan, team, worktrees, diff, code y origin | Hecho en `features/panels` (vitest y Playwright en las 4 pieles); team espera `panels.team` del servicio |
| V02 | Panel | Asked, said, flows, swarm, activity, recap y log | Hecho en `features/panels`; la franja de actividad, los tokens/costo del recap y el Gantt con inicios reales esperan campos del servicio |
| V03 | Información | Costos, contexto, límites, gráficas, Gantt y alertas con datos reales | Hecho: `UsageView`, medidores con umbral y ritmo, sparklines, historial del swarm (F12) y worktrees (Alt+W); F12 y Alt+W esperan que `features/missions/commands.ts` llame a `openSwarmHistory`/`openWorktrees` |
| M01 | Equipos | Crear/editar miembros, proyectos, proveedores y modelos con validación | Hecho y verificado con el servicio simulado (Playwright, axe ×4 pieles); falta servicio real en Windows |
| M02 | Misiones | Crear, planificar, aprobar, pedir cambios y mostrar etapas | Hecho y verificado con el servicio simulado; incluye aceptar/continuar una revisión pausada (capacidad `followup`) |
| M03 | Misiones | Carriles, dependencias, detalle, artefactos, eventos, permisos y preguntas | Hecho y verificado con el servicio simulado; el bloqueo por carpeta sin conciliar no llega en el tablero |
| M04 | Misiones | Pausar, continuar, cancelar, reintentar, bloquear y resolver según disponibilidad | Hecho y verificado con el servicio simulado; falta servicio real en Windows |
| S01 | Configuración | Buscar, editar, validar y restaurar; conservar comentarios y `--config` | Fase 7: Alt+S con el catálogo del servicio, vista previa, guardado por revisión y conflicto de revisión; `--config` y comentarios los conserva el servicio |
| S02 | Configuración | Aplicación inmediata o en sesiones nuevas; confirmaciones sensibles | Fase 7: etiqueta «se aplica al momento» o «sesiones nuevas» y confirmación explícita del riesgo |
| S03 | Integración | F1 documentación, planes, worktrees, verificación inicial y sync | Parcial: F1, planes y verificación inicial (`startup_check` planifica; aplicar exige confirmar) en Fase 7; worktrees y sync, pendientes |
| S04 | Integración | CLI/MCP siguen operativos sin la app abierta | Pendiente (servicio listo) |
| D01 | Apariencia | Cuatro pieles, previsualización, guardar/cancelar/restaurar | Fase 7: Alt+T con piel, movimiento y tamaño en vista previa, guardar, cancelar, restaurar e importar/exportar JSON |
| D02 | Movimiento | Tres niveles, reduced-motion y lectura sin saltos; p95 ≤16,7 ms | Pendiente |
| D03 | Accesibilidad | Foco, teclado completo, lector de pantalla, contraste y escalado | Pendiente |
| L01 | Windows | WebView2, escalas 100/150/200 %, instalador NSIS, updater y Smart App Control | Pendiente |

Los escenarios X01…X04 (plugins WASM) se retiraron con los plugins.
