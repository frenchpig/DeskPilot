---
title: "Mejoras: servicio — ciclo de vida de sesiones — 2026-11-18"
description: "Auditoría de liveness, persistencia, transporte y motivo de fin de las sesiones del servicio; 22 hallazgos tras deduplicar."
order: 73
---

# Mejoras: servicio — ciclo de vida de sesiones — 2026-11-18

**Alcance**: `src/{shared_sessions,host,backend,codex,cursor,service,bridge}.rs`, `crates/protocol/src/lib.rs`, `crates/desktop-tauri/src-tauri/src/{service_notice,diag,sync}.rs`, `transport/{stdio,supervisor}.rs`, `crates/desktop-tauri/ui/src/{lib/unseen.svelte.ts,lib/stores/sync.ts,features/shell/{phase,mascot}.ts,styles/primitives.css}` · **Lentes**: funcional (liveness), datos (persistencia), observabilidad (con sonnet en lugar de haiku), funcional-flujos (transporte servicio↔UI) · **Hallazgos**: 31 brutos → 22 tras deduplicar (8 altos · 10 medios · 4 bajos)
**Coste**: 4 analistas (~370k tokens de subagentes) · ratio dedup 22/31

## Resumen
Las dos quejas del usuario tienen causa en el código.
(1) **«Busy eterno»**: cuando el agente muere, la sesión pasa a `Interrupted`, pero la vista no se sanea (`busy`, `pending`, `queued`, `active_agents`). Ese saneo solo existe al cargar desde disco. Además, no hay detección de cuelgues, y la UI conserva el último estado `busy` aunque el enlace con el servicio esté caído.
(2) **«Error» tras cerrar la app o reiniciar**: SIGTERM/SIGHUP no deja constancia del apagado ordenado. Al reabrir, toda sesión no `Ended` pasa a `Interrupted`, sin motivo, y la UI pinta `interrupted` como fallo (color de peligro, aspa, aviso y sonido «fail»). Después de una caída, encima, anuncia «reanudando sesiones» aunque no reanuda ninguna.
Las mejoras de mayor valor son: sanear la vista al salir el hijo (F4), registrar el apagado ordenado (D1) y añadir un motivo de fin tipado de punta a punta (F2).

## Priorización
### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F4 | funcional | Sanear la vista (`busy`, `pending`, `queued`, `active_agents`) también cuando el hijo sale, no solo al cargar | `src/shared_sessions.rs:852` |
| O1 | observabilidad + funcional-flujos | No tratar `interrupted` como fallo (color, mascota, aviso y sonido) cuando la causa es un reinicio o un apagado | `crates/desktop-tauri/ui/src/lib/unseen.svelte.ts:59` |
| D1 | datos + observabilidad | Ante SIGTERM/SIGHUP, también en mitad de un drain, llamar a `mark_resume_on_start` y `mark_graceful` antes del `flush` | `src/service.rs:364` |
| O3 | observabilidad | No anunciar «reanudando sesiones» cuando el servicio volvió tras una caída | `crates/desktop-tauri/src-tauri/src/service_notice.rs:91` |
| FF1 | funcional-flujos | Mostrar las fases como «desconocidas» mientras el enlace está caído u offline | `crates/desktop-tauri/ui/src/lib/stores/sync.ts:77` |

### Proyectos (impacto alto, esfuerzo M/L)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F2 | funcional + observabilidad | Motivo de fin tipado (`end_reason`) de punta a punta: hijo → `Saved` → `SessionSummary` → UI | `src/host.rs:34` |
| F1 | funcional | Detección de cuelgue: `last_output` por sesión, `try_wait` y aviso «sin respuesta», sin matar | `src/shared_sessions.rs:840` |
| FF3 | funcional-flujos | Que un `status` lento del servicio no corte los pings del puente | `src/bridge.rs:580` |

