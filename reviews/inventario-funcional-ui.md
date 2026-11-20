# Inventario funcional de la UI de escritorio (2026-11-20)

Fuente: `crates/desktop-tauri/ui/src/` (abreviado `src/`). 306 funciones de usuario. Formato: `ID | función | dónde | atajo`.
Excluidos (solo lectura): OrchestratorDock, ActivityPill, contadores de StatusBar, chip de Tabs, StatusMark; DevLab (solo DEV+mock).

## SH Shell/navegación (29)
SH-01 | Abrir/cerrar paleta | App.svelte:77-82 | Ctrl+K
SH-02 | Mostrar/ocultar árbol (botón rail) | shell/Rail.svelte:34-41 | Alt+P
SH-03 | Navegar a cada vista del rail | shell/Rail.svelte:50,63 | —
SH-04 | Botón Comandos (abre paleta) | shell/Rail.svelte:69 | Ctrl+K
SH-05 | Ir al chat | shell/builtin-views.ts:31 | —
SH-06 | Ir a Historial (conversaciones) | conversations/views.ts:5 | —
SH-07 | Ir a Uso | panels/views.ts:24 | —
SH-08 | Ir a Misiones | missions/views.ts:17 | Alt+M
SH-09 | Ir a Biblioteca (docs) | library/views.ts:14 | F1
SH-10 | Ir a Ajustes | settings/views.ts:18 | Alt+S
SH-11 | Ir a Apariencia | settings/commands.ts | Alt+T
SH-12 | Ir a Instalación (solo paleta) | settings/views.ts:20 | —
SH-13 | Nueva sesión | shell/commands.ts (tab.new) | F2
SH-14 | Buscar mejoras o auditar… (lanzador de análisis) | shell/commands.ts (analysis.open) | —
SH-15 | Elegir proyecto | shell/commands.ts (project.open) | —
SH-16 | Añadir carpeta como proyecto | shell/commands.ts (project.add) | —
SH-17 | Clonar repositorio de GitHub | shell/commands.ts (project.github) | —
SH-18 | Cerrar pestaña activa | shell/commands.ts (tab.close) | Ctrl+W
SH-19 | Renombrar pestaña activa | shell/commands.ts (tab.rename) | Ctrl+R
SH-20 | Pestaña siguiente | tab.next | F6
SH-21 | Pestaña anterior | tab.prev | F5
SH-22 | Proyecto siguiente | project.next | Shift+F6
SH-23 | Proyecto anterior | project.prev | Shift+F5
SH-24 | Mostrar/ocultar árbol (comando) | tree.toggle | Alt+P
SH-25 | Ir a pestaña 1-9 | lib/keys/keymap.ts | Alt+1..9
SH-26 | Recargar interfaz | reload/commands.ts:6 | (sin atajo asignado)
SH-27 | Salir de la app (diálogo) | settings/commands.ts (app.quit) | F10
SH-28 | Pasar a Modo Mundo desde barra | shell/StatusBar.svelte:42 | —
SH-29 | Abrir Apariencia desde barra | shell/StatusBar.svelte:38 | —

## SE Sesiones y árbol (13)
SE-01 | Seleccionar pestaña | shell/Tabs.svelte:44 | —
SE-02 | Renombrar pestaña (doble clic) | shell/Tabs.svelte:45 | —
SE-03 | Cerrar pestaña (diálogo de cierre) | shell/Tabs.svelte:53 | —
SE-04 | Nueva sesión desde pestañas | shell/Tabs.svelte:59 | —
SE-05 | Mostrar/ocultar panel lateral desde pestañas | shell/Tabs.svelte:62 | —
SE-06 | Seleccionar sesión en árbol | shell/Tree.svelte:68-69 | —
SE-07 | Renombrar sesión en árbol | shell/Tree.svelte:80 | —
SE-08 | Cerrar sesión en árbol | shell/Tree.svelte:83 | —
SE-09 | Nueva sesión en árbol | shell/Tree.svelte:93 | F2
SE-10 | Abrir selector de proyectos | shell/Tree.svelte:96 | —
SE-11 | Plegar/desplegar proyecto | shell/Tree.svelte:120 | —
SE-12 | Nueva sesión en un proyecto | shell/Tree.svelte:126 | —
SE-13 | Abrir misión desde fila del árbol | shell/Tree.svelte:135-136 | —

