# Contrato funcional del revamp UI (fase 1)

Wireframe neutro de DeskPilot con las 306 funciones de `reviews/inventario-funcional-ui.md`. Una piel reutiliza `contrato.js` sin cambios y solo aporta marcado y estilo.

Archivos: `index.html` (marcado + barra de control del prototipo), `wire.css` (estilo neutro, sustituible), `contrato.js` (estado, datos simulados, router, diálogos, atajos, paleta, acciones). Capturas en `capturas/`. Abrir `index.html` directamente (sin servidor).

## Reglas de enganche

`contrato.js` nunca selecciona por clase visual. Solo usa estos atributos:

| Atributo | Significado |
|---|---|
| `data-act="x.y"` + `data-arg` | Acción: delegación de clic a `Contrato.acts['x.y'](arg, el)`. Todo `data-act` tiene handler (verificado). |
| `data-oninput` / `data-onchange` | Igual para `input` / `change` (recibe valor o `checked`). |
| `data-fn="SH-01 CT-14"` | ID(s) del inventario que cubre el elemento (auditable con `querySelectorAll('[data-fn]')`). |
| `data-state="trabajando permiso"` | Visible solo en esos estados de sesión; el JS pone `hidden`. |
| `data-region` | `conn`, `rail`, `tree`, `center`, `side`, `status`, `notices`. |
| `data-view` / `data-sub` | Vista del centro (`chat conv mis uso bib ajustes apariencia permisos instalacion firstrun mundo`) y subvista (misiones: `overview detail form teams team-edit`). |
| `data-dialog` | `<dialog>` nativo: `launcher projects path github rename close quit analysis deny export worktrees swarm subagent confirm palette`. |
| `data-menu` | Menú desplegable (`model mode more attach`), abierto por `data-act="menu.toggle" data-arg="<menu>"`. |
| `data-tabgroup` / `data-tab` / `data-panel` | Pestañas (rol `tablist`, `aria-selected`, flechas). |
| `data-slot`, `data-bind` | Contenedor que el JS rellena / texto enlazado (`title`, `subtitle`, `statechip`, `model`…). |
| `data-confirm` `data-body` `data-ok` `data-variant` | Acción con confirmación previa (diálogo `confirm`). |
| `data-relay` / `data-mark="relay"` | Relevo automático de sesión: `toast[data-relay="armed"]` (aviso con «Cancelar relevo», `data-fn="RL-02"`), `tab`/`sess-item` con `data-relay="from\|to"` (la relevada / la que continúa, etiqueta «↻ nombre») y la marca `[data-mark="relay"]` sobre el medidor de contexto. |
| `data-role` | Vocabulario visual (la piel decide su aspecto): `row chip card seg tabs banner toolbar list grid meter kv table empty band lane taskchip tower box field actions menuwrap feed col msg-user msg-agent tool perm plan sheet queue swarm ship composer completion dropzone strip searchbar selbar recent head title ctx dock-term pin…`. |

Estado global en `#app` (lo escribe `setA`): `data-st` (trabajando, permiso, plan, pregunta, vacio, error, terminada, desconectado), `data-view`, `data-mode` (ligero, mundo), `data-layout` (marcos, zen, original), `data-tree`, `data-side`, `data-term`, `data-tabs`, `data-narrow`, `data-conn` (ok, down, old), `data-drawer`, `data-size`, `data-select`.

API pública: `window.Contrato = { S, acts, dialogs, views, commands, go(view, sub), openDialog(name, ctx), closeDialog, setSt, setConn, toast, applyState, runCommand, emit, on, h, btn }`.

## Ganchos para pieles (eventos)

`contrato.js` emite `CustomEvent` en `#app` (con `bubbles`), nombre `contrato:<tipo>`; el `detail` es el que sigue. Solo notifican: una piel los usa para animar, sonar o pintar extras sin tocar la lógica. Atajo: `Contrato.on(tipo, (detail, ev) => …)`; también `Contrato.emit`, `Contrato.h` y `Contrato.btn`.

| Tipo | detail | Cuándo |
|---|---|---|
| `ready` | `{}` | tras el `init()` |
| `view` | `{view, sub}` | `go()` (cambio de vista del centro) |
| `state` | `{st, conn}` | `applyState()` (cambio de estado de sesión, selección, renombrado…) |
| `conn` | `{conn}` | `setConn()` |
| `dialog` | `{name, open, dlg}` | al abrir (`open:true`) y al cerrar (`open:false`) un `<dialog>` |
| `menu` | `{name, open, el}` | `menu.toggle` |
| `toast` | `{msg, el, tone}` | aviso nuevo |
| `render` | `{part}` | tras repintar `tree tabs header feed questions queue swarm ship side conv mis-rows mis-detail teams bib perms inst palette worktrees` |
| `act` | `{act, arg, el}` | tras ejecutar cualquier `data-act` |

`openDialog('rename'\|'close', {})` sin id usa la sesión seleccionada.

## Qué debe proveer una piel

1. Las regiones con sus `data-region` y el `#app` con los `data-*` de estado.
2. Estilo para `[hidden]` (`display:none`) y para cada `data-role`/atributo de la tabla anterior; los elementos `<dialog>` los genera el JS dentro de `document.body` (cuerpo en `[data-role="dialog-body"]`).
3. Un contenedor `<section data-view="…">` por vista (vacío; el JS lo rellena con `views[x]`), y `[data-region="notices"]` para toasts.
4. Foco visible; el JS ya gestiona foco en diálogos (showModal), Esc, restauración de foco, `aria-expanded`, roles de menú/tab/option.
5. Para extender: `views.nueva = (el) => {…}`, `dialogs.nuevo = { title, build(body), open(dlg, ctx) }`, `commands` vía `C(id, etiqueta, acto, arg, { fn, keys, when, chat })` (fuente única de paleta y atajos).

