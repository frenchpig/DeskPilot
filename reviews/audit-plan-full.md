# Informe consolidado de auditoría (audit-suite)

Fecha: 2026-11-03
Alcance: rendimiento backend (Rust), rendimiento frontend (`crates/desktop-tauri/ui`) y UI/UX.
Nota: los hallazgos se transcriben de las auditorías ya realizadas; este documento no los reverifica contra el código.

## Resumen ejecutivo

| Frente | Veredicto |
|---|---|
| Perf backend | Un hallazgo crítico (persistencia de `sessions.json`), dos altos, varios medios. Requiere cambios antes de considerarse sano. |
| Perf frontend | APPROVE WITH CHANGES. Base sana (VirtualList, lazy, hljs en worker, cleanups); un alto (orbes) y varios medios. |
| UI/UX | Base sólida (tokens, `focus-visible`, roles, estados vacíos/carga/error, `<dialog>` nativo); dos altas funcionales (informe truncado, dock recortado). |

Crítico backend (1): `src/shared_sessions.rs:1066-1081` reserializa y escribe con `sync_all` las 36 sesiones (20,6 MB) en cada tick con cambios.

### Prioridades top 5

1. Persistencia de `sessions.json`: debounce 2–5 s, no persistir `view.chat` ni `snapshot.history`, sacar `agent_activity`/`past_rounds`/`slash_commands`, persistir solo sesiones sucias.
2. Orbes Mascot en el historial del chat: todos los mensajes animan ~20 animaciones infinitas con blur.
3. Hilo único y `thread::sleep` del servicio (`src/service.rs`): RPC, ticks y persist comparten hilo; despertar por canal.
4. `capture_history` por evento: O(eventos×500) clones.
5. Dock de permiso recortado a 900x620 (Permitir/Denegar inaccesibles) e informe de misión truncado en `StatusBand`.

## Frente 1: Perf backend (Rust)

| Sev | Ubicación | Problema | Impacto | Fix |
|---|---|---|---|---|
| CRÍTICO | `src/shared_sessions.rs:1066-1081` (persist), `964-969` (refresh), `450-543` (tick); `src/store.rs:118` | Cada tick con cambios (≤20 Hz) serializa las 36 sesiones y hace `write_atomic` con `sync_all`. `sessions.json` pesa 20,6 MB: panels 13,7 MB (`agent_activity` 7,5; `past_rounds` 3,5; `slash_commands` 1,7), view 7 MB, `snapshot.history` 0,84 | ~25 % de un núcleo, 365 GB escritos en 13 h, reescritura cada ~3 s; bloquea el hilo único de RPC | Debounce 2–5 s y al parar; no persistir `view.chat` ni `snapshot.history` (se reconstruyen en `open`, ~190-200); sacar `agent_activity`/`past_rounds`/`slash_commands`; persistir solo sesiones sucias o un archivo por sesión |
| ALTO | `src/shared_sessions.rs:1132-1148` `capture_history` (llamado en 547 por evento y en refresh:964) | O(eventos×500) clones | CPU y alocaciones proporcionales al tráfico de eventos | Comparar por referencia, clonar solo si difiere, una vez por lote |
| ALTO | `src/service.rs` ~339-420; `crates/client/src/transport.rs` | Un hilo para RPC+ticks+persist con `thread::sleep` TICK 50 ms sin despertar; hilo por conexión; el cliente abre una conexión por llamada | Latencia de RPC acoplada a persist y ticks; coste de conexión por llamada | `recv_timeout` sobre canal, persist en escritor de fondo, reutilizar conexiones |
| MEDIO | `src/shared_sessions.rs:1165-1170,1225` `snapshot_delta`/`panels_revision`; `crates/desktop-tauri/src-tauri/src/sync.rs:408-465` `delta_loop` | Serializa panels + SHA-256 por snapshot; `delta_loop` a 20 Hz | CPU constante con sesiones grandes | Cachear la huella en `Saved` |
| MEDIO | `src/shared_sessions.rs:1305-1343` `record_agent_activity` | Clones y `min_by_key`/`sum` O(n) por evento | CPU por evento creciente con la actividad | Contador total + LRU |
| MEDIO | `src/missions.rs:748-790` `Store::transaction`; `src/mission_runtime.rs:562,595-642` | Transacción por evento: clona la DB, doble serialización, fsync; `missions.json` 515 KB | Escrituras y CPU por evento de misión | Revisión/flag sucio, agrupar por poll |
| MEDIO | `src/shared_sessions.rs` ~155-200 `open` | Carga todos los transcripts; RSS 214 MB | Memoria alta y arranque lento | Carga bajo demanda / LRU |
| BAJO | `src/codex.rs:513`, `src/cursor.rs:764`; `src/codex.rs:545`, `src/session.rs:1249` | `lines()` sin tope; `mpsc` sin cota | Posible consumo de memoria no acotado con líneas/ráfagas grandes | `read_line_bounded` (`src/bridge.rs:531`), `sync_channel` |
| BAJO | `src/ui/chat.rs:171-187,253` | Fingerprint con `format!("{:?}")` por frame | Alocaciones por frame de TUI | Hash estructural |
| INFO | procesos `agent-claude mcp` | Acumulación (7 posibles zombis) | Fuga de procesos | Revisar ciclo de vida |

