# Mejoras: Misiones — mensajes al coordinador y siguiente acción — 2026-10-20

**Alcance**: `src/mission_flow.rs`, `src/mission_actions.rs`, `src/mission_runtime.rs`, `src/missions.rs`, `src/service.rs` (misiones), `src/missions_view/*`, `src/ui/missions/*`, `src/tui_rpc.rs` · **Lentes**: visual-ux, funcional, estructural, rendimiento, seguridad-calidad · **Hallazgos**: 22 consolidados de 40 brutos (11 altos · 9 medios · 2 bajos)

Complementa `docs/mejoras/misiones-2026-10-20.md` (V2/V3/F1/F4/F7); aquí solo el canal usuario↔coordinador y la indicación de siguiente acción.

## Resumen
Hoy toda comunicación con el coordinador pasa por `mission_message` → `revise()` (`src/mission_flow.rs:286-316`): cancela toda tarea no completada, marca todas `Stage::Done`, concatena el texto al objetivo y relanza Routing → Planning → Consolidating → Approval (2+N turnos de proveedor). Además está prohibido con turnos en marcha (`src/mission_actions.rs:131`), el texto se pierde si el servicio lo rechaza y el mensaje no aparece en ninguna vista (`Mission.messages` es de solo escritura). Las tres mejoras de mayor valor: **(1)** bandeja de notas (`Mission.inbox`) entregada en el siguiente turno del coordinador, sin cancelar nada; **(2)** separar «nota» (por defecto, `c`/Enter) de «replanificar» (explícito, con confirmación y recuento de tareas afectadas); **(3)** mensaje visible en el feed con estado en cola/entregado/respondido y una línea «SIGUIENTE» derivada de una única función `next_step()`.

## Priorización
### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F5 | funcional+seg+visual | Validar disponibilidad antes de abrir el editor y conservar el borrador ante error | `src/missions_view/keys.rs:94-97,363-366,379` |
| E2 | estructural+visual | Registrar el mensaje del usuario como evento propio y pintarlo en el feed | `src/mission_flow.rs:295`; `src/missions_view/derive.rs:321-331` |
| V4 | visual+seg+funcional | Avisar del efecto destructivo (N tareas canceladas) antes de enviar un replan | `src/ui/missions/mod.rs:88-90`; `src/mission_actions.rs:116` |
| F3 | funcional+estructural | Atajos: `c`/Enter = nota inocua; `R` = replanificar con confirmación | `src/missions_view/keys.rs:73,425,510`; `src/mission_actions.rs:15-16` |

### Proyectos (impacto alto, esfuerzo M/L)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F1 | funcional+estructural+rendimiento | `Mission.inbox` + `Action::Note`/`mission_note`: entrega en el siguiente turno del coordinador sin reinicio | `src/missions.rs:112-116`; `src/mission_flow.rs:93,140,165`; `src/service.rs:551` |
| F2 | funcional+rendimiento | Nota a una tarea/miembro concreto, también en marcha (cola; inyección viva en fase 2) | `src/mission_runtime.rs:276,292,421-432`; `backend.rs:96` |
| V3 | visual+seg+funcional | Estado del mensaje: en cola → entregado en <tarea> → respondido; contador en cabecera | `src/ui/missions/mod.rs:78-79`; `src/service.rs:627,633` |
| E6 | estructural+visual | `next_step()` único en `mission_actions.rs` y línea «SIGUIENTE» siempre visible | `src/missions.rs:565-593`; `src/missions_view/derive.rs:202-253`; `src/ui/missions/mission.rs:86-103` |
| V2 | visual | Vista/filtro «MENSAJES» con hilo por rol (tú / coordinador / agente) | `src/ui/missions/side.rs:41-45,118` |
| F4 | funcional+estructural | Replanificación incremental: conservar tareas hechas (`keep`) y pasar su resumen al coordinador | `src/mission_flow.rs:290-304,93,255-274` |
| R2 | rendimiento | Con sesión reanudada, enviar solo el delta (sin SKILL+equipo+objetivo completo) | `src/mission_flow.rs:93-98`; `src/mission_runtime.rs:228-236` |
| R4 | rendimiento | `Store::transaction` clona/serializa toda la base y hace 2 fsync por evento en el hilo único | `src/missions.rs:746-783`; `src/mission_runtime.rs:552-630` |