## CH Chat cabecera (11)
CH-01 | Renombrar sesión (título) | chat/AgentBar.svelte:70 | Ctrl+R
CH-02 | Cambiar modelo | chat/AgentBar.svelte:76 | F7
CH-03 | Cambiar modo de permisos | chat/AgentBar.svelte:77 | Shift+Tab
CH-04 | Colaboración Normal/Plan (solo Codex) | chat/AgentBar.svelte:79 | —
CH-05 | Interrumpir agente (si ocupada) | chat/AgentBar.svelte:83 | Ctrl+C
CH-06 | Reiniciar y retomar (terminada/interrumpida/silenciosa) | chat/AgentBar.svelte:88 | F4
CH-07 | Buscar en conversación (menú ⋯) | chat/AgentBar.svelte:55-64 | Ctrl+F
CH-08 | Abrir/cerrar terminal (menú ⋯) | chat/AgentBar.svelte:55-64 | —
CH-09 | Exportar a Markdown (menú ⋯) | chat/AgentBar.svelte:55-64 | —
CH-10 | Disposición Marcos/Zen/Original | chat/AgentBar.svelte:58 | F3
CH-11 | Compactar contexto (menú ⋯) | chat/AgentBar.svelte:55-64 | —

## CT Transcript y tarjetas (33)
CT-01 | Ir al final de la conversación | chat/ChatView.svelte:71,200 | —
CT-02 | Cargar historia anterior al llegar arriba | chat/ChatView.svelte:200 | —
CT-03 | Reintentar sincronización/carga | chat/ChatView.svelte:173,179,191 | —
CT-04 | Modo selección de mensajes | chat/ChatView.svelte:160 | F9
CT-05 | Marcar mensaje para selección | chat/ChatRow.svelte:44 | —
CT-06 | Copiar selección | chat/ChatView.svelte:163 | Ctrl+C
CT-07 | Salir del modo selección | chat/ChatView.svelte:164 | —
CT-08 | Copiar mensaje | chat/ChatRow.svelte:76 | —
CT-09 | Copiar última respuesta | chat/commands.ts | Alt+C
CT-10 | Expandir/ocultar detalle de herramienta | chat/ToolRow.svelte:47 | —
CT-11 | Ver actividad de subagente | chat/ToolRow.svelte:79 | —
CT-12 | Ver historial del swarm | chat/ToolRow.svelte:83 | —
CT-13 | Expandir pensamiento | chat/ThinkingRow.svelte:12 | —
CT-14 | Ver más/menos descripción de permiso | chat/PermissionCard.svelte:101 | —
CT-15 | Permitir herramienta | chat/PermissionCard.svelte:121 | Y
CT-16 | Permitir en esta sesión | chat/PermissionCard.svelte:122 | S
CT-17 | Permitir siempre aquí | chat/PermissionCard.svelte:123 | A
CT-18 | Denegar | chat/PermissionCard.svelte:124 | N
CT-19 | Denegar con motivo | chat/PermissionCard.svelte:125 | D
CT-20 | Ejecutar yo (comando a la terminal) | chat/PermissionCard.svelte:127 | E
CT-21 | Aprobar plan (modo configurado) | chat/PlanApprovalCard.svelte:73 | —
CT-22 | Aprobar plan · aceptar ediciones | chat/PlanApprovalCard.svelte:74 | E
CT-23 | Aprobar plan · manual | chat/PlanApprovalCard.svelte:75 | M
CT-24 | Pedir cambios al plan | chat/PlanApprovalCard.svelte:76 | D
CT-25 | Rechazar plan | chat/PlanApprovalCard.svelte:78 | N
CT-26 | Navegar pasos de preguntas | chat/QuestionSheet.svelte:162,166 | Enter
CT-27 | Elegir opción (única/múltiple) | chat/QuestionSheet.svelte:182-187 | —
CT-28 | Respuesta libre «Otra» | chat/QuestionSheet.svelte:195-199 | —
CT-29 | Revisar/cambiar/descartar respuestas | chat/QuestionSheet.svelte:215-228 | —
CT-30 | Minimizar pregunta / Responder | chat/QuestionSheet.svelte:144,153 | —
CT-31 | Enviar respuestas | chat/QuestionSheet.svelte:235 | —
CT-32 | Diálogo motivo: Volver / Denegar / Pedir cambios | chat/DenyReasonDialog.svelte:36-37 | Ctrl+Enter
CT-33 | Barra de búsqueda: texto, anterior/siguiente, cerrar | chat/SearchBar.svelte:25-55 | Ctrl+F; Enter/Shift+Enter; Esc