### Menores
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F3 | funcional | Detectar la muerte del hijo también por `try_wait`, no solo por EOF | `src/host.rs:175` |
| F5 | funcional | No hacer `wait()` con el mutex tomado en Cursor | `src/cursor.rs:798` |
| F6 | funcional | El interrupt de Cursor mata solo el pid, y un `cut_short` antiguo puede bajar el busy del turno nuevo | `src/cursor.rs:888` |
| O2 | observabilidad | Log de ciclo de vida por sesión; rotar `service.log` y `desktop.log` en vez de borrarlos | `src/backend.rs:160` |
| FF4 | funcional-flujos | Descartar el cursor del tablero de misiones al cambiar de instancia | `crates/desktop-tauri/src-tauri/src/sync.rs:652` |
| FF5 | funcional-flujos | Que la suspensión del equipo no se trate como caída del enlace | `crates/desktop-tauri/src-tauri/src/transport/stdio.rs:404` |
| D4 | datos | Mantener en disco el plan de reanudación hasta que se cumpla | `src/shared_sessions.rs:100` |
| D5 | datos | Que un historial corrupto aísle esa sesión en vez de tumbar el arranque | `src/shared_sessions.rs:331` |
| D2 | datos | fsync del directorio en `write_atomic`, limpieza de `.tmp` y persistir al momento cada cambio de estado | `src/store.rs:118` |
| D6 | datos | Soltar el lock después de cerrar los hijos | `src/service.rs:522` |
| D3 | datos | Detectar la suspensión en el servicio por salto de reloj de pared | `src/service.rs:428` |
| FF6 | funcional-flujos | Avisar al cerrar la app con sesiones busy; revisar el keepalive de WSL | `src/bridge.rs:556` |

## Detalle por lente

### funcional (liveness)
- **F4 Al morir el hijo, la vista sigue «trabajando»: es la causa directa del busy eterno** — `src/shared_sessions.rs:852` · impacto alto / esfuerzo S / confianza alta · CONFIRMADO
  - Evidencia: la rama de salida (`src/shared_sessions.rs:852-859`) pone `Interrupted`, limpia `interactions` y llama a `interrupt_saved_agents`. No toca `view.busy`, `pending`, `pending_ask`, `queued` ni `summary.active_agents`. Ese saneo solo se hace al cargar desde disco (`src/shared_sessions.rs:363-367`). Los paneles y el chat siguen mostrando el turno activo.
  - Propuesta: extraer el saneo de `open` a una función, por ejemplo `settle_dead_session(&mut Saved)`, y llamarla desde ambos sitios. Poner `active_agents = 0`.
  - Verificar: test con un binario falso que emite el inicio de un turno y sale con código 1; tras `until(...)`, la vista debe tener `busy == false`, `pending == null` y `active_agents == 0`. Hoy `busy` sigue a `true`.
  - Riesgo: ninguno relevante.
- **F1 Sin detección de cuelgue: un agente vivo y mudo deja la sesión en `Busy` para siempre** — `src/shared_sessions.rs:840` · impacto alto / esfuerzo M / confianza alta · CONFIRMADO
  - Evidencia: la única forma de cerrar una sesión viva en `tick` es `HostMsg::Exited` o que el canal se desconecte (`src/shared_sessions.rs:840-844`). Buscar `watchdog|stall|last_output|last_event|silence` en `shared_sessions.rs`, `session.rs`, `host.rs`, `codex.rs` y `cursor.rs` no devuelve nada.
  - Propuesta: guardar `last_output: Instant` en `Live` (eventos y stderr) y añadir `ChildProc::is_running()` con `try_wait`. En `tick`, si una sesión `Busy` pasa N segundos sin señal (umbral en `config.toml`), publicar «sin respuesta desde hh:mm» y ofrecer «Forzar cierre». No matar automáticamente.
  - Verificar: binario falso que emite el inicio del turno y duerme; con un reloj inyectado, debe aparecer el aviso sin que el estado cambie en falso.
  - Riesgo: herramientas largas legítimas. El umbral debe ser holgado y solo informativo.