## Frente 2: Perf frontend (`crates/desktop-tauri/ui`)

Veredicto: APPROVE WITH CHANGES. Rutas relativas a `ui/`.

| Sev | Ubicación | Problema | Impacto | Fix |
|---|---|---|---|---|
| ALTO | `src/features/chat/ChatRow.svelte:48,62`; `src/features/shell/GlassMascot.svelte:30`; `src/themes/glass/thinking-orb.css:2364` (keyframes 766-778) | Cada mensaje monta un orbe con ~20 animaciones infinitas, `filter: blur` y `background-position` animados; `orbe-quieto` depende solo de `mascotRun.running`, por lo que todos los orbes del historial animan | Coste de GPU/CPU creciente con el historial | Quieto si `mood !== 'running'`; figura estática en histórico; animar solo `opacity`/`transform` |
| MEDIO | `src/lib/stores/sync.ts:192-193`; `sessions.svelte.ts:65-68` | `upsert` reasigna `list` por delta sin igualdad: Tree/AgentBar/Composer/SidePanel reevalúan por token | Reevaluaciones por token | Shallow-equal |
| MEDIO | `src/lib/stores/chat.svelte.ts:121-127`; `merge.ts:15-22` | Copia de Map y array (≤10 000) por delta; camino lento con sort | O(n) por delta | Búsqueda binaria + `slice` único |
| MEDIO | `src/lib/md/Markdown.svelte:23`; `provider.ts` `toBlocks` | Reparse completo por delta en streaming (O(n²)) | CPU cuadrática en respuestas largas | Parseo incremental o coalescer a rAF/50 ms |
| MEDIO | `src/features/missions/EventFeed.svelte:26`; `derive.ts:458-471` | Sin virtualizar ni tope; key con índice | Recrea DOM por evento | Key estable + cap / `VirtualList` |
| MEDIO | `src/features/missions/controller.svelte.ts:106-123` | `absorb` reasigna todo por push | Reevaluaciones innecesarias | Comparar revisión |
| BAJO | `src/lib/virtual/VirtualList.svelte:70` | `onreachtop` por scroll sin throttle | Llamadas repetidas al scroll | Throttle |
| BAJO | `feed.svelte.ts:107`, `LogBox.svelte:44` | Reloj de 1 s | Aceptable | Sin acción |
| BAJO | `Tree.svelte:50-57` | `lineOf` por delta | Pequeño | Opcional |
| BAJO | Bundle | hljs core duplicado (Markdown 30 kB + worker 73 kB); `GlassMascot` css 53 kB; `thinking-orb.css` 84 kB de fuente con restos de showcase | Peso de bundle | Deduplicar hljs; podar CSS de showcase |

## Frente 3: UI/UX

Rutas relativas a `ui/src/features/`.

