# Mejoras: desktop shell (árbol, chat, panel, layout) — 2026-10-26

**Alcance**: `../agent-team-claude-wt-desktop-parity/crates/desktop/` · **Lentes**: visual-ux, funcional, estructural, accesibilidad, funcional a-prueba-de-tontos (sustituyen rendimiento y seguridad-calidad) · **Hallazgos**: 38 (20 altos · 18 medios · 0 bajos)

## Resumen
El shell de tres columnas existe, pero un novato no ve cómo enviar, puede **Finalizar** la sesión al lado de **Enviar**, y **Configuración/Misiones** desmontan el chat (y los permisos) sin «Volver». El árbol no guía a abrir una sesión; el panel derecho es un ComboBox de 17 nombres y un muro de texto. Mayor valor: pista de envío + alejar Finalizar (V1+F9), overlays que no tapen el chat (E1+E6), y abrir sesión / leer el panel sin jerga (F1–F4, A1+A2).

## Priorización
### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| V1 | visual-ux + funcional | Placeholder y hint «Ctrl+Enter envía» | `ui/composer.slint:26` |
| F9 | funcional + visual-ux | Confirmar Finalizar y sacarlo de la fila de Enviar | `ui/main.slint:796` |
| E6 | estructural + funcional | «Volver al chat», Esc y badge si hay permiso | `ui/main.slint:281` |
| F1 | funcional | «Abriendo…» no se queda colgado si el proveedor es inválido | `src/main.rs:363` |
| F2 | funcional | El historial anterior no se retoma en otra carpeta | `src/previous.rs:36` |
| F3 | funcional | Fallo de historial ≠ «no hay conversaciones» | `ui/main.slint:563` |
| F4 | funcional | Vacío de sesiones + Restaurar con feedback | `ui/main.slint:548` |
| V2 | visual-ux | Color distinto para Tú / Agente / Error / Estado | `ui/main.slint:680` |
| V3 | visual-ux | Banner de búsqueda, recuento y «sin coincidencias» | `src/main.rs:212` |
| V4 | visual-ux | Empty state con sesión y 0 mensajes | `ui/main.slint:645` |
| V6 | visual-ux | Campo libre de preguntas no parece obligatorio | `ui/main.slint:730` |
| A3 | accesibilidad | Vacío del panel: nombre + siguiente paso | `src/panels.rs:37` |
| F12 | funcional | Tope/scroll del permiso para no perder Denegar/Permitir | `ui/main.slint:702` |

### Proyectos (impacto alto, esfuerzo M/L)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| E1 | estructural + funcional | Overlays como capa, no `if` que destruye el split | `ui/main.slint:519` |
| E2 | estructural | Extraer header, overlays y split de `DesktopWindow` | `ui/main.slint:58` |
| E3 | estructural | Apariencia = tema; plugins fuera de ese overlay | `ui/main.slint:348` |
| A1 | accesibilidad + funcional | Panel con etiqueta y lista/grupos, no 17 ítems mudos | `ui/main.slint:810` |
| A2 | accesibilidad | Contenido del panel con título, rol y bloques | `ui/main.slint:856` |
| F5 | funcional | «Elegir carpeta» y confirmar ruta (no solo cwd) | `src/main.rs:251` |
| F13 | funcional | No vaciar ni enviar hasta que el adjunto esté listo | `ui/main.slint:789` |