## CO Composer (17)
CO-01 | Enviar mensaje | chat/Composer.svelte:152-163 | Enter
CO-02 | Salto de línea | Composer.svelte:158 | Ctrl+J / Shift+Enter
CO-03 | Historial de envíos | Composer.svelte:166-177 | ↑/↓
CO-04 | Autocompletar comandos (/) y archivos (@) | chat/completion.ts:71 | —
CO-05 | Aceptar/descartar sugerencia | Composer.svelte:153-156 | Tab/Enter; Esc
CO-06 | Comandos locales /export /worktrees /mision /equipo /team /permissions | chat/local-commands.ts:9-24 | —
CO-07 | Adjuntar archivo (imagen/PDF) | Composer.svelte:267 | —
CO-08 | Pegar imagen | chat/attach-input.ts:49 | Alt+V
CO-09 | Arrastrar y soltar adjuntos | chat/attach-input.ts:79 | —
CO-10 | Quitar adjunto | chat/AttachmentStrip.svelte:40 | —
CO-11 | Abrir/cerrar terminal (botón) | Composer.svelte:268 | —
CO-12 | Ship it: abrir panel y lanzar | chat/ShipIt.svelte:42-63 | —
CO-13 | Ocultar panel de despliegue | chat/ShipIt.svelte:70 | —
CO-14 | Nuevo lanzamiento / Reintentar | chat/ShipIt.svelte:96 | —
CO-15 | Enviar o Encolar (si ocupada) | Composer.svelte:271 | —
CO-16 | Validación de adjuntos (máx 8, 16 MiB, png/jpg/gif/webp/pdf) | chat/attachments.svelte.ts:10-52 | —
CO-17 | Borrador por sesión | chat/history.ts:113-165 | —

## BT Bandeja/terminal/cola/swarm (13)
BT-01 | Ejecutar comando en terminal | chat/TerminalDock.svelte:78-95 | Enter
BT-02 | Historial de terminal | TerminalDock.svelte:30-34 | ↑/↓
BT-03 | Cancelar ejecución | TerminalDock.svelte:35-37 | Esc
BT-04 | Cerrar terminal | TerminalDock.svelte:38,58 | Esc
BT-05 | Pausar cola | chat/QueueStrip.svelte:41 | —
BT-06 | Reanudar cola | QueueStrip.svelte:39 | —
BT-07 | Editar mensaje en cola (pausada) | QueueStrip.svelte:56,64-66 | —
BT-08 | Subir/bajar mensaje en cola | QueueStrip.svelte:57-58 | —
BT-09 | Descartar mensaje de cola | QueueStrip.svelte:60 | —
BT-10 | Plegar/desplegar swarm | chat/SwarmLive.svelte:121 | —
BT-11 | Ver todos (historial del swarm) | SwarmLive.svelte:144 | F12
BT-12 | Inspeccionar subagente | SwarmLive.svelte:190 | —
BT-13 | Quitar subagente terminado | SwarmLive.svelte:191 | —

