---
title: "Mejoras: relevo de sesión — 2026-12-15"
description: "Relevo automático de sesión: foco automático a la sesión nueva y cierre de la vieja; 18 hallazgos brutos, 14 tras deduplicar"
order: 74
---

# Mejoras: relevo de sesión — 2026-12-15

**Alcance**: `src/shared_sessions/relay.rs`, `src/shared_sessions.rs` (solo relevo), `crates/desktop-tauri/ui/src/features/chat/{relay.ts,RelayNotice.svelte,actions.ts}`, `lib/stores/sessions.svelte.ts` · **Lentes**: funcional, estructural, visual-ux · **Hallazgos**: 18 → 14 (6 altos · 5 medios · 3 bajos)
**Coste**: 3 agentes · ~231k tokens · ~4 min · ratio dedup 14/18
**Objetivo**: que la UI pase sola a la sesión nueva y que la vieja se cierre sola. Los hallazgos F1, F2/E1, V1, V3 y F3 lo cubren directamente.

## Resumen
Hoy el backend completa el relevo (`relay_finish`) y deja la vieja viva y enlazada. La UI no hace nada: el aviso calla en `done` y `upsert` no abre la pestaña nueva. La vieja solo se duerme tras 20 min ociosa. La mejora es pequeña en código pero tiene dos decisiones de diseño: cómo cerrar la vieja (hibernar o terminar) y cuándo enfocar la nueva (solo en `done`).

## Decisión pendiente (conflicto entre lentes)
- **Cerrar la vieja**: estructural (E1) propone extraer `Finish` y llamarlo en `relay_finish`. Funcional (F2) propone `hibernate`. **Recomendación: hibernar.** Libera el proceso, conserva hilo e historial, es reversible (cubre el «Deshacer» de V1) y no pausa la cola ni dispara «terminó». `Finish` la deja `Ended` y fuera del árbol, sin vuelta. Si no hay `resume`, dejarla viva y avisarlo (o `Finish`, si el usuario prefiere cerrar siempre).
- **Dónde**: cerrar en backend (sirve a todos los clientes y no depende de la UI); enfocar en UI (`activeId`/`openTabs` son estado de cliente). Misiones quedan fuera (E6): su relevo es por tarea y no hay sesión viva.

## Priorización
### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| E2/F1 | estructural, funcional | Al pasar la vieja a cerrada/`done`, abrir la nueva en el store; solo si la vieja era la activa; nunca por `relay.from` de la nueva ni en fallo | `ui/src/lib/stores/sessions.svelte.ts:91-98` |
| E1/F2 | estructural, funcional | Tras la nota de `relay_finish`, cerrar la vieja (hibernar si hay `resume` y está quieta) y publicar después | `src/shared_sessions/relay.rs:342-359`, `src/shared_sessions.rs:743-760` |

### Proyectos (impacto alto, esfuerzo M)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F3 | funcional | Guarda «quieta» en Handoff/Booting y antes de cerrar; si no está quieta, aplazar el cierre (el relevo ya está hecho). La cola de la vieja no migra | `relay.rs:273`, `relay.rs:342` |
| V1 | visual-ux | Aviso de «relevo hecho»: «Contexto relevado a «<label>». Deshacer» (reactiva la vieja) con el NoticeHost | `ui/src/features/chat/relay.ts:64`, `NoticeHost.svelte:36` |
| V4 | visual-ux | Fallo con «Reintentar», descarte y chip en pestaña/fila; nunca saltar ni cerrar en fallo | `relay.ts:63`, `RelayNotice.svelte:28`, `Tabs.svelte:41` |
| F6 | funcional | Tests antes de F1–F3: envío durante Handoff, vieja con cola/subagentes, fallo en Booting, foco solo en `done` | `src/shared_sessions.rs:2646`, `stores.test.ts` |

### Menores
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| E3 | estructural | `[sessions] relay_close_old` (bool) para desactivar el cierre; mover `HANDOFF_TIMEOUT`/`BOOT_TIMEOUT`/`SEND_RETRY` a config | `src/config.rs:295`, `relay.rs:23-27` |
| V2 | visual-ux | `role=status` siempre montado, cuenta atrás con `aria-hidden` y texto fijo para lectores; `aria-busy` en handoff | `RelayNotice.svelte:20-26` |
| V3 | visual-ux | Copy: «Paso a una sesión nueva en N s y cierro esta. Quedarme aquí» (depende de hibernar o terminar) | `relay.ts:60,62` |
| V5 | visual-ux | Nueva pestaña en el hueco de la vieja; `title` «Continúa «…»»; estilo `[data-relay='to']` (hoy sin CSS) | `Tabs.svelte:47,53`, `Tree.svelte:92` |
| V6 | visual-ux | Relevo manual: usar la misma gracia cancelable y avisar si el servicio lo rechaza | `AgentBar.svelte:86`, `actions.ts:93` |
| F4/F5/E5 | funcional, estructural | `self.saved[id]` → `get` y `relay_fail`; persistir el enlace al crear la nueva; no tragar `delete(&to)`; deduplicar copia de etiqueta | `relay.rs:296,343,363` |
| E4 | estructural | No auto-olvidar la vieja: `delete` exige sesión parada y rompe el enlace from/to. Cerrar sí, olvidar queda manual | `session-actions.ts:111-129` |