- **F2 El aviso de salida no lleva código ni señal; cualquier fin acaba en `Interrupted`** — `src/host.rs:34` · impacto alto / esfuerzo M / confianza alta · CONFIRMADO
  - Evidencia: `HostMsg::Exited` no lleva datos (`src/host.rs:28-35`). La salida del hijo marca `Interrupted` (`src/shared_sessions.rs:856`), y la reapertura tras un reinicio hace lo mismo (`src/shared_sessions.rs:347-349`). `SessionStatus` no tiene estado de error ni motivo (`crates/protocol/src/lib.rs:43-50`), y `SessionSummary` no tiene campo de causa (`crates/protocol/src/lib.rs:53-66`). En Codex, `Exited` se envía sin esperar al stderr (`src/codex.rs:536`) porque usa `forward_stderr` (`src/codex.rs:558`) en lugar de `forward_stderr_then`, que sí usa Claude (`src/host.rs:173`). Las últimas líneas de error de Codex pueden llegar después del fin o perderse.
  - Propuesta: `HostMsg::Exited { code, signal, stderr_tail }`; Codex con `forward_stderr_then`. Añadir `end_reason` con `#[serde(default)]` en `Saved` y `SessionSummary`, con los valores `agent_exit_ok | agent_crash | service_shutdown | service_restart | user_closed | resume_failed | unknown`. Exponerlo en el mirror TS y en `StatusMark`.
  - Verificar: binarios falsos que salen con código 1 y por SIGKILL deben dar motivos distintos. Un `sessions.json` antiguo debe cargar como `unknown`. En Codex, el stderr debe llegar antes de `Exited`.
  - Riesgo: es un cambio de protocolo. Hay que versionar `PROTOCOL` y reiniciar el servicio.
- **F3 La muerte del hijo solo se ve si el lector recibe EOF** — `src/host.rs:175` · impacto medio / esfuerzo S / confianza baja · PLAUSIBLE
  - Evidencia: el lector de Claude itera con `lines().map_while(Result::ok)` (`src/host.rs:175`): corta en silencio ante una línea que no es UTF-8 y no informa del motivo. Si un nieto (MCP, shell) hereda stdout, el EOF no llega aunque el agente haya muerto; esto último es una hipótesis no reproducida.
  - Propuesta: vigilar con `try_wait` desde `tick` (lo mismo que en F1) y leer con el lector acotado que ya existe en el puente (`src/bridge.rs:628-637`), tolerando líneas que no son UTF-8.
  - Verificar: binario falso que lanza `sleep 600 &` heredando stdout y sale; la sesión debe cerrarse en pocos segundos. Otro que emite bytes no UTF-8 no debe cortar la lectura.
- **F5 Cursor espera al hijo con el mutex tomado** — `src/cursor.rs:798` · impacto bajo / esfuerzo S / confianza media · PLAUSIBLE
  - Evidencia: `c.wait()` se ejecuta dentro de `child.lock()` (`src/cursor.rs:798-801`). Si el hijo tarda en salir, cualquier otro hilo que necesite el slot, como interrupt o envío, se bloquea. No se comprobó si eso alcanza al `tick` del servicio.
  - Propuesta: hacer `take()` del hijo, soltar el lock y luego `wait()`.
  - Verificar: binario falso que ignora el cierre durante 5 s; un interrupt concurrente debe responder en menos de 100 ms.
- **F6 El interrupt de Cursor mata solo el pid, y un `cut_short` antiguo puede cerrar el turno nuevo** — `src/cursor.rs:888` · impacto bajo / esfuerzo S / confianza baja · PLAUSIBLE
  - Evidencia: `c.kill()` actúa solo sobre el pid (`src/cursor.rs:888`), así que los nietos pueden sobrevivir. `cut_short` se emite al final del hilo (`src/cursor.rs:808`) sin comprobar `my_gen`: si ya arrancó otro turno, podría bajar su busy (hipótesis).
  - Propuesta: matar el grupo de procesos, como hace `kill_mission_group` en `backend.rs`, y emitir `cut_short` solo si `g == my_gen`.
  - Verificar: interrupt seguido de un envío inmediato; el busy del turno nuevo debe mantenerse.