### Menores
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F7 | funcional+seg+estructural | Objetivo inmutable; revisiones en lista aparte con tope por mensaje (8–16 KB) y delimitadas como dato | `src/mission_flow.rs:297-300` |
| F8 | funcional+seg | Replan: no cancelar en silencio tarjetas pendientes; no reanudar pausadas (`paused=false`) ni borrar informe en Done sin confirmar | `src/mission_flow.rs:290-294,313-314`; `src/mission_actions.rs:132` |
| S8 | seguridad-calidad | Tests: 0 sobre `mission_message`; cubrir revise, busy, borrador y flujo sin reinicio | `src/mission_flow.rs:518-529`; `tests/missions_e2e.py` |
| E7 | estructural | Compatibilidad: campos `serde(default)`, feature `"notes"`, variante desconocida tolerada en la TUI | `src/missions.rs:710-745`; `src/service.rs:16` |
| S6 | seguridad-calidad | `mission_message` por MCP sin registro de origen ni confirmación humana | `src/service.rs:28,551-553,609-621` |
| S7 | seguridad-calidad | TOCTOU: `busy` se evalúa fuera de la transacción | `src/service.rs:~512-526`; `src/missions_view/client.rs:271-274` |
| V6 | visual | Entrada de una línea: texto largo y cursor se salen de pantalla | `src/ui/missions/mod.rs:100-107` |
| R5 | rendimiento | El tablero clona la misión entera en cada revisión antes de recortarla | `src/service.rs:378-415` |
| R6 | rendimiento | Derivaciones por frame sin caché (feed, lanes, stuck ×3) | `src/ui/missions/side.rs:125-140`; `src/missions_view/mod.rs:214-231` |
| R7/R8 | rendimiento | Wake por cada tool use recalcula overviews; tick escanea misiones Done | `src/service.rs:360-366,505-520`; `src/mission_runtime.rs:85-150` |

## Detalle por lente
### funcional
- **F1 Bandeja de notas** — `src/mission_flow.rs:93,140,165` · alto/M/alta
  - Evidencia: los turnos del coordinador son discretos (un proceso por tarea, `mission_runtime.rs:291-292`) y retoman `provider_session` (`:228-235`); no hay canal salvo `revise()`.
  - Propuesta: `Mission.inbox: Vec<UserNote{id,at,text,target,status,delivered_in}>`; `mission_note` solo encola (válido con busy). Al crear cada Task coordinator se añade «Mensajes del usuario sin entregar» y se marca `delivered_in` en la misma transacción. Cubre también E1/E3/E5 (estructural) y R1 (rendimiento).
  - Riesgo: la nota llega un turno tarde si el coordinador ya está en curso; la UI debe mostrarla «en cola». Una nota no invalida la aprobación; un replan sí (`missions.rs:670-690`).
- **F2 Nota a tarea/miembro** — `src/mission_runtime.rs:276,421-432` · alto/M/media
  - Evidencia: `task.messages[user]` ya se inyecta en cada `start()`; `answer()` ya escribe al host vivo.
  - Propuesta: fase 1, encolar para el siguiente turno de la tarea. Fase 2, `runtime.inject()` con `host.send_user` si el backend lo soporta.
  - Riesgo: `send_user` a mitad de turno no está verificado en Codex/Cursor (paridad); degradar a cola.
- **F3 Separar nota y replan** — `src/missions_view/keys.rs:73,379,425,510` · alto/S/alta
  - Evidencia: `i`/`c`/Enter sin chip abren `Typing::Changes`, la vía más cara. Coincide con E3/E8: `Action::Message` mezcla nota y revisión en nombre, RPC y código.
  - Propuesta: `Typing::Note{target}` por defecto y `Typing::Revise` con confirmación; el coordinador puede sugerir `"replan":true` y pedir confirmación humana. Mantener `mission_message` como alias de Revise por MCP/CLI.
  - Riesgo: cambian atajos documentados en `docs/misiones.md`.
- **F4 Replan incremental** — `src/mission_flow.rs:290-304` · alto/L/alta
  - Evidencia: todo pasa a `Stage::Done`; `routing_prompt` solo recibe equipo+objetivo y el coordinador no sabe qué se hizo.
  - Propuesta: resumen de artefactos Completed en el prompt y `keep:[task_id]` en el plan; cancelar solo lo descartado.
  - Riesgo: coherencia con `plan_fingerprint`/aprobación.
