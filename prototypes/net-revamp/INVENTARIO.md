# Inventario de funciones de la app de escritorio (DeskPilot)

Fuente: `crates/desktop-tauri/ui/src` (prefijo `S/`) y `docs/*.md`. Generado el 2026-12-16 para maquetar la piel NET con todas las funciones.
Dominio por ítem: NET = proyectos/sesiones/conversaciones/biblioteca; DAEMONS = subagentes, carriles, equipos; QUICKHACKS = macros/promptgen/análisis/paleta; BLACKWALL = permisos/plan/pregunta/conexión/errores; RAM = contexto/límites/relevo/uso; DECK = ajustes/apariencia/instalación/modo Mundo/mascotas.

## 1. Vistas principales (Rail)
- chat · Chat · sesión activa con panel lateral · [NET]
- conversations · Conversaciones/Historial · busca, filtra y reabre sesiones de Claude/Codex/Cursor · [NET]
- usage · Uso · consumo de cuenta por agente · [RAM]
- missions · Misiones · Alt+M · [DAEMONS]
- docs · Biblioteca · F1 · Documentación / Planes · [NET]
- settings · Ajustes · Alt+S · [DECK]
- appearance · Apariencia · Alt+T · [DECK]
- startup · Instalación (solo paleta) · [DECK]
- Rail: botón «Panel de sesiones» (Alt+P), lista de vistas, botón «Comandos» (Ctrl+K)
- `?view=` y `settings.view` recuerdan la vista; comando `view.<id>` «Ir a …»