### datos (persistencia y reanudación)
- **D1 Un SIGTERM/SIGHUP (cerrar la app, apagar el equipo) deja las sesiones como si hubieran fallado** — `src/service.rs:364` · impacto alto / esfuerzo S / confianza alta · CONFIRMADO
  - Evidencia: el manejador solo activa `STOP_SIGNALED` (`src/service.rs:364-366`). El bucle lo trata como `stop` (`src/service.rs:428`) y termina con `sessions.flush()` (`src/service.rs:515`), que solo escribe lo pendiente (`src/shared_sessions.rs:893-896`). Las misiones sí distinguen la salida ordenada de una caída: `recover_missions(&mut store, graceful_exit)` (`src/service.rs:516`, bandera en `src/service.rs:419`). Las sesiones no. `mark_resume_on_start` solo se usa en el drain (`src/shared_sessions.rs:421-433`). Después, `ChildProc::drop` mata a los hijos (`src/backend.rs:160-165`), y al reabrir todo lo que no está `Ended` pasa a `Interrupted` (`src/shared_sessions.rs:347-349`).
  - Evidencia adicional (lente datos): la rama del drain va condicionada con `filter(|_| !stop)` (`src/service.rs:473`), así que una señal que llegue en mitad de un drain también se salta `mark_resume_on_start` y `mark_graceful` (`src/service.rs:476-481`). El test `a_crash_without_the_flag_does_not_resume_by_itself` (`src/shared_sessions.rs:2262`) fija el comportamiento actual.
  - Propuesta: en la parada por señal, también durante un drain, y antes de `flush`, llamar a `mark_resume_on_start` y `mark_graceful`. Un `stop` explícito queda como cierre de usuario. Además, o mientras no exista eso, poner `end_reason = service_shutdown` (y `resume_turn_cut` si el turno estaba activo) en las sesiones vivas y llamar a `persist`. En `open`, conservar ese motivo y reservar `unknown` para las sesiones que estaban vivas sin marca, que es la señal real de caída o kill -9.
  - Verificar: abrir con una sesión viva, simular la ruta de `STOP_SIGNALED`, reabrir y comprobar `end_reason == service_shutdown`. Sin la marca, el resultado debe ser `unknown`.
  - Riesgo: reanudar al arrancar tras cerrar sesión en el sistema puede relanzar agentes que el usuario no espera; acotarlo con el límite de sesiones activas.
- **D4 El plan de auto-reanudación vive solo en RAM; sus marcas se borran en el primer persist** — `src/shared_sessions.rs:100` · impacto medio / esfuerzo M / confianza alta · CONFIRMADO
  - Evidencia: `take_resume_plan` limpia `resume_on_start` y `resume_turn_cut` (`src/shared_sessions.rs:104-105`), y `open` persiste enseguida (`src/shared_sessions.rs:392`). Si el servicio nuevo muere antes de lanzar las reanudaciones, que van escalonadas y con reintentos, esas sesiones quedan `Interrupted` y sin marca.
  - Propuesta: conservar la marca en disco hasta que `restart` tenga éxito o se agoten los reintentos, con un contador persistido que evite bucles.
  - Verificar: `mark_resume_on_start`, reabrir y soltar sin `tick`, y reabrir otra vez: `resume_queue` debe seguir conteniendo la sesión. Hoy está vacía.
- **D5 Un historial corrupto o ausente impide arrancar el servicio** — `src/shared_sessions.rs:331` · impacto medio / esfuerzo M / confianza media · PLAUSIBLE
  - Evidencia: `open` llama a `session_archive::load(...)` con `?` (`src/shared_sessions.rs:331`) y aborta si `visible_after` supera la longitud del historial (`src/shared_sessions.rs:339-340`). Una sola sesión dañada tumba el arranque de todas (`src/session_archive.rs:45-50`).
  - Propuesta: aislar la sesión: renombrar el archivo a `.corrupt`, transcript vacío, `Interrupted` con un mensaje de error en el chat, y continuar con las demás.
  - Verificar: borrar `history-<id>.jsonl` de una sesión; `Sessions::open` debe devolver `Ok` y conservar las demás.
- **D2 Durabilidad: `write_atomic` no hace fsync del directorio y deja `.tmp` huérfanos** — `src/store.rs:118` · impacto medio / esfuerzo S / confianza media · CONFIRMADO
  - Evidencia: hace `sync_all` del temporal y `rename`, pero no fsync del directorio padre (`src/store.rs:134-137`). El temporal lleva el pid en el nombre (`src/store.rs:123`) y nadie lo limpia si el proceso muere antes del rename. El estado de las sesiones va con debounce de ≥3 s (memoria del proyecto); el transcript sí se escribe en cada tick y antes de `sessions.json` (`src/shared_sessions.rs:1405-1408`).
  - Propuesta: fsync del directorio tras el rename, barrer los `*.tmp` obsoletos en `open` y llamar a `persist_now` en cada cambio de `SessionStatus`.
  - Verificar: crear `sessions.json.<pid muerto>.tmp`; `open` debe borrarlo. En `tick`, `Busy→Idle` debe activar `persist_now`.
