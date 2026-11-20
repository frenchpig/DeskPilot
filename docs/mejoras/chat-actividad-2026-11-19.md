---
title: "Mejoras: detalle de la actividad del agente en el chat — 2026-11-19"
description: "Filas de herramienta, razonamiento y pasos del agente en el chat; 18 hallazgos → 11 tras deduplicar."
order: 72
---

# Mejoras: detalle de la actividad del agente en el chat — 2026-11-19

**Alcance**: `crates/core/src/{model,event}.rs` (descripción y parseo de herramientas), `crates/protocol` (`ChatEntry`), `src/{shared_sessions,session_archive,history,cursor,codex}.rs`, `ui/src/features/chat` (ToolRow, ThinkingRow, ChatRow, ChatView) · **Lentes**: visual-ux, funcional, rendimiento · **Hallazgos**: 18 → 11 (6 altos · 4 medios · 1 bajo)
**Coste**: 3 agentes · ≈237k tokens de subagentes · ≈3 min · ratio dedup 0,61
**Objetivo**: ver con más detalle cada paso del agente: qué skill llama, qué piensa, qué argumentos y salida tiene cada herramienta.

## Resumen
Hoy el chat pierde casi todo el detalle antes de llegar a la UI. `describe()` reduce cada herramienta a una etiqueta corta (Bash recortado a 45 caracteres) y todo lo que no sea Read/Grep/Glob/Edit/Bash/Agent/Web queda como «usando Skill», «usando AskUserQuestion». El `input` de la herramienta se descarta, la salida solo se guarda si falla (500 caracteres, pintada en rojo) y el razonamiento de Claude se tira en el parseo (el de Cursor solo existe en vivo). En pantalla, cada paso es una caja de igual peso que el texto del agente, sin agrupación.
Las tres mejoras de mayor valor: (1) **etiquetas por herramienta** con su argumento principal (skill, pregunta, comando, ruta, servidor MCP), barato y de efecto inmediato; (2) **detalle bajo demanda**: entrada y salida completas (recortadas con aviso) que se cargan al expandir la fila, sin inflar el historial; (3) **razonamiento persistido** como fila propia y plegable.
El objetivo queda cubierto por F2, P1, P2 y P3; V3 lo hace legible cuando hay muchos pasos.

## Priorización

### Quick wins (impacto alto, esfuerzo S)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F2 | funcional, visual-ux (V1) | Brazos por herramienta en `describe()`: Skill → nombre de la skill + args; AskUserQuestion → primera pregunta («+N»); TodoWrite → «N tareas, en curso: …»; `mcp__srv__tool` → «srv · tool» + 1.er arg; WebFetch → URL; WebSearch → consulta; ExitPlanMode. Subir el recorte de Bash. Icono por nombre (Skill, pregunta), no solo por `Kind` | `crates/core/src/model.rs:471` |
| R2 | rendimiento, funcional (F4) | Topes explícitos del detalle: entrada ≤4 KiB, salida cabeza+cola ≤8 KiB con «N líneas omitidas» y tamaño original; guardar salida también en Done; sin contenido entero de Write/Edit (ya hay `diff_preview`). `tail_excerpt` recoge todas las líneas antes de recortar | `crates/core/src/model.rs:425`, `:651` |