## 2. Chat
### Estructura y estados
- Disposiciones Marcos/Zen/Original (F3 cicla) · [DECK]
- Sin sesión: FirstRun («Añade tu primer proyecto» / «Ninguna sesión abierta», pasos 1-2-3, hint F2 y Ctrl K) · [NET]
- Servicio sin chats: «Este servicio no puede alojar chats» + «Ir a misiones» · [BLACKWALL]
- Estados de carga: esqueleto, «Tardando más de lo normal…», «Actualizando…», error «No se pudo cargar este chat» + Reintentar, vacío «Aún no hay mensajes…» · [BLACKWALL]
- Historia anterior: «Cargando historia anterior…» y lista virtual · [NET]
- Zona de drop «Suelta imágenes o PDF para adjuntarlos» · [NET]
- Modo selección de mensajes (F9): «N seleccionados», «Copiar selección», «Salir del modo selección» · [NET]
- Dock de acción pendiente (permiso/plan/pregunta) sobre el composer · [BLACKWALL]
- RelayNotice: Quedarme aquí / Reintentar / Descartar · [RAM]
### Mensajes
- Usuario, Asistente (Markdown con caret de streaming), Herramienta, Pensamiento, Nota, Error · [NET]
- Copiar mensaje (Alt+C copia el último) y checkbox de selección · [NET]
- ToolRow: en curso/listo/falló, duración, ruta, subagentes de Spawn con «Ver actividad» y «Ver el historial del swarm» · [DAEMONS]
- ToolDetailBody: secciones, diffs +/−, «Cargando el detalle…», Reintentar · [NET]
- StepGroup «Pasos» plegable · ThinkingRow (Pensando/Razonamiento), WorkingRow, ActivityPill · [NET]
### AgentBar
- Título (clic renombra), StatusMark, pensamiento o cwd · [NET]
- Menú Modelo (catálogo, «en uso») · F7 · [DECK]
- Menú Modo de permisos: Preguntar, Plan, Automático, Aceptar ediciones, Auto, Sin permisos, A petición, Solo de confianza, Si falla, Nunca · Shift+Tab · [BLACKWALL]
- Menú Colaboración (Codex Normal/Plan) · [BLACKWALL]
- ContextMeter «Ctx N %» con popover (marcas Aviso/Crítico + límites de uso) · [RAM]
- Interrumpir (si busy) Ctrl+C; Reiniciar (si terminada/interrumpida/silenciosa) F4 · [BLACKWALL]
- Menú «Más acciones»: Buscar, Abrir/Cerrar terminal, Exportar a Markdown, Disposición, Compactar el contexto, Relevar a una sesión nueva · [RAM/NET]
### Tarjetas de decisión
- PermissionCard «Permiso para usar <tool>»: diff/comando/datos; Permitir (Y/Alt+Y), En esta sesión (S), Siempre aquí (A), Denegar (N/Alt+D), Denegar con motivo (D), Ejecutar yo (E, solo comandos), «N más en espera» · [BLACKWALL]
- PlanApprovalCard «Plan propuesto»: Aprobar, Aprobar · aceptar ediciones (E), Aprobar · manual (M), Pedir cambios (D), Rechazar (N) · [BLACKWALL]
- QuestionSheet «El agente necesita una decisión»: pasos, opciones radio/checkbox (1–N), «Otra»/secreta, vista previa, Minimizar (Esc), Descartar, Anterior/Siguiente/Enviar · [BLACKWALL]
### Composer
- Textarea «Escribe una orden · / comandos · @ archivos»; Enter envía, Shift+Enter salto · [NET]
- Sugerencias `/` (locales + del agente) y `@archivos` · [QUICKHACKS]
- Slash locales: /export, /worktrees, /mision, /equipo, /team, /permissions; `/compact` interceptado · [QUICKHACKS]
- Adjuntos imagen/PDF: selector, pegar (Alt+V), drop; AttachmentStrip · [NET]
- Dictado Alt+H (Dictar / Abriendo el micrófono… / Descargando el motor… / Terminar / Transcribiendo…) · [QUICKHACKS]
- Ship it: fases Preparando / Comprobando / Motores encendidos / Despliegue confirmado / No pudo despegar / Falta confirmar; Reintentar / Nuevo lanzamiento · [QUICKHACKS]
- Botón Enviar (encola si busy); aviso offline «Sin conexión… Tu texto se conserva»; sendError · [BLACKWALL]
### Bandeja, cola, terminal, búsqueda, exportar
- Tray: SwarmLive u OrchestratorDock, Cola, Terminal, MacroBar, ActivityPill · [DAEMONS]
- SwarmLive: chips de avatares, «Ver todos», plegar tablero, tarjetas por subagente con traza → abre «Ahora» · [DAEMONS]
- QueueStrip «En cola (N)»: Pausar/Reanudar, En pausa/entrega dudosa, editar/subir/bajar/descartar · [NET]
- TerminalDock: comando en la carpeta del proyecto, Enter ejecuta, Esc cierra, Cancelar, stdout/stderr, «Salida recortada» · [QUICKHACKS]
- SearchBar (Ctrl+F): anterior/siguiente/cerrar, «N de M», «Sin coincidencias» · [NET]
- ExportDialog «Exportar la conversación»: `chat-<ts>.md`, «Guardar Markdown» · [NET]
- Relevo de sesión (manual y automático): chip en pestañas/árbol, seguimiento a la sesión nueva · [RAM]

