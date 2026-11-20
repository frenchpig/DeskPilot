---
title: "Mejoras: preguntas del chat y subagentes — 2026-11-16"
description: "Preguntas del agente en el chat lateral y visualización de subagentes; 15 hallazgos tras deduplicar."
order: 71
---

# Mejoras: preguntas del chat y subagentes — 2026-11-16

**Alcance**: `crates/desktop-tauri/ui/src/features/chat` (ChatView, QuestionForm, interactions, SwarmLive) y `features/panels` (SwarmBox, SwarmAgent, SwarmHistory, AgentInspector, Gantt) · **Lentes**: visual-ux, funcional, accesibilidad · **Hallazgos**: 18 → 15 (7 altos · 7 medios · 1 bajo)
**Coste**: 3 agentes · ≈204k tokens de subagentes · ≈5 min · ratio dedup 0,83
**Prototipo**: `prototypes/chat-subagentes/index.html`

## Resumen
Las preguntas viven en el dock inferior del chat (`max-height: 30%`), donde la cabecera y las acciones fijas dejan sitio para apenas una opción. Además, Esc las cancela desde cualquier foco, incluido el compositor. Los subagentes solo se ven mientras trabajan: si uno falla, desaparece sin aviso. Tampoco muestran el tipo, el tiempo ni la herramienta. En el panel, los mismos agentes aparecen dos veces (Gantt y lista).
Las tres mejoras de mayor valor: (1) sacar las preguntas a una **hoja propia** sobre el chat, con una pregunta por paso y opciones grandes; (2) acotar Esc y gestionar el foco; (3) sustituir la tira viva por un **árbol de subagentes** que conserve los terminados y fallidos.

## Priorización

### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F1 | funcional, accesibilidad (A1) | Esc solo con foco dentro de la pregunta; no cancelar si hay respuestas a medias sin confirmar | `features/chat/QuestionForm.svelte:37-45` |

### Proyectos (impacto alto, esfuerzo M/L)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| V1 | visual-ux | Hoja de preguntas sobre el chat (no modal de app), minimizable a un chip en el dock | `features/chat/ChatView.svelte:269` |
| V2 | visual-ux, accesibilidad (A3) | Una pregunta por paso, opciones como tarjetas de 44 px, «Otra…» como opción, atajos 1-9, paso de revisión | `features/chat/QuestionForm.svelte:48-118` |
| A2 | accesibilidad | Foco inicial en la primera opción, anuncio «El agente pregunta…», «1 de N» y restauración del foco al cerrar | `features/chat/ChatView.svelte:72-80` |
| V4 | visual-ux, funcional (F5) | Árbol de subagentes: fichas plegadas + ticker; desplegado con orquestador y conectores, tiempo vivo, herramienta y tokens | `features/chat/SwarmLive.svelte:74-111` |
| F5 | funcional | Conservar los subagentes terminados o fallidos con su estado hasta cerrarlos (hoy `done === null` los oculta) | `features/chat/ChatView.svelte:60` |

### Menores
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F2 | funcional | Borrador por `session+id` para no perder lo respondido al cambiar de sesión o de revisión | `features/chat/ChatView.svelte:219` |
| F3 | funcional | Claves por índice en las opciones, `key` deduplicadas, aviso con 0 preguntas, separador no ambiguo | `features/chat/interactions.ts:129-166` |
| F4 | funcional, visual-ux (V3) | Propagar `preview` y notas por opción y pregunta (Rust `ask.rs` → `QuestionView`); listar los pendientes | `features/chat/interactions.ts:100-110` |
| A4 | accesibilidad | Una sola live region agregada con debounce para las altas y bajas de subagentes | `features/chat/SwarmLive.svelte:66-91` |
| A5 | accesibilidad | Mascota con `aria-hidden`, estado traducido, «Ver» coherente con su `aria-label` y lista enfocable | `features/panels/SwarmAgent.svelte:22-37` |
| V5 | visual-ux | SwarmBox: una sola lista con la pista de Gantt por fila, chips de resumen e Historial al pie | `features/panels/SwarmBox.svelte:33-49` |
| V6 | visual-ux | Un único módulo de estado (glifo, tono y etiqueta) para Gantt, History, Inspector y SwarmLive; el inspector como maestro-detalle | `features/panels/SwarmHistory.svelte:10` |
| F6 | funcional | Claves duplicadas en SwarmHistory; el modelo no lleva `parent`/`model` (`agent_json` no los emite) | `features/panels/SwarmHistory.svelte:46` |
| A6 | accesibilidad | Toggle del swarm con `aria-disabled` y el motivo visible en vez de `disabled` + title | `features/chat/SwarmLive.svelte:68` |