## PA Panel lateral (25)
PA-01 | Pestañas Ahora/Trabajo/Registro | panels/SidePanel.svelte:112-124 | Alt+RePág/AvPág
PA-02 | Pestaña anterior/siguiente | panels/commands.ts:7-8 | Alt+RePág/AvPág
PA-03 | Mostrar/ocultar panel lateral | panels/commands.ts:6 | —
PA-04 | Plegar/desplegar caja | panels/Box.svelte:25 | —
PA-05 | Reintentar carga del panel | SidePanel.svelte:105 | —
PA-06 | Agente: compactar contexto | panels/HeaderBox.svelte:76 | —
PA-07 | Plan: abrir planes (Biblioteca) | panels/PlanBox.svelte:32 | F8
PA-08 | Worktrees: abrir detalle/limpiar | panels/WorktreesBox.svelte:14 | Alt+W
PA-09 | Swarm: abrir historial | panels/SwarmBox.svelte:33 | F12
PA-10 | Swarm: inspeccionar subagente | panels/SwarmAgent.svelte:36 | —
PA-11 | Registro: ir a la acción en el chat | panels/LogBox.svelte:49 | —
PA-12 | Diff: última edición | panels/DiffBox.svelte:20-26 | —
PA-13 | Código: último código | panels/CodeBox.svelte:25-27 | —
PA-14 | Origen | SidePanel.svelte:140 | —
PA-15 | Usuario | SidePanel.svelte:141 | —
PA-16 | Última respuesta | panels/SaidBox.svelte:16 | —
PA-17 | Workflows | panels/FlowsBox.svelte:14 | —
PA-18 | Actividad | panels/ActivityBox.svelte:25 | —
PA-19 | Recap por turno | panels/RecapBox.svelte:23-40 | —
PA-20 | Contexto/uso del agente (5 h / semana) | panels/HeaderBox.svelte:82-93 | —
PA-21 | Historial swarm: volver a rondas | panels/SwarmHistory.svelte:30 | —
PA-22 | Historial swarm: inspeccionar subagente | SwarmHistory.svelte:62 | —
PA-23 | Worktrees: releer | panels/WorktreesDialog.svelte:33 | r
PA-24 | Abrir historial del swarm (comando) | panels/commands.ts:9 | F12
PA-25 | Abrir worktrees (comando) | panels/commands.ts:10 | Alt+W

## MI Misiones (40)
MI-01 | Abrir misiones (resumen) | missions/commands.ts:9 | Alt+M
MI-02 | Menú de equipos | missions/commands.ts:10 | Shift+F2
MI-03 | Enviar al equipo (solo aviso) | missions/commands.ts:11 | Ctrl+Shift+Enter
MI-04 | Abrir Equipos | MissionsOverview.svelte:23 | E
MI-05 | Nueva misión | MissionsOverview.svelte:24,34 | N
MI-06 | Abrir misión desde la tabla | MissionsOverview.svelte:49 | —
MI-07 | Volver al resumen | MissionView.svelte:104 | —
MI-08 | Reanudar misión | MissionView.svelte:119; StuckBand.svelte:41 | —
MI-09 | Pausar misión | MissionView.svelte:122 | —
MI-10 | Cancelar misión (confirmación) | MissionView.svelte:125-128 | —
MI-11 | Ver plan de aprobación | ApprovalBand.svelte:24 | —
MI-12 | Aprobar plan | ApprovalBand.svelte:25 | —
MI-13 | Pedir cambios / replanificar | ApprovalBand.svelte:26 | —
MI-14 | Aceptar y cerrar (confirmación) | StatusBand.svelte:74-77 | —
MI-15 | Indicar al coordinador | StatusBand.svelte:78 | —
MI-16 | Enviar texto de cambio/seguimiento | MissionView.svelte:144-149 | —
MI-17 | Carriles / Panel (estrecho) | MissionView.svelte:156-157 | —
MI-18 | Pestañas Eventos/Tarea/Plan | MissionSide.svelte:14-17 | flechas
MI-19 | Mostrar herramientas en eventos | EventFeed.svelte:20 | —
MI-20 | Navegar carriles con flechas | Lanes.svelte:44-60 | flechas
MI-21 | Seleccionar tarea | TaskChip.svelte:24-35 | —
MI-22 | Ir a dependencia/dependiente | TaskDetail.svelte:84,88 | —
MI-23 | Abrir artefacto | TaskDetail.svelte:112 | —
MI-24 | Volver a la tarea desde artefacto | ArtifactViewer.svelte:40 | —
MI-25 | Tarea: reintentar | TaskActions.svelte:54,81 | —
MI-26 | Tarea: reintentar con indicaciones | TaskActions.svelte | —
MI-27 | Tarea: reintentar en sesión nueva | TaskActions.svelte | —
MI-28 | Tarea: cambiar agente y reintentar | TaskActions.svelte | —
MI-29 | Tarea: marcar hecha (confirmación) | TaskActions.svelte | —
MI-30 | Tarea: saltar (confirmación) | TaskActions.svelte | —
MI-31 | Tarea: abrir sesión | TaskActions.svelte:54 | —
MI-32 | Acciones de tarea atascada | StuckBand.svelte:38 | —
MI-33 | Responder preguntas pendientes | PendingCard.svelte:43-67 | —
MI-34 | Permitir/denegar pendiente (o con motivo) | PendingCard.svelte:75-84 | —
MI-35 | Ver informe completo | ReportFull.svelte:17 | —
MI-36 | Crear misión: elegir equipo | MissionForm.svelte:56 | —
MI-37 | Crear misión: backend, modelo, objetivo | MissionForm.svelte:66-75 | —
MI-38 | Iniciar misión | MissionForm.svelte:80 | —
MI-39 | Crear equipo desde el formulario | MissionForm.svelte:48,61 | —
MI-40 | Esc: volver / descartar aviso | MissionsView.svelte:58-82 | Esc