## 3. Árbol, pestañas, sesiones y proyectos
- Tree «Sesiones»: Nueva sesión (F2) y Proyectos · [NET]
- «Te esperan N» (sesiones que piden atención) · [BLACKWALL]
- «Proyectos N»: plegable, «Nueva sesión en <proyecto>», filas de sesión (renombrar/cerrar al hover, StatusMark, chip relevo/Listo, actividad), filas de misión · [NET/DAEMONS]
- Vacío «Sin sesiones. Abre «Proyectos»…»; orden persistente · mascota en pie del árbol · [NET/DECK]
- Pestañas: StatusMark, AgentMark, etiqueta, estado, chip relevo, chip «Listo», PendingBadge, doble clic renombra, X cierra, Nueva sesión, panel lateral · [NET]
- Navegación: F5/F6 pestaña, Shift+F5/F6 proyecto, Alt+1..9, Ctrl+W, Ctrl+R · [NET]
- ProjectPicker «Proyectos»: búsqueda, lista, Renombrar, «Quitar del catálogo» (no borra archivos), Clonar de GitHub (Ctrl+G), Añadir carpeta (Ctrl+A); estados cargando/vacío/sin coincidencias/error · [NET]
- PathPickerDialog «Añadir carpeta» (Tab entra, Retroceso sube, Enter añade; «Elegir carpeta de Windows…» solo Tauri) · [NET]
- GithubImportDialog: `propietario/repo` o URL, destino `~/carpeta`, fases form/clonando/hecho, «Clonar y añadir», «Reintentar registro» · [NET]
- SessionLauncher «Nueva sesión»: agentes Claude/Codex/Cursor · opciones: Modelo; Modo de permisos por agente; Codex Sandbox, Colaboración, Razonamiento; «Pedir plan antes de actuar»; «Retomar una sesión anterior»; errores de creación · [NET/BLACKWALL]
- RenameDialog (≤120) · CloseDialog: «Ocultar pestaña», «Cerrar sesión», «Eliminar de DeskPilot…» (confirma escribiendo el nombre) · QuitDialog «Salir de DeskPilot» (F10) · [NET/BLACKWALL]
- Worktrees por sesión: diálogo Alt+W · Orquestador (OrchestratorDock) · [NET/DAEMONS]
- Conversaciones: búsqueda, filtro Todas/Abiertas/Cerradas, «Buscar también en mensajes», abrir, Renombrar, Cerrar…/Eliminar…, vacío · [NET]

## 4. Misiones (DEPRECADO por decisión del usuario, 2026-12-16: no se maqueta en la piel NET)
- Páginas summary/mission/teams/team-edit/new; teclas n nueva, e equipos, Esc vuelve · [DAEMONS]
- Overview «N en total · M en marcha»: tabla Estado/Objetivo/Equipo/Etapa/Progreso/Costo/hace cuánto; vacío «Crear la primera misión»
- MissionForm: equipo o «Crear otro equipo», coordinador, modelo, objetivo, «Iniciar misión»
- TeamsList: Nuevo equipo, Editar, Iniciar misión con equipo; TeamEditor: nombre, miembros (nombre, agente, proyecto, modelo), Añadir/Quitar, Guardar equipo
- MissionView cabecera: Resumen, objetivo, estado, equipo, costo, Pausar/Reanudar, Cancelar con confirmación
- StageBar: reparto, planes, consolidar, aprobación, ejecución, revisión, lista
- ApprovalBand «El plan vN espera tu aprobación»: Ver plan, Aprobar, Pedir cambios · [BLACKWALL]
- StuckBand «Tarea detenida»: causa, tareas que esperan, Reintentar / Abrir sesión / Reanudar misión · [BLACKWALL]
- StatusBand: «Misión lista» (informe final); «Revisión pausada» (Aceptar y cerrar, Indicar al coordinador = followup, Replanificar, Reanudar); «Misión pausada»
- Alternador estrecho Carriles/Panel; Lanes: carril coordinador + carril por miembro, contadores, costo, línea de tiempo, chips de tarea, flechas
- MissionSide: tarjetas pendientes (permiso; preguntas con opciones y respuesta libre) · [BLACKWALL]
- Pestañas Eventos (EventFeed, «Mostrar herramientas»), Tarea (TaskDetail), Plan
- TaskDetail: por qué está parada, bloqueos, resolución manual, dependencias, Encargo, Últimos mensajes, Resultado, Artefactos
- TaskActions: reintentar, con indicaciones, en sesión nueva, cambiar agente y reintentar, marcar como hecha, saltar, abrir sesión
- Acciones de misión: aprobar, pausar, reanudar, cancelar, replanificar, aceptar y cerrar, indicar al coordinador
- Atención: permission, question, reconcile, approval, failed, paused, running, done, canceled
- NO existe UI de notas incrementales al coordinador (steer): WIP `feat/misiones-notas`. Solo followup de revisión pausada
- Comandos: Alt+M, Shift+F2 menú de equipos, Ctrl+Shift+Enter enviar al equipo

