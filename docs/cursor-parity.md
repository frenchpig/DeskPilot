---
title: Paridad Cursor en el TUI
description: Qué replica agent-team-claude del protocolo Cursor y qué no
order: 45
updated: 2026-10-19
---

# Paridad Cursor en el TUI

La pestaña **Cursor** usa `cursor-agent -p` (un proceso por mensaje, NDJSON unidireccional). No es el Composer del IDE: los planes del IDE no aparecen solos salvo que el stream los emita o haya un `.plan.md` enlazado.

## Principio de paridad

Claude, Cursor y Codex deben exponer la **misma superficie** (Ask, Plan con aceptar/rechazar, `/clear`, F8, implementar). Un flujo distinto solo vale si está **documentado** aquí o en [backends.md](backends.md).

## Matriz (Claude | Cursor | Codex)

| Capacidad | Claude | Cursor | Codex | Notas |
|-----------|--------|--------|-------|-------|
| Ask (formulario TUI) | `AskUserQuestion` por control | `askQuestionToolCall` / `interaction_query` si el CLI lo emite | app-server ask | En Cursor `-p` (2026.10.18) AskQuestion a menudo **no está en el catálogo de tools**. Un Ask por `call_id`. Si el turno habla de una pregunta y no llega `Event::Ask`, hay una nota (sin inventar opciones). |
| Plan en caja PLAN | bloque \`\`\`plan / ExitPlanMode | CreatePlan + `interaction_query` createPlanRequestQuery + todos/markdown | collaboration plan | |
| Aceptar / Rechazar plan | `y`/`n` en permiso ExitPlanMode | Visor: `y` aceptar · `n`/Esc rechazar | mismo visor | Cursor `-p` auto-responde el `interaction_query`; el TUI muestra el plan al terminar el turno. |
| `/clear` | nativo (`conversation_reset`) | **local** (olvida `--resume` + `Event::Reset`) | **local** (`Event::Reset`) | |
| Permisos por herramienta | interactivos | no en `-p` (modos al lanzar) | aprobaciones app-server | Diferencia de protocolo, documentada. |
| Reglas de permisos (Ajustes → Permisos, `/permissions` en el escritorio) | `permissions.allow/ask/deny` de usuario, proyecto y proyecto local | `permissions.allow/deny` de `~/.cursor/cli-config.json` (sin `ask`) | **excepción**: sin listas de reglas | Codex se gobierna con modo de aprobación y sandbox (sección Codex de Ajustes). Las reglas valen para sesiones nuevas o reanudadas. |

## Planes

| Mecanismo | Comportamiento |
|-----------|----------------|
| **CreatePlan** | `createPlanToolCall` y/o `interaction_query` `createPlanRequestQuery`. Fases desde `todos` o markdown. Si hay `planUri`/`path` → `PlanFile`; si no → `PlanDraft` en memoria. |
| **Visor** | Al terminar el turno abre el plan de **esta** sesión; **y** aceptar (implementar ese borrador o archivo), **n**/Esc rechazar. `y`/`i` en el chat no implementan. |
| **Bloque \`\`\`plan\`\`\`** | Si `[cursor] plan_prompt = true`, se antepone al prompt. |
| **F8** | Plan enlazado o lista del proyecto. No mezcla `~/.claude/plans` de otros cwd. |
| **Config recomendada** | `permission_mode = "plan"` para que CreatePlan y el prompt de fases tengan sentido. |

## AskQuestion

Si el stream trae `askQuestionToolCall` (started o completed) o un `interaction_query` de pregunta, se abre el mismo formulario que Claude/Codex. Al enviar: interrupt + `--resume` con el texto de respuestas.

## `/clear`

En Cursor y Codex el comando se intercepta en la TUI (no se manda al agente). Claude sigue enviando `/clear` al CLI.

## Stream de texto

Con `--stream-partial-output`, los `assistant` con `timestamp_ms` y sin `model_call_id` son deltas; los segmentos completos no se duplican si ya se streamaron.

## Cabecera y límites

- **CTX:** ventana inferida del modelo (estimación).
- **Costo / rate limits:** no vienen en el stream.
- **F7 modelos:** `cursor-agent models`.
- **Thinking:** visible en cola; no se guarda.
- **Historial:** transcripts en `~/.cursor/projects/<slug>/agent-transcripts/`.

## Referencia

Protocolo: [backends.md](backends.md) §2. Fixture live CreatePlan: `tests/fixtures/cursor/turn-create-plan-live.jsonl`.