### Proyectos (impacto alto, esfuerzo M/L)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| P1 | funcional (F1), rendimiento (R1, R5, R6) | **Detalle bajo demanda**: `ChatEntry` lleva solo resumen + tamaño; entrada/salida completas en un archivo aparte escrito una vez al cerrar la herramienta, servidas por un comando nuevo `sessions_tool_detail(session, id)` al expandir. UI con caché LRU y estado de expansión por `sequence` que sobreviva a la virtualización. Campos nuevos con `#[serde(default)]` | `crates/core/src/model.rs:639`, `src/shared_sessions.rs:1594`, `ToolRow.svelte:27` |
| P2 | visual-ux (V2) | **Fila expandida útil**: secciones «Entrada»/«Salida» rotuladas; neutro por defecto y `danger` solo si `Failed` (retirar overrides rojos de unix, turbo, guru); `max-height` + scroll; Bash = comando + salida; Edit = diff; AskUserQuestion = pregunta + respuesta elegida | `ToolRow.svelte:70` |
| P3 | funcional (F3), visual-ux (V4), rendimiento (R3) | **Razonamiento persistido**: `thinking` de Claude (`thinking_delta` y bloque `thinking`) y `reasoning` de Codex → `ChatItem::Thinking` al cerrar el bloque; fila plegable «Razonamiento · N líneas» con gramática de cita por piel. En vivo, tope de ~4 KiB (hoy crece sin límite y viaja entero en cada poll) | `crates/core/src/event.rs:267`, `crates/core/src/model.rs:936`, `ThinkingRow.svelte:7` |
| V3 | visual-ux | **Agrupar pasos**: tramos consecutivos de herramientas en «Pasos · N · tiempo · fallos», filas internas sin caja; plegado muestra el paso en curso y los fallidos; el texto del agente queda como único elemento de primer nivel. Gramática por piel (árbol en unix/tui/turbo, lista manuscrita en bitácora…) | `ChatRow.svelte:68`, `ChatView.svelte:101` |

### Menores (impacto medio/bajo)
| ID | Lente | Mejora | Ubicación |
|---|---|---|---|
| F5 | funcional | Paridad: Cursor nombra MCP como «MCP» y ListDir/Delete caen en genérico; Codex no extrae `result`/`error` de MCP y conserva una sola ruta de `fileChange` | `src/cursor.rs:120`, `src/codex.rs:103` |
| F6 | funcional | Herramientas sin resultado quedan «en curso» para siempre; el historial reanudado fuerza Done sin leer `tool_result` | `src/history.rs:73` |
| R4 | rendimiento | `refresh` serializa el `State` con 500 filas de chat en cada evento aunque se descarten al guardar; comparar por marca de cambio | `src/shared_sessions.rs:1546` |
| V5 | visual-ux, visual-ux (V6) | Done = ✓ tenue + tiempo (texto de estado solo en Running/Failed); etiqueta sin verbo («Usé Bash con ejecutando…»); corregir selectores muertos `Completed`/`Pending` en verbos, consejo, golpe, llama | `ToolRow.svelte:49`, `:25` |

## Conflictos entre lentes
- **Detalle inline vs. bajo demanda** (F1 propone `input`/`output` dentro de `ChatItem::Tool`; R1 lo saca a un archivo aparte). Recomendación: resumen corto inline (lo que pinta la fila plegada, ≤ ~300 caracteres) y detalle completo bajo demanda (P1). Inline puro multiplica el tamaño en snapshot, búsqueda, historial y RAM.
- **Agrupar pasos (V3)** toca claves y alturas de la lista virtual que también usa P1 para conservar la expansión: hacer P1 antes y que V3 reutilice ese estado.

## Verificación
- Citas comprobadas con `comprobar.py` (todas existen). Confirmado a mano: `crates/core/src/model.rs:471` (rama «usando X») y `crates/core/src/event.rs:415` (test que exige descartar el razonamiento).
- PLAUSIBLE: los nombres de campos de Skill, TodoWrite y AskUserQuestion, y si el bloque `thinking` de Claude llega completo, resumido o redactado según el modelo. Hay que confirmarlo con un fixture real del stream antes de implementar F2 y P3.
- Cifras de rendimiento estimadas, no medidas: medir con `perf_dump` (latencia y `rss_bytes`) antes y después de P1.

## No revisado
ActivityPill, SwarmLive, QuestionSheet, `src/ui/chat.rs` (TUI), `search.svelte.ts`, `export.ts`, pieles glass/aero/crt línea a línea, accesibilidad y render real.

## Implementación sugerida
Orden: F2 + R2 → P1 → P2 → P3 → V3; los menores en paralelo. Con `orch-change-feature` y worktree propio (toca más de 4 archivos y el formato del historial).