## 5. Panel lateral, cajas e inspectores
- SidePanel «Panel lateral»: sin sesión «Sin sesión activa.», error + Reintentar, esqueleto · [NET]
- Pestañas Ahora / Cambios / Historial con indicador «con actividad»
- Cajas: plan, activity, flows, swarm, diff, worktrees, code, history; swarm primero si hay activos
- PlanBox (F8): progreso, fases · ActivityBox: sparkline último minuto, conteo por tipo, Δ código, archivos más tocados · FlowsBox «Workflows» · SwarmBox «Historial · rondas N» (F12), Gantt · DiffBox · WorktreesBox (≥2) Alt+W · CodeBox
- HistoryBox: filtros Origen, Preguntado, Dicho, Resumen (RecapBox), Log (LogBox)
- SwarmHistory (diálogo): rondas con Gantt, agentes, «Inspeccionar subagente» · [DAEMONS]
- AgentInspector: cabecera, resultado, mensaje en curso, registro, archivos, búsqueda y filtro, «Ir al último evento», eventos expandibles · [DAEMONS]
- WorktreesDialog: tabla Actual/Rama/Cambios/Frente a la base/Último commit/Ruta; leyenda +~?!↑↓; Releer (r); «Limpiar worktrees» («Retirar N»)
- Comandos: side.toggle, side.up, side.down, swarm.open (F12), worktrees.open (Alt+W)

## 6. Macros, paleta, promptgen, análisis, lanzador
- Paleta Ctrl+K: combobox «Escribe un comando», filtro difuso, título + atajo + grupo, «Sin resultados para esa búsqueda.», Esc
- Comandos por feature: chat.* (interrupt, allow, deny, mode, restart, compact, copy, up/down, layout, model, search, select, paste, export, terminal), library.* (docs, plans, grafo graphify), shell (tab.*, project.*, tree.toggle, analysis.open), settings (skin.*, motion.*, size.*, settings.open, config.*, app.quit), ui.reload (Ctrl+Shift+R)
- MacroBar: chip «Macros», lista con «propia», vista previa, «Gestionar macros…»
- MacroPreview: pasos, mensaje, modo, formulario con obligatorios, Ejecutar, «No se puede ejecutar todavía»
- MacroConfirm «Confirmar macro» (pasos destructivos, «Entiendo, ejecutar») · [BLACKWALL]
- MacroEditor: Editar/Restaurar/Eliminar/Nueva; nombre, descripción, modo composer/send/form/none, prompt, datos {nombre}, pasos (Sesión nueva, /comando, Comando de terminal, Misión), subir/bajar/quitar, validación
- Macros por defecto: Planificar, Revisar la rama, Explicar la selección, Estado del repositorio, Compactar el contexto, Limpiar ramas fusionadas, Misión desde un objetivo
- Análisis «Buscar mejoras o auditar»: proyecto, Tipo Mejoras/Auditoría, Modo general/funcional, Qué se audita Proyecto/Sistema, Rápida, Enfoque (visual-ux, funcional, estructural, rendimiento, seguridad-calidad, accesibilidad, dx, datos, observabilidad, seo-metadata), Frentes (verificacion, codigo-seguridad, produccion, ui-funcional, config-agentes, agentes-misiones), objetivo, alcance, Exhaustivo, «Se enviará», «Lanzar análisis»
- PromptGen «Generador de prompts»: idea (Ctrl+Enter), tipos Código/Texto/Imagen/Análisis, Generar/Generar de nuevo, Copiar; no guarda nada
- Terminal del usuario (TerminalDock) · SessionLauncher