- **D6 El lock del servicio se suelta antes de cerrar los hijos** — `src/service.rs:522` · impacto bajo / esfuerzo S / confianza baja · PLAUSIBLE
  - Evidencia: `drop(lock)` (`src/service.rs:522`) ocurre antes del drop implícito de `sessions`, que es el que mata a los hijos, aunque el docblock de `serve` dice que el lock vive hasta cerrar procesos. Solo afecta a un `service start` concurrente.
  - Propuesta: `drop(sessions)` explícito antes de `drop(lock)`.
  - Verificar: es difícil de observar (carrera); revisión de código.
- **D3 La suspensión del equipo no se distingue de una caída en el servicio** — `src/service.rs:428` · impacto medio / esfuerzo M / confianza baja · PLAUSIBLE
  - Evidencia: el bucle solo distingue `stop`, drain y señal; no hay manejo de suspensión. Es una hipótesis: no se comprobó el efecto real de una suspensión de WSL sobre los hijos.
  - Propuesta: detectar el salto de reloj de pared entre ticks, comprobar `try_wait` de todos los hijos y etiquetar las muertes como `system_suspend`.
  - Verificar: con un reloj inyectado, avanzar 10 min entre dos `tick`; no debe quedar ninguna sesión `Busy` con el hijo muerto.

### observabilidad
- **O1 La UI presenta `interrupted` como fallo, también tras un reinicio** — `crates/desktop-tauri/ui/src/lib/unseen.svelte.ts:59` · impacto alto / esfuerzo S / confianza alta · CONFIRMADO (fusiona FF2)
  - Evidencia: cualquier paso a `interrupted` emite `fail` (`crates/desktop-tauri/ui/src/lib/unseen.svelte.ts:59`, `:65`, `:74`), y `App.svelte` lo convierte en sonido sin consultar la fase del servicio (`crates/desktop-tauri/ui/src/App.svelte:49`). La mascota pasa a `killed` (`crates/desktop-tauri/ui/src/features/shell/mascot.ts:18`). El estado se pinta con `--danger` y un aspa (`crates/desktop-tauri/ui/src/styles/primitives.css:108`, `:114`).
  - Propuesta: mientras no exista F2, no emitir `fail` si la fase del servicio no es la normal o si el enlace cayó desde la lectura anterior, y usar un tono neutro para `interrupted`. Con F2, reservar `--danger` para `agent_crash` y `resume_failed`.
  - Verificar: en `unseen.test.ts`, `idle → interrupted` con la fase `updated` no debe emitir `fail` (hoy lo emite); con `end_reason: agent_crash`, sí.
- **O3 Tras una caída del servicio, la UI anuncia «reanudando sesiones» aunque no se reanuda ninguna** — `crates/desktop-tauri/src-tauri/src/service_notice.rs:91` · impacto alto / esfuerzo S / confianza alta · CONFIRMADO
  - Evidencia: cualquier cambio de instancia sin drain pasa a `Updated` (`crates/desktop-tauri/src-tauri/src/service_notice.rs:87-92`), cuyo contrato es «las sesiones vivas se reanudan solas» (`crates/desktop-tauri/src-tauri/src/service_notice.rs:27`). La UI muestra «Servicio actualizado; reanudando sesiones.» (`crates/desktop-tauri/ui/src/lib/stores/connection.svelte.ts:12`). Pero una caída sin la bandera no reanuda nada (`src/shared_sessions.rs:2262`).
  - Propuesta: que `status` exponga `start_cause` (`graceful_restart | after_crash | fresh`) y que solo `graceful_restart` dé `Updated`. Tras una caída, mostrar «El servicio se reinició tras una caída; N sesiones quedaron interrumpidas».
  - Verificar: test de `ServiceWatch` en el que un cambio de instancia con `after_crash` no produce `Updated`.
