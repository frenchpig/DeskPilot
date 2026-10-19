---
title: Paridad Cursor en el TUI
description: Qué replica agent-team-claude del protocolo Cursor y qué no
order: 45
updated: 2026-10-19
---

# Paridad Cursor en el TUI

La pestaña **Cursor** usa `cursor-agent -p` (un proceso por mensaje, NDJSON unidireccional). No es el Composer del IDE: los planes que creas en el IDE no aparecen solos en el TUI salvo que estén en disco y el traductor los detecte.

## Planes

| Mecanismo | Comportamiento |
|-----------|----------------|
| **CreatePlan** (`createPlanToolCall` en el stream) | Se muestra como herramienta `CreatePlan`; al completar se lee el `.plan.md` (o el markdown del args) y se alimenta la caja **PLAN** (`Event::PlanUpdated`). |
| **Bloque ` ```plan `** | Si `[cursor] plan_prompt = true`, se antepone al prompt el mismo texto que en Claude; el modelo puede publicar fases en chat. |
| **F8** | Lista `~/.claude/plans`, `~/.cursor/plans` y `{proyecto}/.cursor/plans`. `i` en el visor pide implementar el plan elegido. |
| **Fin de turno** | Tras cada `TurnResult` en Cursor se vuelve a leer el plan `.md` más reciente de esas carpetas. |

**No aplica:** diálogo `ExitPlanMode` (`y`/`e`/`m` de Claude). Cursor en `-p` no emite permisos de plan; usa modo `ask`/`plan`/`force` al lanzar cada turno.

## Stream de texto

Con `--stream-partial-output`, los `assistant` con `timestamp_ms` y sin `model_call_id` son deltas; los segmentos completos no se duplican en el historial del chat si ya se mostraron por streaming.

## Cabecera y límites

- **CTX:** ventana inferida del id/etiqueta del modelo (`1M`, `[context=…]`), marcada como estimación en la UI cuando corresponda.
- **Costo / rate limits:** no vienen en el stream (`cost_usd = 0`).
- **F7 modelos:** catálogo vía `cursor-agent models` al abrir la pestaña; con `model_cycle` vacío, F7 rota esa lista.
- **CTX~:** ventana inferida del id/etiqueta del modelo.
- **Thinking:** visible en la cola del chat mientras llega; no se guarda en el historial.
- **Historial:** selector de sesiones incluye transcripts de `~/.cursor/projects/<slug>/agent-transcripts/`.

## Referencia

Protocolo detallado: [backends.md](backends.md) §2. Plan de trabajo histórico: `~/.claude/plans/paridad-cursor-vs-claude.md`.
