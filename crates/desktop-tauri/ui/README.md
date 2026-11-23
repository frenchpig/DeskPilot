# UI del escritorio (Vite + Svelte 5 + TypeScript)

Interfaz de la app Tauri. Corre contra el núcleo real por IPC o, en desarrollo y Playwright, contra un servidor simulado
(`src/lib/ipc/mock.ts`) que reproduce la semántica del servicio: revisiones por entrada, `after_rev`, `delta:false`, páginas de 200,
`request_id` deduplicado y empujes por el canal.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | servidor de desarrollo (puerto 5173) con el servidor simulado; para la app real en Windows, [`scripts/desktop/dev-windows.sh`](#desarrollo-en-windows-con-recarga-en-caliente) |
| `pnpm build` / `pnpm budget` | build y comprobación de los 100 KB gzip de JS inicial |
| `pnpm test` | vitest (muelles, movimiento, pieles, contraste, keymap, stores, IPC, Markdown, resaltado) |
| `pnpm test:cov` | vitest con cobertura de `src/lib/` (umbral 90 % en líneas, ramas, funciones y sentencias) |
| `pnpm check` | `svelte-check` (usa TypeScript 6; `svelte-check` aún no soporta TS 7 sin tsgo) |
| `pnpm e2e` | Playwright (Chromium): capturas, axe, keymap completo, teclado y escalas 100/150/200 % por piel, virtualización, visor, conexión |
| `pnpm e2e:all` / `pnpm verify` | build + suite principal y de paneles / `check` + vitest + build + presupuesto + e2e |
| `node scripts/desktop/frame-probe.ts` (raíz del repo) | p95 de coste de cuadro con streaming y scroll |
| `node scripts/csp-hash.mjs [index.html]` | hash CSP del script inline anti-destello |

Cada configuración de Playwright levanta su propio `vite preview` y nunca reutiliza uno abierto: el puerto sale de `PW_PORT`
(por defecto 4173 la principal, 4176 la de paneles y 4183 la de la piel TUI) y `PW_SKIP_BUILD=1` omite la compilación si `dist/` ya
está al día. Dos suites que compilan a la vez se pisan `dist/`; ejecútalas en serie.

Las capturas de Playwright se escriben en `e2e/__screenshots__/` y **no están en git** (`.gitignore`): se regeneran con `pnpm e2e`.
Si `PLAYWRIGHT_BROWSERS_PATH` apunta a una carpeta sin la revisión de Chromium que pide Playwright, `e2e/browser.ts` busca el
navegador en `~/.cache/ms-playwright`.

## Parámetros de URL de la maqueta

`?skin=crt|tui|glass|aero&motion=full|subtle|none&view=chat|usage|docs|appearance&palette=1`
y para el servidor simulado `&stream=live|frozen|off&history=N&page=N&q=1&latency=ms&legacy=1&ipc=mock|tauri`.
Con `skin` o `motion` en la URL no se persiste la preferencia. Dentro de Tauri (`__TAURI_INTERNALS__`) se usa el cliente real salvo `?ipc=mock`.
En modo simulado, `window.__mockIpc.simulateOutage(ms)` provoca un corte del puente.

## Estructura de `src/lib`

| Carpeta | Contenido |
|---|---|
| `ipc/` | `IpcClient` tipado (`start` abre **un único** `Channel<SyncMsg>`, `call` invoca comandos), `tauri.ts`, `mock.ts`, `types.ts` |
| `stores/` | `*.svelte.ts` con `$state.raw`: `connection`, `sessions`, `chat`, `interactions`, `panels`, `missions`, `library`, `settings`, `prefs`, `palette`; `sync.ts` (aplica `SyncMsg`), `actions.ts`, `keyboard.ts`, `nav.ts` |
| `keys/` | `KeySpec` y `Keymap` (port de `src/keys.rs:57-232`), adaptador de `KeyboardEvent`, despachador, registro de comandos |
| `md/` | contrato `ast.ts`, parser de referencia `parse.ts`, `highlight.ts` (highlight.js core, lenguajes lazy, Worker), componentes `Markdown`, `CodeBlock`, `MarkdownViewer` |
| `virtual/` | `VirtualList` sobre `@tanstack/virtual-core` (ancla al fondo, prepend sin salto) |
| `motion/`, `theme/`, `dom/`, `ui/` | niveles de movimiento y muelles, registro de pieles y contraste, `IntersectionObserver`, `Skeleton` |
| `persist/` | estado de la interfaz que sobrevive a recargar (`state.ts` esquema versionado, `controller.svelte.ts` restaura antes de montar, `track.svelte.ts` guarda y se carga tras montar, `scroll.ts`), `reload.ts` (Ctrl+Shift+R) y `flush.ts` |

## Mascotas por piel

El manifiesto de cada piel fija la mascota por defecto y Apariencia ofrece al menos tres por piel (`mascot-choice.ts`):

| Piel | Figuras | Componente | Dibujo |
|---|---|---|---|
| CRT | `terminal` (default), `owl`, `cassette` | `AsciiMascot.svelte` | ASCII de `mascot.rs` |
| TUI | `robot` (default), `owl`, `cassette` | `AsciiMascot.svelte` | ASCII de `mascot.rs` |
| Neo Wiwo (`glass`) | `orb` (default), `prism`, `lens` | `GlassMascot.svelte` | Thinking Orb (misma mascota, tres presencias) |
| Aero | `drop` (default), `monitor`, `clip` | `AeroMascot` / `MonitorMascot` / `ClipMascot` | SVG original |

- Estados (`mascot.ts::mascotState`): inactiva, trabajando, esperando, terminada, error y detenida. El estado de una sesión es único
  (`features/shell/phase.ts`: con un permiso o una pregunta pendientes se muestra «esperando» en cabecera, pestaña, `StatusMark`, mascota y panel).
- Poses: la herramienta en curso (`features/chat/activity.ts`, `POSE_OF_TOOL`) da buscar, editar, terminal, delegar, web o pensar. Se ven al pie
  del árbol (`.tree__foot`, solo las figuras que narran la herramienta) y en `WorkingRow`, el último «mensaje» del chat mientras el turno está en curso. El panel lateral ya no tiene caja del agente: el estado y el pensamiento en curso van en la barra del agente. Tamaños `md`/`sm`/`xs` del pie del árbol según el alto de la ventana (`foot-mascot.ts`) y `xs` en el chat (el ASCII pasa a una línea).
- Movimiento: solo transform y opacity (lo vigila `motion-lint`). Las SVG se animan únicamente con movimiento completo, ventana activa y uso reciente
  (`mascot-run.svelte.ts`); las ASCII alternan fotogramas con `steps()` y, sin movimiento, muestran solo el primero. Apariencia enseña los estados y poses de la piel activa.

## Desarrollo en Windows con recarga en caliente

La app corre en Windows (WebView2) y se compila desde WSL, así que el ciclo normal (compilar el instalador, ~14 min en frío) es lento
para iterar en la UI. El modo dev carga la UI desde Vite (en WSL) dentro de un exe aparte y la actualiza en caliente:

```
scripts/desktop/dev-windows.sh            # Vite + exe dev + lanzarlo; Ctrl+C lo detiene todo
scripts/desktop/dev-windows.sh --cdp      # además abre el depurador remoto de WebView2 (127.0.0.1:9222 en Windows)
```

El script (1) arranca Vite (`--host 127.0.0.1`, puerto 5173 fijo, el mismo de `devUrl` y `devCsp`) si no corre ya, (2) compila el exe
con `cargo xwin build` (perfil `dev`, incremental; la primera vez ~5 min, después segundos y solo si cambió el Rust), (3) lo copia a
`C:\Users\auspo\Desktop\agent-desktop\agent-team-desktop-dev.exe` (`AT_DEV_DEST` lo cambia) y lo lanza, y (4) se queda en primer plano con Vite.
Si el exe en ejecución es idéntico al compilado no se reinicia: lo único que se mueve es la UI. Opciones: `--keep-exe`, `--no-build`, `--no-launch`.

- **Configuración.** `src-tauri/tauri.dev.conf.json` se aplica con `TAURI_CONFIG` (el exe se compila con `cargo xwin build` directo, sin la CLI de Tauri). Cambia el
  identificador a `me.wiwo.agent-team-desktop.dev` (otra carpeta de datos y de WebView2, otra instancia única: convive con el exe de
  producción) y desactiva `freezePrototype`. Sin la característica `custom-protocol` de Tauri el exe carga `build.devUrl` y usa `app.security.devCsp`
  (`unsafe-inline` y `ws://localhost:5173` para el cliente de Vite); el CSP de producción no cambia. El script copia `desktop.json` de producción a la carpeta del exe dev si falta.
- **Red.** Windows alcanza `localhost` de WSL2 por el reenvío de puertos (probado con WSL2 en modo NAT y Vite ligado a 127.0.0.1). El script comprueba
  `http://localhost:5173` desde Windows antes de lanzar; si `localhostForwarding` está desactivado en `.wslconfig` falla con ese motivo.
- **Qué recarga cada cambio.** Un `.svelte` o un CSS se aplican por HMR sin recargar la página ni tocar el puente (los stores no se reevalúan, así
  que conservan todo el estado; el borrador del compositor sobrevive porque se guarda al desmontar). Editar un store (`*.svelte.ts`), un módulo del que
  depende `main.ts` o `index.html` hace que Vite recargue la página entera: no hay frontera de HMR por encima de los stores, y reutilizar instancias viejas
  con clases nuevas dejaría métodos obsoletos. En ese caso el estado vuelve desde `localStorage` (siguiente sección) y el núcleo cierra el canal antiguo
  al empezar la página nueva (`on_page_load`) y lo reabre con `sync_start`.
- **Inspeccionar el webview.** Con `--cdp`, `scripts/desktop/cdp-eval.sh '<js>'` evalúa una expresión en la ventana de Windows (el cliente CDP corre en PowerShell:
  WSL2 en NAT no alcanza el puerto de depuración de Windows). Sirve para comprobar el HMR o el estado sin tocar la ventana.
- **Qué cambia en Rust.** Tocar `src-tauri` exige reiniciar el exe dev: el script lo detecta (el binario difiere), lo cierra, lo copia y lo relanza.

## Recargar sin perder progreso

`Ctrl+Shift+R` o el comando de la paleta «Recargar interfaz» (`features/reload/commands.ts`) recargan **solo el webview**: el lado Rust, el
puente y el servicio siguen vivos. Se escribe lo pendiente (`flushAll`), se cierra el canal (`sync_stop`) y se recarga; la página nueva llama a
`sync_start`, que sustituye a cualquier canal anterior y vuelve a empujar el estado completo (estado del enlace, lista de sesiones y el snapshot de la sesión visible).
Funciona igual en el exe de producción. `Ctrl+Shift+R` se instala antes que el teclado de la app y corta la propagación (el mapa ignora `Shift` en `Ctrl+R`, renombrar).

Qué se restaura y dónde vive:

| Estado | Clave de `localStorage` | Notas |
|---|---|---|
| Vista activa, panel lateral y árbol, pestañas abiertas (con su orden) y sesión visible, ancla de scroll por sesión | `atc.ui` | Sobre `{ v, data }` con `UI_STATE_VERSION`; `?view=` explícito manda sobre la vista guardada |
| Borradores del compositor por sesión | `atc.drafts` | `Composer` registra un vaciado (`onFlush`) para no perder lo que el antirrebote de 400 ms aún no guardó |
| Piel y movimiento | `atc.prefs` | Ya los aplicaba el script anti-destello |

`atc.ui` se valida campo a campo (`parseUiState`): JSON corrupto, vacío o de otra versión del esquema se descartan por completo (arranca con los valores por defecto) y un
campo con forma inválida se omite sin invalidar los demás. Las pestañas guardadas se aplican con la primera lista de sesiones (`SessionsStore.restore`) y se descartan
las que ya no existen; mientras esa lista no llega se conservan las guardadas en vez de pisarlas con una lista vacía. El scroll se guarda como ancla (secuencia del primer
mensaje visible y desplazamiento, o «al fondo»), no como píxeles, porque la lista está virtualizada; se restaura una vez por sesión y carga con lo ya descargado (no pide historia anterior).
Al subir el esquema (`UI_STATE_VERSION`) los datos antiguos se descartan; no hay migraciones.

`lib/persist` es una excepción a «`lib/` está congelado»: es infraestructura transversal y las features solo se enganchan con `onFlush`.

## Contrato IPC (Fase 3 ↔ UI)

Mientras no existan los tipos generados con `ts-rs` en `src/lib/ipc/gen/`, los provisionales están en `src/lib/ipc/types.ts`
(`SyncMsg`, `SnapshotDelta`, `IpcCommands`...); cuando aparezcan se reexportan desde ahí.

- Un solo canal: `invoke('sync_start', { channel })` con un `Channel<SyncMsg>`; `invoke('sync_stop')` lo cierra.
- `SyncMsg` usa etiqueta adyacente, igual que `protocol`: `{ type, data }` con `status | sessions | delta | panels | missions | resync`.
- `delta` lleva la respuesta de `sessions_snapshot` (`snapshot_delta` de `src/shared_sessions.rs`): `delta`, `history_rev`, `history_epoch`,
  `history_instance`, `history`, `interactions`, `streaming`, `thinking`, `panels_rev` y `panels` (solo si cambió).
- La UI fusiona por `sequence`: `delta:true` con la misma `history_instance` y `history_epoch` inserta o reemplaza; `delta:false`, otra instancia
  o un `/clear` reemplazan la copia. Una revisión menor que la conocida se ignora. Tope de 10 000 entradas por sesión y LRU de 8 sesiones.
- **El núcleo es la única fuente de la sesión visible.** La UI no pide `sessions_snapshot` para seguirla (ni al cambiar de sesión ni tras un
  corte ni con un servicio antiguo, donde sondea el núcleo): una respuesta propia desordenada con un empuje pisaría entradas ya recibidas.
  `set_visible_session` le dice qué sesión seguir. Un delta sin copia local, o un completo sin solape, hace que la UI pida `sync_reset_follow`
  (el núcleo reinicia el seguimiento y empuja un completo; con backoff de 1 s a 30 s si falla). El chat ignora completos con revisión menor y
  solo conserva las páginas anteriores si el completo se solapa con la copia.
- `resync` (por sesión, p. ej. servicio reiniciado): la UI olvida la copia de esa sesión y espera el completo que empuja el núcleo.
- Comandos: `set_visible_session`, `sync_reset_follow`, `sessions_snapshot` (lo usan las bibliotecas, p. ej. leer un plan; no la sincronización), `sessions_history`, `session_command` (con `request_id`), `settings_get`,
  `plans_list/read`, `docs_list/read`, `usage_get`, `mission_board`. Los errores llegan como `{ code, message }`.
- Servicio sin `snapshot_delta_v1`: el núcleo sondea la sesión visible con snapshot completo (reposo degradado) y la UI muestra un aviso informativo.

## Contrato del AST de Markdown (Fase 3 ↔ UI)

Definido y documentado en `src/lib/md/ast.ts` (`MD_AST_VERSION = 1`). El núcleo convierte con `pulldown-cmark` (caché LRU) y envía
`Block[]` como JSON; la UI nunca recibe HTML ni usa `{@html}`. Puntos clave para quien lo emite:

- Bloques: `p`, `h` (1-6), `code` (`lang`, `text`, `closed?`), `list` (`ordered`, `start?`, `items: { c, task?, sub? }`), `table`, `quote`, `hr`.
- En línea: `text`, `code`, `strong`, `em`, `del`, `link` (`href`, `title?`), `img` (`alt`, `src`; la UI solo muestra `alt`), `br`.
- HTML crudo y saltos suaves se emiten como `text`; los enlaces con esquema no permitido, como `text` (la UI lo vuelve a comprobar con `isSafeHref`).
- Mientras llega por streaming, un bloque de código sin cerrar lleva `closed:false` y no se resalta.
- `setMarkdownProvider(fn)` (`md/provider.ts`) conecta el AST del núcleo; hasta entonces rige el parser local de `parse.ts`, que es la referencia ejecutable.

## Teclado y comandos

- `KeysCfg` y los valores por defecto replican `src/config.rs`; `KeySpec`/`Keymap` replican `src/keys.rs` y sus tests (`keys.test.ts`).
- La app cancela `preventDefault` de **F1, F5, F7, F12, Ctrl+F, Ctrl+R y Ctrl+W** aunque no tengan comando (WebView2 se los quedaría);
  el núcleo debe crear la ventana con `browser_accelerator_keys=false`.
- Cada `src/features/<carpeta>/commands.ts` exporta `commands()`; `lib/keys/registry.ts` los reúne con
  `import.meta.glob('/src/features/*/commands.ts')` para la paleta (Ctrl+K) y para el despachador. Un comando con `key` responde al atajo
  configurado. Los comandos cuya pantalla llega en otras fases avisan en la barra de estado.

## CSP: script inline anti-destello

`index.html` aplica piel y movimiento guardados con un script inline antes del primer pintado. Para una CSP estricta en `tauri.conf.json`
(`app.security.csp`) permite exactamente ese script por hash:

```
script-src 'self' 'sha256-BVpl4apfn7NA8e3hk+A4Perf0SBHOUUXgu2mKlEFzYI='
```

El hash es el de `dist/index.html` (Vite no toca el script) y coincide con el de origen. Si se edita el script, ejecuta
`node scripts/csp-hash.mjs dist/index.html` y actualiza esta línea (un test de vitest falla si el README queda desfasado).
Tauri también añade por sí mismo el hash de los scripts inline en producción; el que figura aquí es la referencia explícita.
Los estilos usan `style-src 'self' 'unsafe-inline'` solo si se mantienen los atributos `style` de Svelte (`style:--p`, `style:width`).

## Reglas

- Solo se animan `transform` y `opacity` (lo vigila `motion-lint.test.ts`).
- Los estilos de componentes van dentro de `@layer components`; las pieles solo tocan tokens y la capa `skin`.
- Las lecturas y escrituras de stores dentro de un `$effect` se envuelven en `untrack` cuando el efecto solo debe reaccionar a una señal.
- `lib/` está congelado para las fases de paridad: las features lo consumen, no lo modifican.

## Shell: vistas, diálogos y puntos de extensión (Fase 5)

El shell (`features/shell`) es dueño de `App.svelte`: árbol, pestañas, barra de estado, diálogos y registro de vistas. Las demás
features se enganchan **sin editarlo**, con convenciones que descubre `import.meta.glob`:

| Archivo | Exporta | Para qué |
|---|---|---|
| `features/<x>/views.ts` | `views`: lista (o función que la devuelve) de `ViewDef` / `ViewEntry` | Vista central y entrada de navegación |
| `features/<x>/mock.ts` | `mockHandlers(): Record<comando, (args, ctx, next) => resultado>` | Atender comandos con el servidor simulado (solo en modo mock; carga diferida) |
| `features/<x>/tap.ts` | `tap: { message?(msg), result?(cmd, args, resultado) }` | Observar cada `SyncMsg` y cada resultado de llamada (p. ej. los `panels` sin procesar) |
| `features/<x>/tree.svelte.ts` | `projectMissions: { load(), forProject(path) → TreeMission[] }` | Elementos que se muestran bajo cada proyecto del árbol |

**Vistas.** `ViewDef` = `{ id, title, icon?, order?, component | load, side? | sideLoad?, nav?, command? }`. También se acepta la forma
abreviada `ViewEntry` = `{ id, label, key?, icon?, component }` (`label` pasa a `title`; `key` es informativo: el atajo lo declara el `commands.ts`)
y `{ id, title, component }`. Reglas: `id` en minúsculas (`[a-z][a-z0-9-]*`); exactamente uno de `component` o `load` (`load: () => import('./X.svelte')` mantiene
la vista fuera del JS inicial); una feature **sustituye** a la vista de serie con el mismo `id` (la definición entera, también `order`); dos features con el mismo `id`
es un error. Se ordenan por `order` (por defecto 100) y luego por `id`. `nav: false` la oculta de la navegación (`startup` lo está por defecto); `command: false`
evita el comando `view.<id>` de la paleta (si no, se genera «Ir a <título>»). `side`/`sideLoad` es la columna lateral que acompaña a la vista (el chat monta
`features/panels/SidePanel.svelte`, que trae sus propios diálogos). `navigate(id)` (en `features/shell/registry.ts`) cambia de vista con la transición del nivel de movimiento.
Las vistas de serie de uso, docs y apariencia se enlazan por glob: si el archivo ya no está, la feature dueña aporta la suya.

**Servidor simulado.** `mockHandlers` forma una cadena por comando (orden de rutas): cada manejador resuelve o llama a `next()`. `ctx.base.call` salta las extensiones
y `ctx.emit(msg)` empuja por el canal. `composeIpc` (en `main.ts`) modifica el cliente en el sitio, así que `instanceof MockIpc` y `window.__mockIpc` siguen valiendo.

**Diálogos.** `features/shell/dialogs.svelte.ts`: `dialogs.open(id, props)`, `push`, `pop`, `replace`, `close` (proyectos, carpeta, GitHub, lanzador, renombrar,
cerrar, salir). Con un `<dialog>` modal abierto el teclado global no ejecuta atajos (sí cancela los reservados del navegador) y el foco vuelve a su origen al cerrar el flujo.
F10 (`quit`) lo declara `settings/commands.ts` (comando `app.quit`) y ejecuta `dialogs.open('quit')`. `View` es `string`: el registro valida los ids.

**Capas CSS.** `index.html` declara el orden `@layer reset, tokens, base, components, skin, effects` antes de cualquier hoja. Sin eso, el CSS de una vista cargada bajo
demanda llegaba antes que `main.css`, `components` quedaba por debajo de `reset` y reglas como `margin: 0 auto` perdían.

**Chat.** `features/chat/tap.ts` guarda en `extras` (cola, comandos `/`, catálogo de modelos, modos de permisos) lo que el servicio manda dentro de `panels` y `toPanels` descarta.
`@` pide `session_panel{file_index}`; los adjuntos suben por `ipc.uploadBytes(name, bytes)` (cuerpo binario crudo a `attachment_add_bytes`; pegar, elegir, arrastrar en navegador) o `attachment_add_path` (arrastrar en la app: `onDragDropEvent`).
`session_panel` responde `{ content, items? }`: `content` es el texto/JSON del panel y `items` (con `panel_items_v1`) la lista estructurada de worktrees y flujos, que se usa en lugar de interpretar el texto de `disk.ts`.
Exportar usa `saveExport`: en la app, el comando `export_save` abre el diálogo nativo de guardado y escribe solo en la ruta elegida (sin capability de `fs`); en el navegador descarga un `.md`.
El catálogo de modelos sale de `models_list` (`features/shell/models.svelte.ts`, TTL de 60 s) y se une a `available_models` de los paneles en el menú del modelo, F7 y el lanzador; sin `models_v1` vale lo anterior.
Los paneles con `panel_data_v2` traen marcas absolutas (`started_at_ms`, `ended_at_ms`, `at_ms`) y la UI calcula la edad con `Date.now()` (un tick de 1 s solo mientras la caja es visible); sin ellas conserva el cálculo antiguo.
`mission_board` con `task_blocker_v1` trae `blocked_by` por tarea (dependencia o carpeta), que muestran `StuckBand` y `TaskChip`. `Ctrl+C` copia si hay texto seleccionado y, si no, interrumpe (como la TUI).