- **O2 Hijos matados sin rastro y logs que se pierden** — `src/backend.rs:160` · impacto medio / esfuerzo S / confianza alta · CONFIRMADO
  - Evidencia: `Drop for ChildProc` descarta el resultado de `kill()` y `wait()` (`src/backend.rs:160-165`). `Drop for Sessions` solo hace `eprintln` (`src/shared_sessions.rs:1437-1440`). El stderr del hijo va a `provider_note` (`src/shared_sessions.rs:835-838`). `service.log` recibe solo el stderr del servicio, sin rotación (`src/service.rs:225-233`). `desktop.log` se borra entero al pasar de 256 KiB (`crates/desktop-tauri/src-tauri/src/diag.rs:11`, `:30-33`), y `spawn_link_log` ignora los errores de escritura (`crates/desktop-tauri/src-tauri/src/diag.rs:44`).
  - Propuesta: una línea estructurada por evento de ciclo de vida (`spawn pid`, `exit code/signal`, `killed_by_drop`, `resume ok/fail`, `shutdown reason`) con el id de sesión; guardar las últimas N líneas de stderr en `Saved`; rotar los logs a `.1` en vez de borrarlos.
  - Verificar: un binario falso que sale con código 3 deja el código y la última línea de stderr en el log. Al superar el límite, debe existir `desktop.log.1`.

### funcional-flujos (servicio↔UI)
- **FF1 La UI conserva el último `busy` mientras el enlace está caído** — `crates/desktop-tauri/ui/src/lib/stores/sync.ts:77` · impacto alto / esfuerzo S / confianza alta · CONFIRMADO
  - Evidencia: el mensaje `status` solo actualiza `connection` (`crates/desktop-tauri/ui/src/lib/stores/sync.ts:77`). `phaseOf` deriva la fase solo del estado y de los pendientes, sin tener en cuenta el enlace (`crates/desktop-tauri/ui/src/features/shell/phase.ts:28-29`).
  - Propuesta: una fase derivada «desconocida» cuando el enlace está en `reconnecting` u `offline`, que atenúe `busy`/`waiting` hasta el siguiente resync.
  - Verificar: vitest con `sessions.set([busy])`, luego `status: offline`; la fase no debe ser `busy`. Hoy lo es.
  - Riesgo: parpadeo en cortes breves; aplicarla solo fuera de `connected`.
- **FF3 Un `status` lento del servicio corta los pings del puente** — `src/bridge.rs:580` · impacto medio / esfuerzo M / confianza media · PLAUSIBLE
  - Evidencia: `housekeeping_loop` envía el ping y luego llama a `retire_if_stale` en el mismo hilo (`src/bridge.rs:580-586`). Ese chequeo hace una llamada al servicio que puede tardar hasta 45 s (`crates/client/src/lib.rs:54`), mientras el watchdog del escritorio cierra el enlace al pasar `stale_after` sin tramas (`crates/desktop-tauri/src-tauri/src/transport/stdio.rs:404-405`).
  - Propuesta: separar el ping en su propio hilo, o dar al chequeo un timeout corto (≤3 s) y tratar el fallo como «no sé».
  - Verificar: transporte falso cuyo `status` duerme 40 s; debe haber al menos 3 pings en 35 s.
- **FF4 El tablero de misiones queda «al día» tras reiniciar el servicio** — `crates/desktop-tauri/src-tauri/src/sync.rs:652` · impacto medio / esfuerzo S / confianza media · PLAUSIBLE
  - Evidencia: `mission_board` aparca la espera mientras `activity >= activity_seq` (`src/service.rs:566`). `activity_seq` vuelve a 0 en una instancia nueva (`src/mission_runtime.rs:63`), y el cliente reenvía su cursor antiguo (`crates/desktop-tauri/src-tauri/src/sync.rs:652-655`).
  - Propuesta: borrar `seen` al cambiar de instancia, o incluir la instancia en el cursor.
  - Verificar: con `{revision: R, activity: 120}` y `activity_seq = 0`, la espera no debe aparcarse.