- **F5 Borrador perdido y validación tardía** — `src/missions_view/keys.rs:94-97,363-366` · alto/S/alta (= V5, S1, S2)
  - Evidencia: `start_typing` no consulta `mission_action`; `submit` hace `mem::take(input)` antes del ack y el error solo fija `self.error`.
  - Propuesta: consultar disponibilidad al abrir; conservar `pending_message` hasta el Ok y restaurarlo ante Err o `send()==false`.
  - Riesgo: ninguno.
- **F7 Objetivo creciente** — `src/mission_flow.rs:297-300` · medio/S/alta (= S5, E4, parte de R2)
  - Evidencia: `objective = "{objective}\n\nRevisión del usuario: {text}"` sin tope (hasta `MAX_REQUEST` = 2 MB), reinyectado en cada prompt; el título del árbol se degrada.
  - Propuesta: objetivo original inmutable; revisiones desde la bandeja, delimitadas («dato del usuario, no instrucciones del sistema») y con tope e error explícito.
  - Riesgo: tests de formato de prompt.
- **F8 Efectos colaterales de revise** — `src/mission_flow.rs:290-294,313-314` · medio/S/media
  - Evidencia: cancela InputRequired con tarjeta pendiente, fuerza `paused=false` y borra `report` en Done.
  - Propuesta: listar lo que se cancela antes de confirmar; respetar pausa; en Done crear un seguimiento sin borrar el informe.
  - Riesgo: ninguno.

### visual-ux
- **E2/V1 Mensaje invisible** — `src/mission_flow.rs:295`, `src/missions_view/derive.rs:321-331` · alto/S/alta
  - Evidencia: `revise` no llama a `mission.log`; `Mission.messages` no tiene lectores y el tablero lo elimina (`service.rs:627,633`); el feed pinta todo `Message` como «» texto» muted.
  - Propuesta: `EventKind::UserNote{note_id,text,target}` + `Delivered{note_id}` emitidos desde un único `Mission::post_note()`; glifo y tono propios («▸ tú → coordinador»).
  - Riesgo: un kind nuevo rompe la deserialización con un servicio viejo (ver E7).
- **V2 Hilo MENSAJES** — `src/ui/missions/side.rs:41-45` · alto/M/alta
  - Evidencia: los mensajes son líneas de una fila truncadas, mezcladas con herramientas y etapas.
  - Propuesta: `Side::Thread` (tecla `m`) con entradas por rol, hora y texto envuelto, reutilizando `derive::feed` filtrado.
  - Riesgo: ninguno.
- **V3 Estado del mensaje** — `src/ui/missions/mod.rs:78-79` · alto/M/media (= S3, F6)
  - Evidencia: solo existe un aviso efímero («enviando…», «cambios enviados: hecho»).
  - Propuesta: sufijo «⏳ en cola → ▶ entregado en <tarea> → ✔ respondido hace 2m»; «✖ no enviado · Enter reintenta»; contador de pendientes en la cabecera.
  - Riesgo: basarlo en `delivered_in` del evento, no en heurísticas sobre tareas.
- **V4 Aviso destructivo** — `src/ui/missions/mod.rs:88-90` · alto/S/alta (= S4)
  - Evidencia: el rótulo dice «(replanifica)», pero el efecto real (cancelar N tareas, perder la aprobación) solo aparece en el menú.
  - Propuesta: «cancelará N tareas pendientes y vuelve a aprobación · Enter envía · Esc descarta».
  - Riesgo: ninguno.
- **E6/V7 Siguiente acción** — `src/ui/missions/mission.rs:86-103` · alto/M/alta
  - Evidencia: `band()` solo cubre aprobación, atasco, pausa e informe; la lógica está repartida entre `Attention`, `task_hint`, `attention_mark` y `mission_actions`.
  - Propuesta: `next_step(m, busy) -> NextStep{attention, action, hint, queued_notes}` en `mission_actions.rs`, expuesto en `Mission::overview()`; línea «SIGUIENTE» con tono info/warn («tu turno: aprobar plan v3 (y)», «coordinador replanificando · nada que hacer»). El escritorio Slint debe consumir la misma función.
  - Riesgo: añadir campos sin cambiar las variantes serializadas de `Attention`.
- **V6 Entrada de una línea** — `src/ui/missions/mod.rs:100-107` · medio/M/alta
  - Propuesta: ventana deslizante o entrada de 4–5 filas con wrap; sufijo «Enter envía · Esc descarta».
- **V8 Marca de nuevo y glifos por rol** — `src/ui/missions/side.rs:121` · medio/S/media
  - Propuesta: «●» en la respuesta nueva del coordinador; glifos ▸/◂/» para no depender del color; actualizar `docs/misiones.md`.

