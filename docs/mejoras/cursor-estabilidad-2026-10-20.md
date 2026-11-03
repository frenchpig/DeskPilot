# Mejoras: estabilidad Cursor — 2026-10-20

**Alcance**: `src/cursor.rs`, `src/session.rs`, `src/orchestration.rs`, `src/ask.rs`, `src/ui/ask.rs`, `src/host.rs`, `src/ui/boxes.rs`, `src/ui/permission.rs`, `docs/cursor-parity.md` · **Lentes**: visual-ux, funcional, estructural, rendimiento, seguridad-calidad · **Hallazgos**: 24 (13 altos · 9 medios · 2 bajos)

## Resumen
Cursor es inestable porque cada turno reinyecta el muro ORQUESTADOR, las preguntas se duplican o no se parsean, `respond` mata el proceso de forma ruidosa, y un turno puede **cerrar en silencio** (busy=false, sin texto ni error). Las tres mejoras de mayor valor: (1) skill solo en el primer `send_user`; (2) un Ask parseado + aviso si el turno termina vacío; (3) `turn_gen` y cierre `reanudando`.

## Priorización
### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F1 | funcional+rendimiento+seguridad+estructural | Inyectar ORQUESTADOR solo en el 1.er `send_user` del host (también resume); no en `respond` | `src/cursor.rs:556` |
| F4 | funcional | Un `Event::Ask` por `call_id` (`started` o `completed`, no ambos) | `src/cursor.rs:365` |
| F5 | funcional | Parsear `interaction_query` por clave `*ask*`/`*question*`, no `values().next()` | `src/cursor.rs:347` |
| F6 | funcional+visual | Nota única si el turno habla de pregunta y no hubo `Event::Ask` | `src/cursor.rs:365`, `docs/cursor-parity.md:20` |
| F3 | funcional+seguridad | `respond`: `is_error=false` / `stop_reason=reanudando`; marcar `user_sent` | `src/cursor.rs:420`, `src/session.rs:899` |
| F7 | funcional | Ask ilegible en Cursor → nota, no tarjeta de permiso | `src/model.rs:853`, `src/backend.rs:137` |
| F9 | funcional+visual | Turno que para sin output: nota visible (no silenciar `result` ok ni queries desconocidas) | `src/cursor.rs:312`, `src/cursor.rs:356`, `src/model.rs:693` |
| S1 | seguridad | `--approve-mcps` solo en `force` | `src/cursor.rs:481` |
| V1 | visual | Título Ask en español y token `info`; `!!`+`warn` solo en permisos | `src/ui/ask.rs:78` |
| V3 | visual | Cabecera/pestaña/pie: «esperando tu respuesta»; pie del modal no tapa | `src/ui/boxes.rs:220`, `src/app.rs:1447` |

### Proyectos (impacto alto, esfuerzo M/L)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F10 | funcional+visual | Swarm: emitir `TaskStarted/Progress/Done` en Cursor (hoy se ignoran) | `src/cursor.rs:106`, `docs/backends.md:173`, `src/model.rs:538` |
| F2 | funcional+seguridad | `turn_gen`: el lector solo reaps el hijo que lanzó | `src/cursor.rs:524` |
| F8 | funcional | CreatePlan con `planUri` vacío: y/n deben volver al agente | `src/cursor.rs:381`, `src/session.rs:473` |
| V2 | visual+funcional | Banner de error si CreatePlan/Ask llegan vacíos (hoy solo `Note` warn) | `src/cursor.rs:341` |
| E3 | estructural | Una estrategia `inject_system_prompt` por backend | `src/session.rs:137`, `src/host.rs:122` |
| R2 | rendimiento | Proceso persistente (el CLI `-p` hoy no es bidireccional) | `src/cursor.rs:3` |
| E1 | estructural | Extraer IPC/proceso a módulo hoja (ciclo backend↔cursor↔host) | `src/backend.rs:165` |