### Menores
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| V5 | visual-ux | Streaming «escribiendo…» distinto de un turno cerrado | `src/markdown.rs:35` |
| V7 | visual-ux | Aprobar `primary`; Denegar secundario; placeholders distintos | `ui/main.slint:706` |
| V9 | visual-ux | «Seleccionar texto» no tapa el hilo | `ui/main.slint:655` |
| V10 | visual-ux | Status de herramientas en lenguaje humano | `src/markdown.rs:28` |
| F6 | funcional | Tras elegir proyecto, decir el siguiente paso | `ui/main.slint:535` |
| F7 | funcional | Historial Codex o copy «solo Claude y Cursor» | `src/previous.rs:55` |
| F8 | funcional | Confirmar sandbox `danger-full-access` al abrir | `ui/main.slint:587` |
| F11 | funcional | Ctrl+Enter con el mismo `trim` + adjuntos que el botón | `ui/main.slint:779` |
| F14 | funcional | Diálogo de archivo y chips quitables | `ui/main.slint:786` |
| E4 | estructural | Un solo editor de `profile-path`; integraciones aparte | `ui/main.slint:295` |
| E5 | estructural | Un `chrome-page` en vez de tres bools | `ui/main.slint:277` |
| E7 | estructural | `PLUGIN_SETTINGS` en Configuración, no en Apariencia | `ui/main.slint:387` |
| E8 | estructural | `QuestionList` / `SpanBar` / `ProviderBox` reutilizables | `ui/main.slint:478` |
| A4 | accesibilidad | Contexto: aviso en texto, `text-size`, `accessible-*` | `ui/main.slint:827` |
| A5 | accesibilidad | Labels del plan y motivo si el botón está apagado | `ui/main.slint:816` |
| A6 | accesibilidad | Estado de plan/diff en palabras, no solo ○/+/− | `src/panels.rs:68` |
| A7 | accesibilidad | Pista «F1: Documentación» y anuncio al cambiar | `ui/main.slint:258` |
| A8 | accesibilidad | Cada fase con estado verbal y `accessible-label` | `ui/main.slint:845` |

## Detalle por lente
### visual-ux
- **V1 Composer ciego** — `ui/composer.slint:26` · alto/S/alta · también funcional
  - Evidencia: `TextInput` sin placeholder; Ctrl+Enter solo en `accessible-label`. Enter = salto.
  - Propuesta: «Escribe el mensaje · Ctrl+Enter envía»; hint muted junto al borde.
  - Riesgo: ninguno
- **V2 Roles del mismo acento** — `ui/main.slint:680` · alto/S/alta
  - Evidencia: `color: root.accent` para Tú, Agente, Error, Estado y Herramienta.
  - Propuesta: Tú=foreground, Agente=accent, Estado/Herramienta=muted, Error como el aviso `#50272c`.
  - Riesgo: «Tú» en verde pierde un poco de look terminal
- **V3 Búsqueda sin banner** — `src/main.rs:212` · alto/S/alta
  - Evidencia: `sessions_search` reemplaza el historial; «Ver todo» (`ui/main.slint:640`) no dice que quita el filtro.
  - Propuesta: «N coincidencias de “q” · Quitar filtro» y «Nada coincide».
  - Riesgo: ninguno
- **V4 Hilo vacío** — `ui/main.slint:645` · alto/S/alta
  - Evidencia: el vacío diseñado es solo `!has-session`; con sesión y 0 rows la lista queda en blanco.
  - Propuesta: «Aún no hay mensajes. Escribe abajo y pulsa Enviar.»
  - Riesgo: ninguno
- **V5 Streaming como mensaje cerrado** — `src/markdown.rs:35` · medio/S/alta
  - Evidencia: rol «Agente · escribiendo» con el mismo chrome.
  - Propuesta: etiqueta muted + cursor; no reusar la fila cerrada.
  - Riesgo: ninguno
- **V6 Preguntas: libre siempre visible** — `ui/main.slint:730` · alto/S/alta
  - Evidencia: «Escribe una respuesta» aunque ya haya ComboBox/CheckBox; Enviar se apaga sin decir por qué.
  - Propuesta: ocultar el libre si hay opciones, o «Otra respuesta (opcional)».
  - Riesgo: ninguno
- **V7 Denegar y aprobar iguales** — `ui/main.slint:706` · medio/S/alta
  - Evidencia: placeholder mezcla denegación y cambios al plan; ningún botón es `primary`.
  - Propuesta: Aprobar `primary`; placeholders según plan vs permiso.
  - Riesgo: ninguno