## EQ Equipos (9)
EQ-01 Nuevo equipo · EQ-02 Editar equipo · EQ-03 Iniciar misión con equipo (TeamsList.svelte:17-41)
EQ-04 Nombre · EQ-05 Miembro (nombre, backend, ruta, modelo) · EQ-06 Añadir miembro · EQ-07 Quitar miembro · EQ-08 Guardar · EQ-09 Cancelar (TeamEditor.svelte:48-88)

## BI Biblioteca (14)
BI-01 Abrir documentación (F1) · BI-02 Abrir planes (F8) · BI-03 Abrir grafo graphify · BI-04 Pestañas Documentación/Planes · BI-05 Buscar en la lista · BI-06 Abrir documento · BI-07 Ver reporte del grafo · BI-08 Generar/abrir grafo · BI-09 Implementar plan (y/i/Enter) · BI-10 Pedir cambios al plan (d) · BI-11 Enviar cambios · BI-12 Cancelar cambios · BI-13 Recargar planes · BI-14 Volver a la lista (Esc). Archivos: library/{commands.ts,DocsView,LibraryList,DocsPane,PlansPane}.svelte

## CV Conversaciones (6)
CV-01 Buscar por nombre/proyecto/agente · CV-02 Filtro Todas/Abiertas/Cerradas · CV-03 Buscar también en mensajes · CV-04 Abrir · CV-05 Renombrar · CV-06 Cerrar o eliminar. (conversations/ConversationsView.svelte:47-58)

## US Uso (2)
US-01 Consumo por agente (ventanas 5 h/semana, panels/UsageView.svelte:45-56) · US-02 Indicadores de ritmo/umbral (Gauge, PaceMark, Sparkline)

## AJ Ajustes (10)
AJ-01 Buscar ajuste · AJ-02 Recargar · AJ-03 Secciones (Sesiones, Claude, Codex, Cursor, Interfaz, Panel, Colores, Atajos) · AJ-04 Editar campo (switch, selector, casillas, texto, lista) · AJ-05 Guardar/descartar campo · AJ-06 Restaurar por defecto · AJ-07 Resolver conflicto · AJ-08 Confirmar/cancelar guardado · AJ-09 Ir a Permisos · AJ-10 Ir a Instalación. (settings/SettingsView.svelte, SettingRow.svelte, catalog.ts)

## AP Apariencia (10)
AP-01 Elegir piel (16, 2 familias) · AP-02 Siguiente piel · AP-03 Movimiento completo/sutil/ninguno · AP-04 Probar movimiento · AP-05 Sonido on/off · AP-06 Mascota de la piel · AP-07 Tamaño sm/md/lg/xl · AP-08 Restaurar · AP-09 Guardar/cancelar · AP-10 Exportar/importar JSON. (settings/AppearanceView.svelte)

## PE Permisos (7)
PE-01 Ámbito (Claude/Cursor/proyecto) · PE-02 Lista Permitir/Preguntar/Denegar · PE-03 Herramienta y regla con validación · PE-04 Añadir regla (doble confirmación si amplia) · PE-05 Filtrar · PE-06 Quitar (confirmación) · PE-07 Ver reglas por ámbito. (settings/PermissionsScreen.svelte)