### Menores
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| V4 | visual | Ask: progreso, multi, «otra» opcional, secreto etiquetado | `src/ui/ask.rs:45` |
| V5 | visual | F8: y/n solo con plan pendiente; vacío no hable solo de Claude | `src/app.rs:1514` |
| V6 | visual | PLAN PROPUESTO: un Esc; sin jerga ExitPlanMode | `src/ui/permission.rs:156` |
| V7 | visual | Caja PLAN vacía en Cursor con hint F8 | `src/ui/boxes.rs:358` |
| S5 | seguridad | Rechazar `permission_mode` desconocido (hoy activa MCP) | `src/cursor.rs:601` |
| S6 | seguridad | Filtrar `extra_args` peligrosos; `--approve-mcps` no está en `DANGEROUS_FLAGS` | `src/cursor.rs:497` |
| S8 | seguridad | `--add-dir` de un subdir por turno, no todo `adjuntos/` | `src/cursor.rs:489` |
| R3 | rendimiento | `write_images`/`wait` fuera del hilo TUI | `src/cursor.rs:554` |
| R4 | rendimiento | Tope CTX por id de modelo; no reusar 1M | `src/cursor.rs:41` |
| R5 | rendimiento | CTX% con la última llamada, no la media | `src/cursor.rs:406` |
| E5 | estructural | Partir translator / host / CTX en `cursor.rs` | `src/cursor.rs:264` |
| S7 | seguridad-calidad | Tests de `launch_args`, 2.º `send_user` sin ORQUESTADOR, carrera del lector | `src/cursor.rs:727` |

## Detalle por lente
### funcional
- **F1 ORQUESTADOR en cada turno** — `src/cursor.rs:556` · alto/S/alta · también R1, S3, E3
  - Evidencia: se concatena `system_prompt` en todo `send_user`, incluido `respond` y resume. Claude lo manda una vez.
  - Propuesta: flag de primer envío (worktree `feat/orquestador-una-vez`).
  - Riesgo: un resume frío necesita esa primera inyección.
- **F2 Lector viejo hace take del hijo nuevo** — `src/cursor.rs:524` · alto/M/alta · también S2
  - Evidencia: al EOF, `slot.take()`+`wait` sin generación. `respond` ya puso otro `Child`.
  - Propuesta: `turn_gen`; el lector solo espera el hijo que lanzó.
  - Riesgo: `busy()` mentira o proceso huérfano.
- **F3 respond pinta «turno interrumpido»** — `src/cursor.rs:420` · alto/S/alta · también S4
  - Evidencia: `cut_short` siempre `is_error:true`. No hay `user_sent` del follow-up.
  - Propuesta: `reanudando` + `user_sent`.
  - Riesgo: `flush_outbox` en el hueco.
- **F4 Dos formularios Ask** — `src/cursor.rs:365` · alto/S/alta
  - Evidencia: `started` y `completed` emiten `Event::Ask`; el fixture live trae ambos.
  - Propuesta: un Ask por `call_id`.
  - Riesgo: tarjeta huérfana.
- **F5 interaction_query mal parseada** — `src/cursor.rs:347` · alto/S/media
  - Evidencia: `values().next()` cae en `id` si el objeto empieza por id.
  - Propuesta: buscar clave `*ask*`/`*question*`.
  - Riesgo: sin esto no hay formulario cuando el catálogo `-p` no trae AskQuestion.
- **F6 Sin catálogo no hay aviso** — `docs/cursor-parity.md:20` · alto/S/alta
  - Evidencia: solo hay Ask si llega tool o query parseable; si no, queda prosa.
  - Propuesta: una nota al cerrar el turno, sin inventar opciones.
  - Riesgo: ninguno.
- **F7 Ask ilegible vira a permiso** — `src/model.rs:853` · medio/S/alta
  - Evidencia: `AskForm::from_input` None → `Permission{AskUserQuestion}`; `y`/`n` fallan en Cursor.
  - Propuesta: nota, no permiso.
  - Riesgo: ninguno.
- **F8 planUri vacío auto-acepta en el CLI** — `src/cursor.rs:381` · medio/M/alta
  - Evidencia: visor local; `n` no habla con el agente; `y` reenvía el markdown.
  - Propuesta: rechazo explícito por `send_user`; no reinyectar si el CLI ya aceptó.
  - Riesgo: doble implementación.
- **F9 Para y no da output** — `src/cursor.rs:312-313`, `src/cursor.rs:325-356`, `src/model.rs:693` · alto/S/alta
  - Evidencia: `assistant` con cuerpo vacío se descarta; `interaction_query` de tipo desconocido (p. ej. plan) devuelve `[]`; `TurnResult` con `is_error=false` no pinta nada y pone `busy=false`. El usuario ve que el agente «paró» sin mensaje.
  - Propuesta: si el turno cierra sin `AssistantText`/`Ask`/`PlanDraft` pendiente, nota «el turno terminó sin texto (motivo: …)». No tragar queries desconocidas: al menos un `Status`.
  - Riesgo: no inventar respuesta; solo visibilizar el vacío.