- **V9 Seleccionar texto tapa el hilo** — `ui/main.slint:655` · medio/S/alta
  - Evidencia: un `TextEdit` sustituye el `ListView`; el botón dice «Markdown» al volver.
  - Propuesta: no tapar; copy «Texto plano».
  - Riesgo: `StyledText` puede no seleccionar bien (por eso existe el modo)
- **V10 Status Debug** — `src/markdown.rs:28` · medio/S/alta
  - Evidencia: `{status:?}` en el cuerpo de herramientas.
  - Propuesta: ok / error / en curso.
  - Riesgo: ninguno

### funcional
- **F1 creating colgado** — `src/main.rs:363` · alto/S/alta
  - Evidencia: `from_name` hace `return` sin `set_creating(false)`; la UI ya puso `creating = true`.
  - Propuesta: aviso «Elige claude, codex o cursor» y resetear.
  - Riesgo: ninguno
- **F2 Historial de otra carpeta** — `src/previous.rs:36` · alto/S/alta
  - Evidencia: si cambió `cwd` se dejan las filas; el clic usa el `directory` actual.
  - Propuesta: vaciar al editar la ruta; no lanzar una fila ajena.
  - Riesgo: ninguno
- **F3 Error = vacío** — `ui/main.slint:563` · alto/S/alta
  - Evidencia: `previous-rows.length == 0` dice que no hay conversaciones también si falló la lectura.
  - Propuesta: «No se pudo leer el historial» distinto del vacío.
  - Riesgo: ninguno
- **F4 Lista muda y Restaurar ciego** — `ui/main.slint:548` · alto/S/alta
  - Evidencia: sin sesiones no hay copy; Restaurar siempre activo y no avisa si no había ocultas.
  - Propuesta: «No hay sesiones. Elige carpeta y pulsa Abrir sesión.»
  - Riesgo: ninguno
- **F5 Sin selector de carpeta** — `src/main.rs:251` · alto/M/alta
  - Evidencia: se rellena `current_dir()`; no hay diálogo; el LineEdit no explica que esa ruta se abre.
  - Propuesta: «Elegir carpeta» y confirmar antes de abrir.
  - Riesgo: ninguno
- **F6 Proyecto no abre** — `ui/main.slint:535` · medio/S/alta
  - Evidencia: el clic solo copia la ruta; hay que bajar a proveedor + Abrir sin pista.
  - Propuesta: «Carpeta lista. Elige agente y pulsa Abrir sesión.»
  - Riesgo: ninguno
- **F7 Historial sin Codex** — `src/previous.rs:55` · medio/M/alta
  - Evidencia: el ComboBox ofrece `codex`; el vacío no dice que solo hay Claude/Cursor en disco.
  - Propuesta: listar Codex o copy explícito.
  - Riesgo: ninguno
- **F8 Sandbox peligroso sin confirmar** — `ui/main.slint:587` · medio/S/alta
  - Evidencia: el aviso solo vive con opciones abiertas; Abrir no confirma y el valor sigue plegado.
  - Propuesta: diálogo al abrir, o no aplicar si el panel está cerrado.
  - Riesgo: ninguno
- **F9 Finalizar al primer clic** — `ui/main.slint:796` · alto/S/alta · también visual-ux
  - Evidencia: `enabled: has-session` llama `Finish` (`src/main.rs:424`) en la misma fila que Enviar `primary`.
  - Propuesta: confirmar («se detiene el agente»), deshabilitar si Ended, moverlo a Opciones de sesión.
  - Riesgo: un clic extra
- **F11 Atajo ≠ botón** — `ui/main.slint:779` · medio/S/alta
  - Evidencia: Ctrl+Enter solo mira `can-send`; el botón exige texto o adjuntos; `draft != ""` acepta espacios.
  - Propuesta: misma condición (`trim` + adjuntos) en teclado y botón.
  - Riesgo: ninguno