## 7. Uso, Biblioteca, Instalación, Ajustes, Apariencia, Mundo
### Uso
- «Uso de la cuenta» por agente: Gauge por ventana 5 h y semana con marca de ritmo, sparklines desde que abriste la app, Gauge de contexto con umbrales, «se reinició», «Sin datos de ventana en el CLI», error/esqueleto/última lectura · [RAM]
- Aviso de límite semanal en StatusBar («Semana N %»)
### Biblioteca
- Conmutador Documentación / Planes
- DocsPane: «Buscar en la documentación», visor Markdown, vacío «Este proyecto no tiene README ni carpeta docs.»; grafo graphify «Ver reporte» / «Abrir grafo interactivo»
- PlansPane: «Buscar planes», visor; Pedir cambios (d), Implementar (y/i/Enter, solo plan de la sesión), aviso + Recargar, vacío «Todavía no hay planes…»
### Instalación
- «Instalación compartida»: skills, reglas, agentes, hooks y MCP de DeskPilot para Claude/Codex/Cursor; lista de partes con estado; «Volver a verificar»
- Cambios pendientes (N), «Aplicar los cambios…», confirmación «Sí, aplicar los cambios» (escribe en ~/.claude, ~/.codex, ~/.cursor con copia previa) · [BLACKWALL]
- «Ajeno, sin tocar» (`sync --force`), Fallos, Avisos, «Todo está al día»
### Ajustes
- Cabecera: ruta del archivo de configuración, «Buscar un ajuste», Recargar
- Secciones con punto «N sin guardar»: Sesiones, Claude, Codex, Cursor, Interfaz, Panel, Colores, Atajos, Obsidian, + Permisos, + Instalación
- Tipos de campo: bool, choice, set, integer, float, text, list; etiqueta «Se aplica al momento» / «Vale para las sesiones nuevas»; restaurar por defecto
- Conflicto «El archivo cambió fuera de la app»: Guardar el mío / Restaurar de todos modos / Quedarme con el nuevo
- Riesgo «Este cambio quita protecciones»: Cancelar / Confirmar y guardar
- Sesiones: orchestrator, silent_after_secs, hibernate_after_mins, relay_grace_secs, relay_template, relay_close_old, relay_handoff_timeout_secs, relay_boot_timeout_secs, relay_send_retry_secs
- Claude: model, permission_mode, mode_cycle, plan_approve_mode, plugin_dirs, plan_prompt, ship_text, max_sessions, context_window
- Codex: model, model_cycle, permission_mode, mode_cycle, sandbox, collaboration_mode, reasoning_effort, plan_prompt, relay_at_tokens, relay_max_chain
- Cursor: model, permission_mode, mode_cycle, collaboration_mode, reasoning_effort, plan_prompt, sandbox, relay_at_tokens, relay_max_chain
- Interfaz: busy_tick_ms, motion, context_warn_pct, context_hot_pct, chat_mode, compact, notify, worktrees_secs
- Panel: side_width_pct, modules, side, tabs, frames, tree, tree_width
- Colores: preset, accent, dim, warn, error, info, magenta, border, focus, muted, code_bg, add_bg, del_bg
- Atajos: 33 acciones reasignables · Obsidian: vault y carpeta validadas
- PermissionsScreen «Permisos»: reglas Permitir/Preguntar/Denegar por ámbito (usuario/proyecto/local); «Nueva regla» (Dónde, Qué hace, Herramienta, Alcance), aviso de regla amplia + «Añadir de todos modos», filtro, quitar con confirmación; Codex sin listas (modo + sandbox)
- Backends, MCP `agent-team`, sync, equipos: sin pantalla propia (Ajustes, Instalación, CLI y Misiones/Equipos)
- Dictado local (Alt+H, descarga del motor); sin ajuste visible aparte
### Apariencia
- «Restaurar valores»; cambios en vivo, Guardar/Cancelar, «Sin guardar: …» / «Todo guardado»
- Pieles por familia (clásica/alma): aero, bitacora, consejo, crt, expediente, glass, golpe, goo, guru, llama, manivela, pestana, tui, turbo, unix, verbos; Alt+T cicla
- Movimiento full / subtle / none, «Probar movimiento»; Sonido (duda, fallo, fin de turno, envío, confirmación); Mascota por piel; Tamaño sm/md/lg/xl; Importar/exportar JSON (Copiar, Descargar, Cargar archivo, Aplicar)
### Modo Mundo
- Botón «Modo Mundo» en StatusBar / «Modo ligero»; fallback «Vista sin 3D», «Vista estática»
- Cabecera, selector de proyecto, «Gestionar proyectos», «+ Nueva sesión»
- Escena: torre por sesión, clic acerca, «Girar · zoom», Ángulo; panel de misión del mundo («Requiere tu atención», subagentes, «+N más», «Ver mundo»)
- Chat completo / Freecam; pie con chips de chats (fase, «!», Renombrar, Cerrar); Ship it con cohete