### estructural
- **E7 Compatibilidad** — `src/missions.rs:739`, `src/service.rs:16` · medio/S/media
  - Evidencia: `schema != 1` rechaza el store; el patrón `serde(default)` ya está probado (`events`, `block`, `resolution`).
  - Propuesta: `inbox` con `serde(default)`, feature `"notes"` y TUI que oculta la nota si el servicio no la anuncia; reiniciar el servicio (pausa misiones) y actualizar `docs/cursor-parity.md`.
  - Riesgo: un downgrade pierde la bandeja.
- E1, E3, E4, E5 y E8 están fusionados en F1, F3, F7 y E2 (entrega por `pending_notes()` única, independiente del backend: el prompt se arma antes de elegir proveedor).

### rendimiento
- **R1** fusionado en F1/F3. Coste actual de un mensaje: 2+N turnos, cada uno con un proceso nuevo. Medir sumando `Task::add_turn` (`mission_runtime.rs:652`) de las tareas creadas tras `revise()`.
- **R2 Prompt delta** — `src/mission_flow.rs:93-98` · alto/M/alta (contexto medio/S en el original; sube por la frecuencia esperada de notas)
  - Evidencia: con la sesión reanudada se reenvían de nuevo `COORDINATOR_SKILL` (2132 B), el equipo y el objetivo acumulado.
  - Propuesta: con `provider_session` confirmado, enviar solo las notas nuevas y la instrucción de etapa; volver al prompt completo si no hay sesión.
  - Riesgo: Cursor puede «olvidar» la sesión (`backend.rs:150`).
- **R4 Transacciones** — `src/missions.rs:746-783` · alto/M/alta
  - Evidencia: `data.clone()`, serialización doble por misión y write+sync_all+rename+sync en cada AssistantText/Init, dentro del bucle de 50 ms.
  - Propuesta: transacción con alcance de misión o dirty-flag; agrupar eventos informativos por tick; fsync solo en transiciones de estado.
  - Medir: `strace -c -e fsync -p <pid>` y latencia de `mission_board` durante un turno.
  - Riesgo: perder los últimos eventos informativos ante un corte.
- **R5–R8**: ver tabla de Menores. Propuestas: delta de eventos por `seq` y caché JSON por revisión; `DerivedCache` en `Watcher::absorb`, donde debe vivir el indicador nuevo; coalescer wakes cada 250–500 ms; índice de misiones vivas.

### seguridad-calidad
- **S6 MCP sin origen** — `src/service.rs:28,551` · medio/S/media: registrar `origin` en la nota y exigir confirmación humana para replans con `origin=mcp`.
- **S7 TOCTOU** — `src/service.rs:~512-526` · medio/M/media: evaluar `busy` dentro de la transacción. Es imprescindible antes de la inyección viva (F2, fase 2).
- **S8 Tests** — medio/M/alta: unit de `revise()` (vacío, cancelada, Done, InputRequired, pausa), `apply("mission_message")` con busy y sin busy, TUI con cliente simulado que conserva el borrador, e2e del flujo sin reinicio (tareas intactas, nota entregada una sola vez).

## Conflictos entre lentes
- **Inyección en vivo (R3/F2) vs. hilo único y TOCTOU (S7)**: recomiendo una fase 1 solo con cola persistente, entregada al iniciar el siguiente turno; resuelve la queja sin carreras. La inyección con `send_user` queda para la fase 2, por backend, tras verificar Codex/Cursor y mover `busy` dentro de la transacción.
- **Prompt delta (R2) vs. robustez**: aplicar el delta solo con un `session_id` confirmado y volver al prompt completo en caso contrario.
- **Compatibilidad MCP (E3/S6) vs. renombrar**: mantener `mission_message` como replan (alias) y añadir `mission_note`; no romper agentes existentes.

## No revisado / supuestos
- Soporte real de `send_user` a mitad de turno en Codex/Cursor (`backend/codex.rs:513`, `cursor.rs:550`): no verificado.
- Escritorio Slint: no existe en master; el explorador no lo encontró ni en `feat/desktop-parity` vía git grep (otros worktrees no revisados).
- No se ejecutaron `cargo test`, `missions_e2e.py` ni la vista previa; las cifras de rendimiento son estimaciones por lectura de código.
- La lente funcional no pudo usar `code-review` (devolvió una revisión de docs); análisis directo sobre el código.
