---
estado: pendiente
fecha: 2026-10-20
origen: docs/mejoras/misiones-mensajes-2026-10-20.md
rama: feat/misiones-notas (worktree propio, feature-aislada)
---

# Plan: mensajes al coordinador sin reiniciar y siguiente acción visible

**Estado: PENDIENTE** — no iniciado. Requiere la aprobación del usuario para arrancar.

## Problema
`mission_message` → `revise()` (`src/mission_flow.rs:286-316`) cancela toda tarea no completada y replanifica desde cero (2+N turnos). Está bloqueado con turnos en marcha (`src/mission_actions.rs:131`), el borrador se pierde si el servicio lo rechaza y el mensaje no aparece en ninguna vista.

## Restricciones
- Paridad Claude | Cursor | Codex; excepciones en `docs/cursor-parity.md`.
- Campos nuevos con `#[serde(default)]`, sin subir `schema` (`src/missions.rs:739`); feature `"notes"` en `FEATURES` (`src/service.rs:16`).
- `mission_message` se mantiene como replan (alias) por compatibilidad MCP/CLI.
- Instalar exige reiniciar el servicio, lo que pausa las misiones activas: coordinarlo con el usuario.
- La lógica de «siguiente acción» va en una función única que el escritorio Slint (`feat/desktop-parity`) pueda reutilizar.

## Fase 0 — Arreglos rápidos (solo TUI)
- [ ] F5: consultar `mission_action` antes de abrir el editor y conservar el borrador hasta el ack; restaurarlo ante error o `send()==false` (`src/missions_view/keys.rs:94-97,363-366,379`).
- [ ] V4: aviso «cancelará N tareas pendientes y vuelve a aprobación» al escribir un replan (`src/ui/missions/mod.rs:88-90`).
- [ ] Tests TUI: el borrador sobrevive a Err y busy.

## Fase 1 — Bandeja de notas (servicio)
- [ ] Modelo `UserNote{id, at, text, target: Mission|Task(id), status: Queued|Delivered|Superseded, delivered_in, origin}` en `Mission.inbox`; retirar el `Mission.messages` muerto (`src/missions.rs:112-116,346,490`).
- [ ] `Mission::post_note()` como única entrada; eventos `EventKind::UserNote` y `Delivered` (E2).
- [ ] `Action::Note` + método `mission_note{mission_id, task_id?, text}`: solo encola y es válido con busy; respeta la pausa (`src/mission_actions.rs`, `src/service.rs:28,90-95,551`).
- [ ] `pending_notes(mission, task)`: se inyecta al crear cada tarea del coordinador (`src/mission_flow.rs:93,140,165`) o de un miembro (`src/mission_runtime.rs:276`) y se marca entregada en la misma transacción.
- [ ] Tope por nota (8–16 KB) con error explícito; texto delimitado como dato del usuario (F7).
- [ ] Objetivo inmutable: `revise()` deja de concatenar al objetivo y lee las revisiones de la bandeja (F7).
- [ ] Registrar `origin` (TUI | CLI | MCP) en la nota (S6).
- [ ] `docs/mcp.md`, `docs/misiones.md` y `docs/cursor-parity.md` actualizados.

## Fase 2 — Nota vs. replanificar (TUI)
- [ ] `Typing::Note{target}` por defecto en `c`/Enter, con destino la tarea seleccionada o el coordinador; `Typing::Revise` en `R` con confirmación y lista de tareas que se cancelarán (F3, E8).
- [ ] `revise()`: respetar la pausa, no cancelar en silencio tarjetas pendientes, no borrar el informe en Done sin confirmar (F8).
- [ ] La TUI oculta la nota si el servicio no anuncia `"notes"`; tolera un `EventKind` desconocido (E7).

## Fase 3 — Visibilidad
- [ ] Feed: mensaje del usuario con glifo y tono propios (▸ tú → coordinador), estado ⏳ en cola → ▶ entregado en <tarea> → ✔ respondido (V1, V3).
- [ ] Contador de notas pendientes en la cabecera de la misión y en la lista.
- [ ] `next_step(m, busy) -> NextStep{attention, action, hint, queued_notes}` en `src/mission_actions.rs`, expuesto en `Mission::overview()`; línea «SIGUIENTE» siempre visible (E6/V7).
- [ ] Vista/filtro «MENSAJES» (`m`) con hilo por rol (V2).
- [ ] Marca «●» en las respuestas nuevas del coordinador; glifos por rol, sin depender solo del color (V8).
- [ ] Entrada multilínea o con ventana deslizante (V6).

## Fase 4 — Eficiencia del coordinador
- [ ] Prompt delta con `provider_session` confirmado: solo las notas nuevas y la instrucción de etapa; prompt completo si no hay sesión (R2).
- [ ] Replan incremental: resumen de tareas Completed en el prompt y `keep:[task_id]` en el plan (F4).

## Fase 5 — Posterior (requiere verificación previa)
- [ ] Inyección en vivo con `host.send_user` en el turno activo (F2), por backend, tras verificar Codex/Cursor y mover `busy` dentro de la transacción (S7).
- [ ] Rendimiento del store y del tablero: transacción por misión, fsync solo en transiciones, delta de eventos, `DerivedCache` en `Watcher::absorb`, coalescer wakes (R4–R8).

## Verificación
- [ ] `cargo test` y `cargo clippy --all-targets -- -D warnings`.
- [ ] Unit: `revise()` (vacío, cancelada, Done, InputRequired, pausa); `apply("mission_note")` con y sin busy; nota entregada una sola vez; tareas en curso intactas.
- [ ] E2E `tests/missions_e2e.py`: nota con turno en marcha → entregada en el siguiente turno sin cancelaciones.
- [ ] Vista previa: `ATC_SIZE=120x40 cargo test vista_previa -- --ignored --nocapture`.
- [ ] Revisión independiente (`revisor`) por los cambios de protocolo y persistencia.