- **F12 Permiso sin tope** — `ui/main.slint:702` · alto/S/media · supuesto de layout en runtime
  - Evidencia: `interaction-text` sin `ScrollView`/`max-height`; las preguntas sí tienen tope 300.
  - Propuesta: acotar el detalle; dejar Denegar/Permitir fijos sobre el compositor.
  - Riesgo: el stretch del ListView podría absorber parte
- **F13 Adjunto y envío en carrera** — `ui/main.slint:789` · alto/M/alta
  - Evidencia: se borra la ruta al instante; Enviar usa ids ya listos (`attachments.rs`).
  - Propuesta: no vaciar ni habilitar Enviar hasta `ready`; listar fallos.
  - Riesgo: `DropArea` adjunta también con overlay abierto
- **F14 Adjuntos por ruta** — `ui/main.slint:786` · medio/M/alta
  - Evidencia: placeholder de ruta; «Quitar último» no dice cuál.
  - Propuesta: «Elegir archivo…» y chips por nombre.
  - Riesgo: ninguno

### estructural
- **E1 Overlays destruyen el split** — `ui/main.slint:519` · alto/M/alta · también funcional
  - Evidencia: `if !missions-open && !settings-open && !appearance-open` desmonta árbol|chat|panel (permisos incluidos).
  - Propuesta: capa o pestaña sobre el split; Apariencia de 40px puede vivir en chrome.
  - Riesgo: extraer componentes mueve propiedades del `DesktopWindow` plano
- **E2 Monolito** — `ui/main.slint:58` · alto/L/alta
  - Evidencia: ~870 líneas y ~190 propiedades; slots `PLUGIN_*` en el mismo archivo.
  - Propuesta: `AppHeader`, `SettingsOverlay`, `AppearanceSheet`, `MissionsView`, `SessionSplit`.
  - Riesgo: `window.rs` y `plugins::compose` asumen un componente y marcadores literales
- **E3 Apariencia mezcla plugins** — `ui/main.slint:348` · alto/M/alta
  - Evidencia: el ScrollView junta colores, plugins, anchos e import/export; `appearance.rs` solo persiste tema.
  - Propuesta: hoja de tema; plugins en Configuración.
  - Riesgo: el slot `PLUGIN_SETTINGS` vive aquí
- **E4 profile-path duplicado** — `ui/main.slint:295` · medio/S/alta
  - Evidencia: Config embebe integraciones; la misma ruta reaparece en el árbol (l.559).
  - Propuesta: un editor de perfil; integraciones como sección.
  - Riesgo: `integrations.bind` lee `get_profile_path` al arrancar
- **E5 Tres bools** — `ui/main.slint:277` · medio/S/alta
  - Evidencia: cada botón apaga los otros dos; capturas setean `*-open`.
  - Propuesta: enum `chrome-page`.
  - Riesgo: pruebas que setean flags por nombre
- **E6 Sin Volver** — `ui/main.slint:281` · alto/S/alta · también funcional
  - Evidencia: Config/Misiones solo se cierran al re-clic; Escape no está en el `FocusScope` (l.257). Apariencia sí cierra en Rust.
  - Propuesta: «Volver al chat», Esc y estado activo en el botón.
  - Riesgo: ninguno
- **E7 PLUGIN_SETTINGS en Apariencia** — `ui/main.slint:387` · medio/S/alta
  - Evidencia: el marcador está dentro de `appearance-open`.
  - Propuesta: moverlo a Configuración o renombrar el slot.
  - Riesgo: plugins que asumen el marcador
- **E8 UI duplicada** — `ui/main.slint:478` · medio/M/media
  - Evidencia: preguntas, barras y ComboBox de proveedor se copian en misión, chat y árbol.
  - Propuesta: componentes compartidos.
  - Riesgo: callbacks distintos; unificar solo el layout