| Sev | Ubicación | Problema | Impacto | Fix |
|---|---|---|---|---|
| ALTA | `missions/StatusBand.svelte:30,46` | `mission.report` truncado a 320/200 y no visible en otro sitio | No se puede leer el informe al aceptar/indicar | "Ver informe completo" |
| ALTA | `chat/ChatView.svelte:216` (`.chat__dock`) + `OrchestratorDock` | A 900x620 con permiso pendiente + orquestador, el dock mide 53 px y Permitir/Denegar quedan recortados (verificado en captura) | No se puede responder al permiso | `min-height` ≈160 px al dock; `max-height`/colapso del `OrchestratorDock` |
| MEDIA | `missions/MissionView.svelte:77-85` | `confirmCancel` deja el foco en BODY | Foco perdido para teclado/lector | Enfocar la confirmación, devolver el foco; nombrar la consecuencia |
| MEDIA | `StatusBand.svelte:28,31,35,39,48`; `ApprovalBand.svelte:21`; `MissionView.svelte:70-77` | Motivo de bloqueo solo en `title` de botón `disabled`; "Reanudar" (`StatusBand` ~44) sin `title` | Motivo invisible en táctil/teclado | Texto visible (`.compose__why`) o `aria-disabled` + `aria-describedby` |
| MEDIA | Orden de tab | ~40 paradas antes del contenido; sin skip-link | Navegación por teclado lenta | "Saltar al contenido" + comando "Enfocar la conversación" |
| MEDIA | `settings/AppearanceView.svelte:62-65` | `onDestroy` descarta la vista previa sin aviso | Pérdida silenciosa de cambios | Confirmar / toast |
| MEDIA | `missions/MissionForm.svelte:40`, `TeamsList.svelte:21`, `library/LibraryList.svelte:53`, `panels/UsageView.svelte:47`, `settings/UsageView.svelte:18`, `MarkdownViewer.svelte:41`, `ArtifactViewer.svelte:44`, `shell/ViewHost.svelte:20` | Errores sin reintento | Callejón sin salida ante fallos | Componente `ErrorNote` con Reintentar y causa humana |
| BAJA | Varios | "Reanudar" duplicado (`MissionView:70` vs `StatusBand:40`); segundo h1 en `ConversationsView.svelte:45`; solapamiento Apariencia vs Ajustes→Interfaz/Colores | Redundancia y semántica | Unificar |
| BAJA | Copy | Ventana 5 h en Uso, descripciones en minúscula, clave cruda `orchestrator`, hint de `MissionForm`, ids crudos de agente | Texto ambiguo o técnico | Revisar copy |
| BAJA | `Tabs.svelte:77,87` | Rótulos de ~10 caracteres; atajo Ctrl+R no anunciado | Descubribilidad | Rótulos y anuncio del atajo |
| BAJA | Tokens | Literales fuera de tokens: font-size 10/11/11.5px en `StageBar:30`, `Gantt:51`, `ActivityBox:77`, `CodeBox`/`DiffBox`; sombras rgba en Menu/ActionMenu/Dialog/CommandPalette/VirtualList; `gap:6px` ×35 | Deriva del sistema de diseño | Migrar a tokens |
| BAJA | "Aceptar y cerrar" | Irreversible sin confirmación y con el mismo énfasis lima | Riesgo de acción accidental | Confirmación / énfasis distinto |
| BAJA | Sidebar a 620 px | Solo muestra 1 sesión (mascota + Comandos ~110 px) | Espacio vertical insuficiente | Compactar mascota/Comandos |

## Medido

- Backend: `benchmark_tui.py` 10 s: 2 sesiones 1,2 % CPU / 8,6 MiB; 0 sesiones 0 % / 7,6 MiB. Servicio (pid vivo 13 h): 25 % CPU, 214 MB RSS, 23 hilos, +20,7 MB escritos en 5 s (incluye tráfico de la propia auditoría). `sessions.json` 20,6 MB; `missions.json` 515 KB; ~365 GB escritos en 13 h.
- Frontend: `pnpm build` OK en 15 s; JS inicial 94,6 KB gz / 100 KB (margen 5,4 KB); ChatView 148 kB (45 gz), MissionsView 92 kB, SidePanel 55 kB, worker 74 kB; dist 2,5 MB; woff2 ≈588 kB.
- UI/UX (verificado): capturas Playwright skin glass 1280x800 y 900x620 (chat, misiones, biblioteca, uso, ajustes, apariencia, conversaciones, lanzador, paleta); recorrido de 40 Tab; geometría del dock.

## Pendiente / no verificado

- Backend: sin flamegraph ni clippy; no revisados `app.rs`, `ui/boxes.rs`, `markdown.rs`, `input.rs`, `crates/platform`.
- Frontend: perfilar WebView Glass con ≥30 mensajes; cadencia real de Delta; desglose de ChatView; no revisados Composer, attachments, search, Appearance, temas aero/crt.
- UI/UX: pieles crt/tui/aero sin revisar; TerminalDock, PlanApprovalCard y QuestionForm solo de pasada; sin prueba con lector de pantalla; reduced-motion no comprobado; no existe DESIGN.md.