## Mapa de funciones a elementos

| Grupo | Dónde vive | Acciones principales |
|---|---|---|
| SH 01-29 | rail, árbol, barra de estado, paleta, lanzador | `view.go`, `tree.toggle`, `palette.open`, `launcher.open`, `dialog.open`; SH-01/14/18-23/25-27 con atajo y fila de paleta (sin botón fijo) |
| SE 01-13 | pestañas recientes y árbol (Te esperan, Proyectos, Misiones, Archivadas) | `session.select/rename/close/hide`, `project.pick/fold`, `project.rename/remove` |
| CH 01-11 | cabecera del chat y menú `more` | `chat.set-model/mode/collab`, `chat.interrupt/restart/compact/export/layout`, `search.open`, `select.toggle` |
| CT 01-33 | feed: mensajes, herramientas, pensamiento, error, tarjeta de permiso, aprobación de plan, hoja de preguntas, búsqueda, selección | `perm.*` (6 acciones), `plan.approve/changes/reject`, `q.*`, `deny.send`, `msg.copy`, `tool.toggle` |
| CO 01-17 | composer: textarea, `+` adjuntar, `@`, `/`, terminal, Ship it | `composer.send/queue/fill`, `comp.pick`, `attach.add/paste/remove`, `ship.go/hide`, `term.toggle` |
| BT 01-13 | docks: cola, terminal, swarm | `queue.pause/resume/edit/move/discard`, `term.*`, `swarm.fold/history`, `sub.inspect/remove` |
| PA 01-25 | inspector (Ahora, Trabajo, Registro) + diálogos worktrees y swarm | `panel.toggle/tab/retry`, `box.toggle`, `worktrees.open/reread/clean`, `swarm.round(s)` |
| MI 01-40, EQ 01-09 | vista Misiones (resumen, detalle con carriles, formulario, equipos, editor) | `mission.*`, `task.*`, `art.*`, `report.*`, `pending.*`, `team.*` |
| BI 01-14 | vista Biblioteca (Docs, Planes, Grafo) | `bib.*`, `doc.open`, `plan.open/implement/ask/send`, `graph.*` |
| CV 01-06 | vista Historial | `conv.q/status/msgs/open/rename/close` |
| US 01-02 | vista Uso | `view.go`, selector de agente |
| AJ 01-10, AP 01-10, PE 01-07, AR 01-07 | vistas Ajustes, Apariencia, Permisos, Instalación, Primer arranque (control «Vista») | `cfg.*`, `ap.*`, `pe.*` (reglas amplias piden doble confirmación), `inst.*`, `firstrun.*` |
| MU 01-14 | vista Mundo (barra, cámara, torres, panel) | `world.*`, `go('chat')` |
| DI 01-27, AN 01-09 | diálogos | `dialog.open/close`, `launcher.*`, `projects.*`, `path.*`, `github.*`, `rename.save`, `close.type/do` (eliminar definitivamente exige escribir el nombre), `app.quit-now`, `analysis.*` |
| PL 01-04, AV 01-06 | paleta; banner de conexión y toasts | `pal.*`, `conn.retry/recheck`, `notice.undo/dismiss` |

El inventario por ID está en cada `data-fn` del DOM (o de las filas generadas); para listarlos: `[...document.querySelectorAll('[data-fn]')].flatMap(e => e.dataset.fn.split(' '))` (tras abrir vistas, diálogos y estados).

## Atajos (reales) y paleta

Ctrl+K paleta · F1 Biblioteca/Docs · F2 nueva sesión · F3 disposición · F4 reiniciar y retomar · F5/F6 pestaña ant./sig. · Shift+F5/F6 proyecto · F7 modelo · F8 planes · F9 selección · F10 salir · F12 historial swarm · Ctrl+W cerrar pestaña · Ctrl+R renombrar · Ctrl+F buscar · Ctrl+C interrumpir (sin selección) · Alt+P árbol · Alt+M misiones · Alt+S ajustes · Alt+T apariencia · Alt+W worktrees · Alt+1..9 pestaña N · Alt+C copiar última · Alt+V pegar imagen · Alt+Y/Alt+D permitir/denegar · Alt+PgUp/PgDn pestaña del panel · Shift+Tab modo de permisos · Shift+F2 menú de equipos · Ctrl+Shift+Enter enviar al equipo · Enter/Shift+Enter/Ctrl+J/↑ en el composer. Teclas simples con tarjeta visible: permiso Y S A N D E; plan E M D N. Todas aparecen en la paleta y en Ajustes > Atajos (`commands`).

En un navegador Ctrl+W, F5, F12, Ctrl+R y F1 los reserva el navegador; en la app real los captura el shell. Para probar en el prototipo, usar la paleta.

## Barra de control del prototipo (no forma parte de la app)

Estado (8), Conexión (OK / Caída / Servicio antiguo), Vista (Normal / Primer arranque / Mundo), Sesiones, Inspector, Terminal, Recientes, Ancho (1440 / 1000), Notas (pines numerados). Con Notas activas se ven los pines 1-9 sobre la vista de chat.