## Detalle por lente
### visual-ux
- **V1 Hoja de preguntas** — `ChatView.svelte:269` · alto/M/media · CONFIRMADO (dock `max-height: 30%` con cabecera y acciones fijas)
  - Propuesta: `<section>` absoluta dentro de `.chat` (inset `--space-2`, `--surface-2`, `--pane-radius`), sin bloquear la app. Cabecera con título, «1 de 3» y Minimizar. Cuerpo con scroll propio. Pie fijo con Atrás · Siguiente/Enviar · Descartar. Minimizada se convierte en un chip de 44 px en el dock. A partir de 640 px, dos columnas (opciones | vista previa).
  - Riesgo: `Dialog.svelte` (modal de 760 px) no sirve porque tapa el contexto.
- **V2 Interior de la pregunta** — `QuestionForm.svelte:55-118` · alto/M/media · PLAUSIBLE
  - Propuesta: chip `header` y pregunta en `--fs-3`. Opciones como tarjetas a todo el ancho: etiqueta en 600, descripción atenuada y marca a la derecha. La opción elegida lleva `--accent` y `--accent-soft`. «Otra…» abre un textarea; las secretas usan password con ojo. 1-9 elige y Enter avanza; con varias preguntas hay un paso «Revisar».
- **V3 Vista previa** — fusionado en F4.
- **V4 Árbol de subagentes** — `SwarmLive.svelte:74-111` · alto/M/media · PLAUSIBLE
  - Propuesta: plegado como fichas de 28 px por agente (anillo al trabajar, ✓ ok, ▲ aviso, ✕ fallo) más un ticker «Explorador · rg «SwarmLive» · 0:42». Desplegado como árbol con la fila del orquestador e hijos con conector, cada uno en dos líneas: estado, título y tiempo; herramienta en mono y chips de tools·tokens. Los errores se fijan arriba y los terminados quedan atenuados.
- **V5 SwarmBox duplicado** — `SwarmBox.svelte:33-49` · medio/M/media · PLAUSIBLE
- **V6 Estados dispersos** — `SwarmHistory.svelte:10`, `AgentInspector.svelte:13`, `Gantt.svelte:17` · medio/M/alta · PLAUSIBLE

### funcional
- **F1 Esc global** — `QuestionForm.svelte:37-45` · alto/S/alta · CONFIRMADO (solo excluye `dialog[open]`; desde el compositor deniega la pregunta)
- **F2 Borrador perdido** — `ChatView.svelte:219` · medio/M/alta · PLAUSIBLE
- **F3 Entradas degeneradas** — `interactions.ts:129-166` · medio/S/alta · PLAUSIBLE. Riesgo: `answers` es un contrato de Rust (`AskForm::answers`).
- **F4 Preview y notas** — `interactions.ts:100-110` · medio/M/media · CONFIRMADO (`QuestionOption` solo tiene `label`/`description`). Falta confirmar el payload real del agente.
- **F5 Fallos que desaparecen** — `ChatView.svelte:60` · alto/M/alta · CONFIRMADO (`filter((a) => a.done === null)`)
- **F6 Claves y modelo** — `SwarmHistory.svelte:46` · medio/S/media · PLAUSIBLE

### accesibilidad
- **A1** — fusionado en F1.
- **A2 Foco y anuncio** — `ChatView.svelte:72-80` · alto/M/alta · PLAUSIBLE. La nueva hoja debe ser `role=dialog` no modal (o `alertdialog`), con `aria-labelledby`/`-describedby`, y no debe robar el foco mientras se escribe.
- **A3** — fusionado en V2 (el hint `aria-live` es ruidoso; «Otra» queda fuera del grupo; falta `aria-keyshortcuts`).
- **A4, A5, A6** — ver Menores.

## Conflictos entre lentes
- **Hoja que toma el foco (A2) vs. no interrumpir al que escribe**: robar el foco solo si el compositor está vacío; si no, anunciar y mostrar el chip.
- **Mostrar más datos por subagente (F5/V4) vs. densidad del panel estrecho**: plegado por defecto (fichas + ticker) con un tope de 3 filas vivas visibles; el resto en «+N».
- **Modelo padre→hijo y modelo por agente (V4, F6)**: requiere ampliar `agent_json` en Rust. El prototipo lo muestra, pero la primera iteración puede omitirlo.

## No revisado / supuestos
- PermissionCard, PlanApprovalCard, ToolRow, KindMark, swarm-pose y las pieles (themes/*): no se revisaron, por presupuesto.
- No se renderizó la app; las alturas salen del CSS. Contraste por piel y comportamiento de reduced-motion sin verificar.
- Colisión de los atajos 1-9 con los atajos globales de `features/shell`: sin comprobar.
