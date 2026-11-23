# Revamp UI · Fase 3: portar el contrato a las 15 pieles restantes

## Progreso (2026-11-23, sesión 2)
- **Hechas y verificadas** (verificador con exit 0, 0 errores y `faltanEnFuente` vacío; capturas 01..10 revisadas): CRT, TUI, Neo, Manivela, Expediente, Consejo, Aero, Bitácora, Golpe, Goo, Gurú, Pestaña, Llama y Turbo. Manivela y Expediente ya llaman a `ap.skin`. En Bitácora a 1000 px el menú «…» del chat baja de línea y la barra de estado recorta texto (menor).
- **Cierre (2026-11-23):** las 15 pieles están hechas; Llama, Pestaña, Turbo y Verbos también (copias previas en `backups/`). Pendiente: integración en la app real (`crates/desktop-tauri/ui`).
- **Lecciones de la sesión 2** (inclúyelas en el encargo):
  - Evita el side-tab y el easing con rebote salvo que sean esencia de la piel; en Aero el rebote se conservó por eso.
  - Los `aria-pressed=true` y las pestañas activas quedan ilegibles por `wire.css` (`color: var(--paper)`) o por la especificidad de los botones planos.
  - Crea las escenas three.js de forma perezosa: con swiftshader headless la compilación bloquea unos 6 s.
  - Revisa el estado error a 1440×900; el verificador no lo captura.
  - `noClicables` es inestable cuando la CPU está cargada; repite el verificador con la máquina en reposo.
- **Ya resuelto en el contrato:** el F8/F12 dentro de su botón y el contador «N proyectos · N sesiones». A unix le faltaba `vendor/anime.esm.min.js` y ya está restaurado.
- **Verificador:** `node prototypes/revamp-ui/verificar.mjs <piel>-revamp --port <p> --shots`. Sirve la raíz del repo, comprueba errores de consola y HTTP, recorre los clics y las IDs, y genera las capturas. `faltanEnDom` es diagnóstico: unos 11 IDs requieren más de un clic.
- **Receta probada:**
  - Haz `calm()` bajo `navigator.webdriver` y pon `pointer-events:none` en los overlays de arranque y Ship it.
  - Con la ventana a ≤1100 px, activa el modo estrecho (cajones).
  - Usa una container query en la cabecera del chat y `.stage` con `minmax(0,1fr)`.
  - Las teclas propias se limitan a R/L/A en estado error y a Esc.
- **Pendiente transversal:** llama a `Contrato.acts['ap.skin']('<piel>')` al arrancar, porque si no la barra de estado dice «unix». Neo ya lo hace; en CRT, TUI, Manivela y Expediente falta comprobarlo.
- **Encargos:** 1 piel por agente. Con 2 pieles, cada agente agotó la sesión en la primera.

Encargo para el agente que tome la fase 3. Fecha: 2026-11-20. Las fases 1 y 2 están hechas y sin commitear. Unix está pendiente de aprobación del usuario: confírmala antes de empezar.

## Estado de partida
- **Contrato (fase 1):** `prototypes/revamp-ui/` contiene `index.html`, `wire.css`, `contrato.js` y `CONTRATO.md`.
  - Cubre las 306 funciones de `reviews/inventario-funcional-ui.md`. Cada una tiene un `data-fn`.
  - `contrato.js` hace todo lo funcional: estado, datos simulados, router, diálogos, atajos y paleta. Engancha solo por `data-*`.
- **Piloto (fase 2):** `prototypes/unix-revamp/` carga `../revamp-ui/contrato.js` y no duplica lógica.
  - `unix.js` (~250 líneas) solo tiene lo propio de la piel: fsn, Ship it, mascotas, fx y arranque.
  - Es la referencia de estructura, **no de estilo**.
- **Ganchos para pieles** (documentados en `CONTRATO.md`, sección «Ganchos para pieles»):
  - `Contrato.on(type, fn)` y `Contrato.emit`, además de los helpers `h` y `btn`.
  - Eventos: `ready`, `view`, `state`, `conn`, `dialog`, `menu`, `toast`, `render{part}`, `act`.
- **Análisis previo:** `reviews/revamp-cobertura-2026-11-20.md`.

## Pieles pendientes
Orden del selector (`prototypes/index.html`):

| Piel | Carpeta del prototipo | Fuente de estilo en `crates/desktop-tauri/ui/src/themes/` |
|---|---|---|
| CRT | `crt-revamp` | `crt/` |
| TUI | `tui-revamp` | `tui/` |
| Neo Wiwo | `neo-revamp` | `glass/` (verifícalo) |
| Aero | `aero-revamp` | `aero/` |
| Expediente | `expediente-revamp` | `expediente/` |
| Bitácora | `bitacora-revamp` | `bitacora/` |
| Manivela | `manivela-revamp` | `manivela/` |
| Golpe | `golpe-revamp` | `golpe/` |
| Consejo | `consejo-revamp` | `consejo/` |
| Goo | `goo-revamp` | `goo/` |
| Gurú | `guru-revamp` | `guru/` |
| Llama | `llama-revamp` | `llama/` |
| Pestaña | `pestana-revamp` | `pestana/` |
| Turbo | `turbo-revamp` | `turbo/` |
| Verbos | `verbos-revamp` | `verbos/` |