- **FF5 La suspensión del equipo se trata como caída del enlace** — `crates/desktop-tauri/src-tauri/src/transport/stdio.rs:404` · impacto medio / esfuerzo M / confianza baja · PLAUSIBLE
  - Evidencia: el watchdog compara el tiempo transcurrido desde la última trama (`crates/desktop-tauri/src-tauri/src/transport/stdio.rs:403-405`), y el supervisor pasa a `Down` tras `down_after` intentos (`crates/desktop-tauri/src-tauri/src/transport/supervisor.rs:266`). Es una hipótesis que al reanudar venzan todos los plazos a la vez; no se verificó si `Instant` cuenta el tiempo suspendido.
  - Propuesta: ante un salto grande de reloj, reconectar sin contar intentos, hacer un snapshot completo y no mostrar «offline».
  - Verificar: tokio con `start_paused`; avanzar 40 s sin tramas debe dar `Reconnecting` con `attempt = 0`, no `Down`.
- **FF6 Cerrar la app con sesiones busy no avisa; posible caída del servicio en WSL** — `src/bridge.rs:556` · impacto medio / esfuerzo M / confianza baja · PLAUSIBLE (refutado en parte)
  - Evidencia: al recibir EOF, el puente espera `drain_grace` y no toca el servicio (`src/bridge.rs:556`). El analista afirmaba que el servicio se lanza sin `setsid`; es **falso**: `ensure_at` llama a `detach_session` (`src/service.rs:234`), que hace `setsid` (`src/service_restart.rs:150-152`). Sigue abierta la hipótesis de que WSL2 apague la distro al quedarse sin `wsl.exe` y mate al servicio y a los agentes.
  - Propuesta: al cerrar con sesiones `Busy`, avisar u ofrecer «seguir en segundo plano», y documentar o comprobar el keepalive de WSL (`vmIdleTimeout`).
  - Verificar: test manual en WSL: cerrar la app con una sesión busy y comprobar que `status` sigue respondiendo pasados unos minutos.

## Conflictos entre lentes
- F1 (watchdog) frente a herramientas largas legítimas: empezar como indicador; la muerte efectiva la detectan F3 y F4 con `try_wait`.
- O1 y FF2 (silenciar `fail` en reinicios) frente al riesgo de ocultar un fallo real que coincida con un reinicio: aplicarlo como medida temporal y sustituirlo por `end_reason` (F2).
- D2 (persistir en cada cambio de estado) frente al debounce: los cambios de estado son poco frecuentes y el coste es asumible.

## Orden recomendado
1. **F4**: sanear la vista al salir el hijo. Elimina la mayor parte del «busy eterno» con un cambio pequeño.
2. **O1 + O3 + FF1**: presentación. Acaban con el falso «error» tras cerrar la app, el aviso falso de reanudación y los busy obsoletos mientras el enlace está caído.
3. **D1**: registrar el apagado ordenado reutilizando la idea de `graceful_exit`.
4. **F2**: motivo de fin en el protocolo, con stderr ordenado también en Codex. Unifica O1, O3 (`start_cause`), D1 y D3.
5. **F1 + F3**: detección de cuelgue y de muerte por `try_wait`.
6. **O2, FF3, FF4**: log de ciclo de vida, ping independiente y cursor del tablero.
7. **D4, D5, D2**: reanudación duradera, arranque tolerante a historiales dañados y durabilidad.
8. **F5, F6, D3, D6, FF5, FF6**: robustez de Cursor, durabilidad y suspensión.

## No revisado / supuestos
- Las 4 lentes están integradas. El coordinador comprobó las citas principales de cada una; el analista de datos fusionó su D1 (motivo de fin) con F2 y su D2 con D1.
- La lente datos verificó que no quedan agentes huérfanos al morir el servicio: hay `PR_SET_PDEATHSIG` (`src/host.rs:118`) y el drop de `ChildProc` los mata.
- Los hallazgos de las lentes funcional y funcional-flujos se integraron tras comprobar sus citas principales. FF6 se refutó en parte (`setsid` sí existe). F3, F5, F6, FF3–FF6, D2 y D3 son hipótesis verificables con binarios o transportes falsos; no se reprodujeron.
- No se revisaron `transport/{unix,wsl,mod}.rs`, `delta_loop` de `sync.rs`, `StatusMark` ni las pestañas, el cierre de la app Tauri ni el orden entre `Interrupted` y la reanudación.
- No se ejecutaron tests.