## 8. Estados globales, ayuda y atajos
- StatusBar: enlace (Conectado / degradado / Conectando / Reconectando / Sin conexión; clic reintenta; latencia), «N te esperan» / «N trabajando» / «Sin sesiones» / «Todo en calma», «Semana N %», ticker, «Modo Mundo»
- ConnectionBanner: sin conexión, servicio reiniciando, conectando, reconectando (intento N), actualizado, recuperado (sesiones interrumpidas), fallo persistente, modo degradado, modo seguro, servicio antiguo; Reintentar, «Reiniciar servicio» («Sí, reiniciar»), «Qué falta y qué hacer» + «Comprobar de nuevo»
- NoticeHost: toasts (danger = alert, acción opcional, descartar)
- App: título con contadores, sonido/notificación al esperar, skip-link, cajones <1100 px con scrim, Esc cierra cajón
- Diálogos en pila: projects, path, github, launcher, analysis, promptgen, rename, close, quit, macro-preview/confirm/editor, swarm, agent, worktrees, export, deny
- Vacío/carga/error por vista; modo demo; ayuda = F1 (sin pantalla de ayuda dedicada)
### Atajos por defecto (reasignables en Ajustes > Atajos)
- Sesión/nav: F2 nueva, Ctrl+W cerrar, F6/F5 pestaña, Shift+F6/F5 proyecto, Alt+P árbol, Alt+1..9, Ctrl+R renombrar, F10 salir
- Chat: F3 disposición, Ctrl+C interrumpir/copiar, Alt+Y permitir, Alt+D denegar, Shift+Tab modo, F4 reiniciar, F7 modelo, Alt+V pegar imagen, Alt+C copiar último, Ctrl+F buscar, F9 selección, RePág/AvPág, Alt+H dictado
- Vistas: F1 docs, F8 planes, F12 swarm, Alt+W worktrees, Alt+M misiones, Alt+S ajustes, Alt+T tema, Shift+F2 equipos, Ctrl+Shift+Enter enviar al equipo, Alt+RePág/AvPág panel
- Globales: Ctrl+K paleta, Esc, Ctrl+Shift+R recargar; en ProjectPicker Ctrl+G clonar y Ctrl+A añadir

## 9. Mapa por dominio
- NET: chat/conversations/docs; Tree, Tabs, ProjectPicker, PathPicker, GitHub, SessionLauncher, Rename, Composer, búsqueda, exportar, panel lateral, worktrees, Biblioteca, Mundo
- DAEMONS: Swarm, AgentInspector, FlowsBox, Orquestador, Misiones completas, subagentes en ToolRow/Mundo
- QUICKHACKS: Paleta, slash y @archivos, Macros, PromptGen, Análisis, Terminal, Ship it, dictado
- BLACKWALL: PermissionCard, PlanApprovalCard, QuestionSheet, ApprovalBand/StuckBand/PendingCard, Permisos, modo de permisos, CloseDialog/QuitDialog, StatusBar enlace, ConnectionBanner, Notices, estados de error/vacío, conflicto/riesgo de Ajustes, confirmación de Instalación
- RAM: ContextMeter, Uso, límites 5 h/semana, relevo, Compactar, ActivityBox, ajustes de relevo/contexto
- DECK: Ajustes, Apariencia, Instalación, modo Mundo, menú Modelo, disposición del chat

Piel por defecto actual: crt.