- **F10 Swarm no documenta subagentes de Cursor** — `src/cursor.rs:106-120`, `docs/backends.md:173`, `src/model.rs:538-603` · alto/M/alta
  - Evidencia: el panel SWARM solo se llena con `TaskStarted` (`model.rs:603`). Claude emite `task_started`; Cursor `Task`/`CallDynamicTool` no se mapea a `Task`/`Agent` (`tool_name` no tiene esa clave) y `backends.md` dice ignorar `collabAgentToolCall`/`subAgentActivity`.
  - Propuesta: `started` → `TaskStarted` (description, subagent_type, call_id); `completed` → `TaskDone` con resumen; `tool_name` = `Task` para el chat/plan. Tests con fixture sintético. Actualizar `backends.md`.
  - Riesgo: no inventar nodos si el CLI no manda id/descripcion.

### visual-ux
- **V1 Chrome de alarma en Ask** — `src/ui/ask.rs:78` · alto/S/alta
  - Evidencia: `!! INPUT REQUERIDO` + `t.warn`, igual que permisos.
  - Propuesta: «Pregunta» + `info`; `!!` solo en herramientas.
  - Riesgo: tests buscan `INPUT REQUERIDO`.
- **V2 Fallo sin estado error** — `src/cursor.rs:341` · alto/M/alta
  - Evidencia: CreatePlan/Ask vacíos → `Status` → nota warn; existe `ChatItem::Error`.
  - Propuesta: banner con qué faltó y F8.
  - Riesgo: ninguno.
- **V3 La UI no dice que hay pregunta** — `src/ui/boxes.rs:220` · alto/S/alta
  - Evidencia: `activity_now` solo mira permisos; el pie Cursor tapa el modal.
  - Propuesta: «esperando tu respuesta» y pie del Ask.
  - Riesgo: ninguno.

### estructural
- **E3 Tres inyecciones de system_prompt** — `src/session.rs:137` · alto/M/alta · fusión con F1
  - Evidencia: se compone en `host_config`; Claude argv, Cursor user, Codex developer.
  - Propuesta: `inject_system_prompt` por backend.
  - Riesgo: extraer mal cambia el «solo primer turno».
- **E1 Ciclo backend↔cursor↔host** — `src/backend.rs:165` · alto/L/alta
  - Evidencia: confirmado en código (el ciclo attach del grafo es `std::io::Cursor`, no aplica).
  - Propuesta: módulo hoja de proceso/IPC.
  - Riesgo: Codex está en el mismo ciclo.

### rendimiento
- **R2 Un cursor-agent por mensaje** — `src/cursor.rs:3` · alto/L/alta
  - Evidencia: cada `send_user` hace `Command::new` + `--resume`.
  - Propuesta: proceso persistente si el CLI lo permite.
  - Riesgo: `-p` no es bidireccional hoy.

### seguridad-calidad
- **S1 approve-mcps fuera de force** — `src/cursor.rs:481` · alto/S/alta
  - Evidencia: cualquier modo que no sea ask/plan (incl. `default`) pone el flag.
  - Propuesta: solo `force`; test por modo.
  - Riesgo: MCP auto-aprobados en default pese al banner.
- **S5 Modo desconocido = MCP on** — `src/cursor.rs:601` · medio/S/alta
  - Evidencia: string libre; `is_readonly_mode` false.
  - Propuesta: rechazar fuera de ask|plan|default|force.
  - Riesgo: typo en ciclo.

## Conflictos entre lentes
- Persistencia del proceso (R2) vs protocolo `-p` actual: no cambiar de transporte hasta que F2/F3 estén verdes. Primero un proceso-por-turno correcto.
- Extraer `HostConfig` (E1/E3) vs el fix mínimo de F1: integrar `feat/orquestador-una-vez` ahora; la estrategia por backend puede esperar.

## No revisado / supuestos
- `cursor-agent` live (catálogo real de tools). F5 queda en confianza media.
- Escritorio Slint, misiones, Claude/Codex salvo contraste de prompt.
- Worktree `feat/orquestador-una-vez` no está en master: el informe ancla líneas del clon principal.
- Fixtures JSONL completos y `event.rs` más allá de Ask/PlanDraft.