## Detalle por lente
### funcional
- **F1 La UI no pasa sola a la sesión nueva** — `sessions.svelte.ts:91` · alto/M/alta · CONFIRMADO (leí el `upsert`: solo gestiona `ended`).
  - Riesgo: la nueva sale con `relay.from` antes de `done` (`relay.rs:304`); enfocar ahí y fallar borra la nueva. Disparar solo en `done`.
- **F2 Cerrar la vieja hibernándola** — `shared_sessions.rs:755` · alto/M/alta · CONFIRMADO (`hibernate` existe y conserva hilo e historial; `Finish` en 1431-1441 deja `Ended`/`UserClosed`).
- **F3 Sin guarda de «quieta» en Handoff/Booting ni al cerrar** — `relay.rs:273` · alto/M/media · PLAUSIBLE.
- **F4 Pánico por índice y huérfana si el servicio cae a mitad** — `relay.rs:296` · medio/S/media · PLAUSIBLE (`self.saved[id]` también en 343, confirmado).
- **F5 Errores tragados al abortar en Booting** — `relay.rs:363` · medio/S/media · CONFIRMADO (`let _ = self.delete(&to)`).
- **F6 Sin cobertura del cierre ni de los fallos** — `shared_sessions.rs:2646` · medio/M/media · PLAUSIBLE.

### estructural
- **E1 Extraer `finish_session` y usarlo en `relay_finish`** — `shared_sessions.rs:1431` · alto/S/alta · CONFIRMADO. Alternativa descartada a favor de F2 salvo que no haya `resume`.
- **E2 Foco en el store, en un solo punto** — `sessions.svelte.ts:95-98` · alto/S/alta · CONFIRMADO. Hoy, al terminar la activa, `activeId = openTabs[0]`.
- **E3 Flag y tiempos fuera del código** — `config.rs:295`, `relay.rs:23-27` · medio/S/alta.
- **E4 Dos vías de cierre en UI** — `session-actions.ts:111-129` · medio/S/media.
- **E5 Duplicación en `relay.rs`** — `relay.rs:296-301` vs `343-346`, `363-366` · bajo/S/alta.
- **E6 Misiones: otro mecanismo, no tocar** — `mission_runtime.rs:702-707` · bajo/S/alta.

### visual-ux
- **V1 Sin estado «relevo hecho» ni vuelta** — `relay.ts:64` · alto/M/alta · CONFIRMADO (`relayNotice` devuelve `null` en `done`).
- **V2 `aria-live` defectuoso** — `RelayNotice.svelte:25-26,20` · medio/S/media · PLAUSIBLE.
- **V3 Copy sin decir qué pasará** — `relay.ts:60,62` · medio/S/alta.
- **V4 Fallo sin Reintentar y sin visibilidad en pestañas inactivas** — `relay.ts:63` · alto/M/media · PLAUSIBLE.
- **V5 Continuidad visual en pestañas y árbol** — `relay.ts:26-28`, `Tabs.svelte:47,53` · medio/S/media.
- **V6 Relevo manual sin confirmación ni feedback** — `AgentBar.svelte:86-88` · medio/S/media.

## No revisado
- Handler `Send`/`control` durante la fase Handoff; `restart` de sesiones `Ended`; `shared_sessions.rs:1780-1830`; tests 2640-2720.
- Render real y contraste en las 12 pieles; `persist/controller` (con cambios locales sin commit).
- Verificación ciega con `revisor` no ejecutada: F3, F4, V2, V4 quedan PLAUSIBLE.

## Notas de integración
- `sessions.svelte.ts`, `persist/*`, `config.rs`, `settings/catalog.rs` y `config.example.toml` tienen cambios locales sin commit: aislar en worktree `feat/relevo-auto` antes de implementar.
- El cambio de protocolo/servicio exige reiniciar el servicio.