### accesibilidad
- **A1 ComboBox de 17 paneles** — `ui/main.slint:810` · alto/M/alta · también funcional
  - Evidencia: sin label visible ni `accessible-label`; Tema sí tiene label (l.340). Actividad y Registro renderizan lo mismo.
  - Propuesta: «Panel» + grupos o lista con una línea de propósito.
  - Riesgo: una lista permanente come altura
- **A2 Muro de Text** — `ui/main.slint:856` · alto/M/alta
  - Evidencia: un `Text` sin rol; cola y chat sí nombran su `TextEdit`.
  - Propuesta: encabezado «Panel: {nombre}» y bloques seleccionables.
  - Riesgo: conservar el foco del `ScrollView`
- **A3 Vacío genérico** — `src/panels.rs:37` · alto/S/alta
  - Evidencia: cualquier vacío → «Sin actividad todavía»; sin sesión el `Text` queda `""`.
  - Propuesta: «No hay {panel} todavía» + «abre una sesión» / «pide un plan».
  - Riesgo: ninguno
- **A4 Contexto solo por color** — `ui/main.slint:827` · medio/S/alta
  - Evidencia: barra 5px naranja si ratio > 0.9; label 12px ignora `text-size`; sin `accessible-*`.
  - Propuesta: «contexto casi lleno», value accesible, `font-size` = `text-size`.
  - Riesgo: ninguno
- **A5 Plan mudo** — `ui/main.slint:816` · medio/S/alta
  - Evidencia: solo placeholder; «Implementar plan» se apaga sin motivo.
  - Propuesta: label «Ruta del plan»; «No se puede: sesión ocupada».
  - Riesgo: ninguno
- **A6 Solo símbolos** — `src/panels.rs:68` · medio/S/alta
  - Evidencia: ○/◉/✓ y +/−; un lector puede no vocalizarlos.
  - Propuesta: Pendiente / En curso / Hecho; añadido / borrado.
  - Riesgo: tests que busquen ○/✓
- **A7 F1 sin pista** — `ui/main.slint:258` · medio/S/alta
  - Evidencia: F1 salta a Documentación sin hint ni anuncio.
  - Propuesta: «F1: Documentación» junto al selector.
  - Riesgo: anunciar cada snapshot sería ruidoso
- **A8 Fases mudas** — `ui/main.slint:845` · medio/S/alta
  - Evidencia: barras sin `accessible-*`; el estado verbal está solo en el muro de abajo.
  - Propuesta: estado en `detail` y label por fase.
  - Riesgo: ninguno

## Conflictos entre lentes
- **Identidad terminal vs. claridad (V2)**: bajar el verde de «Tú» suaviza el look. Recomendación: cambiar Error/Estado ya; «Tú» en foreground.
- **Overlays a página completa vs. capturas (E1/E5)**: `screenshot_view` abre `{view}-open` a pantalla. Recomendación: E6 (Volver/Esc) primero; E1 después, actualizando las capturas.
- **Lista de paneles vs. altura (A1)**: una lista permanente come el panel estrecho. Recomendación: grupos en el ComboBox + label; lista solo si cabe.
- **Selección nativa vs. modo texto (V9)**: el modo existe porque `StyledText` selecciona mal. Recomendación: no tapar el hilo; overlay o panel, no reemplazo.
- **Un clic extra en Finalizar (F9)**: gana a prueba de tontos. Recomendación: confirmar.

## No revisado / supuestos
- TUI de este repo (`src/ui/*`); el grafo `graphify-out` es de esa TUI, no del escritorio.
- Plugins (`PLUGIN_SIDE_PANEL`, marketplace), teclado interno de ComboBox, splitter solo-ratón, temas custom, lector de pantalla real.
- Flujos de misión (aprobar/cancelar/sync), cola «Retirar primero», exportar, compactar, historial Alt+flechas, IME/Wayland.
- F12 (permiso que empuja botones) no se midió en ventana 600px: confianza media.
- No se lanzó la app ni Playwright. Evidencia de código, no de captura.