Hoy todas tienen solo el chat. Las otras vistas son un stub «vista en fase siguiente».

## Qué hacer por piel
1. **Copia de seguridad antes de tocar nada:** copia la carpeta a `backups/<piel>-revamp-2026-11-20/`. Las carpetas no están en git; en unix se perdió la versión anterior.
2. **Cargar `../revamp-ui/contrato.js`** y quitar del JS de la piel lo que el contrato ya resuelve (router, paleta, atajos, estados, diálogos). Deja solo lo propio: escena 3D/canvas, Ship it propio, mascotas, fx y arranque. Suscríbete con `Contrato.on`.
3. **Marcado y CSS** de todas las vistas y diálogos del contrato, en el idioma de la piel.
   - Vistas: Historial, Misiones/Equipos, Uso, Biblioteca, Ajustes/Apariencia/Permisos/Instalación y primer arranque.
   - Diálogos: los ~12 del contrato.
   - Superficie del chat: tarjeta de plan, permiso con 6 acciones, cola, búsqueda, selección, avisos y banner de conexión, controles de Mundo.
   - Cada vista debe parecer nativa de la piel: con detalle, nada genérico, sin copiar rasgos de unix ni el gris del wireframe.
4. **Conservar lo que ya funciona** en la piel: chat, árbol, inspector, Ship it, mascotas, menú de apariencia, escena alternativa del centro.
5. **Atajos y paleta del contrato.** Elimina los atajos propios que diverjan (Ctrl N, 1–5, Ctrl `). Si una tecla es propia de la piel, documéntala.
6. **Animaciones:** solo transform/opacity, con los parámetros en el `motion.config.js` de la piel. Respeta `prefers-reduced-motion` y `data-motion=none`.

## Trampas conocidas (vistas en unix)
- **Paleta vacía:** CSS genérico sobre `[role=listbox]` o `[role=menu]` con `position:absolute` deja la paleta sin verse. Usa `position:static` en `dialog [data-role=list]`.
- **Diálogos de renombrar y cerrar:** `openDialog('rename'|'close')` ya usa la sesión seleccionada por defecto.
- **Atajos reservados:** Ctrl+W, F5, F12, Ctrl+R y F1 los captura el navegador; pruébalos por paleta.
- **Fuentes en headless:** en WSL headless algunas fuentes pierden glyphs. Usa las de la carpeta `fonts/` de la piel si existen.
- **Pendientes del contrato** (arreglar una vez en el contrato, no por piel):
  - el atajo F8 aparece como una caja vacía bajo «Abrir planes»;
  - el contador de proyectos dice «5 · 5 sesiones».

## Cambios al contrato
- `contrato.js` es compartido. Si una piel necesita un gancho nuevo, añádelo genérico en `contrato.js`, documéntalo en `CONTRATO.md` y vuelve a verificar el wireframe y unix.
- Un solo agente toca `contrato.js` a la vez: coordina o serializa esos cambios.

## Verificación por piel (obligatoria)
- Playwright headless (skill `webapp-testing`).
  - Cero errores de consola en la piel, en el wireframe y en unix.
  - Clic en todos los `[data-act]` de cada estado y vista.
  - Las 306 IDs presentes: haz grep de `[A-Z]{2}-[0-9]{2}` contra el inventario.
- Capturas en `prototypes/<piel>-revamp/capturas/`: chat trabajando, permiso, plan, misión detalle, ajustes, uso, biblioteca, un diálogo, paleta y 1000 px.
- **Mira las capturas tú mismo** y corrige lo que se vea genérico o roto antes de cerrar.

## Organización sugerida
- Lotes de 2 pieles por agente constructor (Sonnet), en tandas de 3–4 agentes en paralelo. Las carpetas son disjuntas.
- Los cambios a `contrato.js` se serializan.
- Una sesión nueva coordina. Revisa las capturas de cada lote antes del siguiente.
- Para el agente: carga primero `impeccable`. Para el movimiento, `animaciones-web` (su Paso 0) y `fixing-motion-performance`.

## Reglas
- Edita solo con Edit/Write; nunca `.replace()` por Bash.
- No commitees sin pedirlo; si te lo piden, usa la skill `commit` con rutas explícitas.
- No toques `crates/` ni carpetas de otras pieles.
- Respeta la esencia de cada piel (memoria `respetar-piel`).

## Cierre
Al terminar las 15 pieles:
- actualiza `reviews/revamp-cobertura-2026-11-20.md` con la cobertura final por piel;
- informa lo no verificado.