## AR Arranque/instalación (7)
AR-01 Volver a verificar · AR-02 Aplicar cambios · AR-03 Confirmar · AR-04 Cancelar (settings/StartupScreen.svelte) · AR-05 Primer arranque: añadir proyecto · AR-06 nueva sesión · AR-07 ir a misiones (shell/FirstRun.svelte)

## MU Mundo (14)
MU-01 Activar · MU-02 Volver a modo ligero · MU-03 Navegar vistas · MU-04 Comandos · MU-05 Elegir proyecto · MU-06 Gestionar proyectos · MU-07 Nueva sesión · MU-08 Abrir chat de una torre · MU-09 Ver mundo/quitar foco · MU-10 Restablecer cámara · MU-11 full/freecam · MU-12 Mostrar/ocultar chat · MU-13 Renombrar/cerrar sesión · MU-14 Cerrar panel lateral. (world/World.svelte)

## PL Paleta (4)
PL-01 Buscar · PL-02 Navegar ↑↓ Inicio/Fin · PL-03 Ejecutar (Enter/clic) · PL-04 Cerrar (Esc/clic fuera). (palette/CommandPalette.svelte)

Atajos por defecto (lib/keys/config.ts): F1 docs, F2 nueva, F3 disposición, F4 reiniciar, F5/F6 pestaña, Shift+F5/F6 proyecto, F7 modelo, F8 planes, F9 selección, F10 salir, F12 historial swarm, Ctrl+C interrumpir/copiar, Ctrl+W cerrar, Ctrl+F buscar, Ctrl+R renombrar, Ctrl+Shift+Enter enviar al equipo, Alt+P árbol, Alt+T apariencia, Alt+S ajustes, Alt+W worktrees, Alt+M misiones, Alt+Y/Alt+D permitir/denegar, Alt+V pegar imagen, Alt+C copiar, Alt+1..9 pestaña, Shift+Tab permisos, RePág/AvPág chat, Alt+RePág/AvPág panel, Shift+F2 equipos.

## DI Diálogos (27)
DI-01 Cerrar diálogo (X, fuera, Esc) · DI-02..06 Selector de proyectos: buscar+Enter, renombrar (Ctrl+R), quitar con Deshacer (Supr), clonar GitHub (Ctrl+G), añadir carpeta (Ctrl+A) · DI-07..09 Ruta: escribir y navegar, añadir, carpeta de Windows · DI-10..14 GitHub: repo/URL, destino, clonar, reintentar registro, cancelar · DI-15..19 Lanzador de sesión: agente, opciones (modelo, permisos, sandbox, colaboración, razonamiento, plan previo), retomar sesión anterior, crear, cancelar · DI-20 Renombrar sesión · DI-21..25 Cierre: cancelar, ocultar pestaña, cerrar (detiene), eliminar de DeskPilot, eliminar definitivamente (escribir nombre) · DI-26..27 Salir / cancelar salida.

## AN Análisis (9)
AN-01 Proyecto · AN-02 Tipo (Mejoras, Auditoría, General, Funcional, Proyecto, Sistema) · AN-03 Ámbito · AN-04 Objetivo · AN-05 Rápida · AN-06 Exhaustivo · AN-07 Lentes y frentes · AN-08 Lanzar · AN-09 Cancelar. (analysis/AnalysisLauncher.svelte)

## AV Avisos/conexión (6)
AV-01 Reintentar conexión · AV-02 Comprobar de nuevo (servicio antiguo) · AV-03 Ver qué falta · AV-04 Acción del aviso (Deshacer) · AV-05 Descartar aviso · AV-06 Cerrar error de paleta. (shell/ConnectionBanner.svelte, NoticeHost.svelte)

## Notas
- `ui.reload` documenta Ctrl+Shift+R pero no tiene atajo en DEFAULT_KEYS.
- `team.send` (Ctrl+Shift+Enter) es solo un aviso en escritorio.
- Totales: SH 29 · SE 13 · CH 11 · CT 33 · CO 17 · BT 13 · PA 25 · MI 40 · EQ 9 · BI 14 · CV 6 · US 2 · AJ 10 · AP 10 · PE 7 · AR 7 · MU 14 · PL 4 · DI 27 · AN 9 · AV 6 = 306.
