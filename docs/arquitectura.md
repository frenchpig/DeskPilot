---
title: Arquitectura
description: Módulos principales y cómo se comunican
order: 20
updated: 2026-10-20
---

# Arquitectura

## Vista general

El workspace separa `agent-team-core` (estado y parsers sin UI),
`agent-team-protocol` (contrato de sesiones) y `agent-team-client` (transporte
Unix). La TUI consume el core y el transporte. El servicio todavía administra
misiones; la migración de sesiones normales está pendiente. Véase
[Escritorio y paridad](desktop-parity.md).

Cada pestaña es una `Session` con su propio proceso hijo del agente (Claude Code por `claude -p` con `stream-json` bidireccional, Codex por `codex app-server` o Cursor por `cursor-agent -p`). Las líneas del hijo se convierten en eventos tipados que alimentan un `State` puro; la interfaz solo lee ese estado y redibuja cuando cambia.

```
proceso hijo ──líneas──▶ event (parser) ──Event──▶ model::State ──▶ ui (ratatui)
     ▲                                                               │
     └──────────── session / app (teclas, ratón, modales) ◀──────────┘
```

## Módulos

| Grupo | Módulos | Responsabilidad |
|---|---|---|
| Procesos | `host`, `codex`, `cursor`, `backend` | Lanzar y hablar con cada agente |
| Protocolo | `event` | Parsear `stream-json` a eventos |
| Estado | `model`, `session`, `app`, `app/modals` | Estado por sesión, pestañas, atajos y ventanas |
| Datos | `store`, `history`, `workflows`, `plans`, `docs`, `usage` | Persistencia, transcripts, planes, docs y uso |
| Entrada | `input`, `complete`, `attach`, `clipboard`, `keys` | Editor, autocompletado, adjuntos y atajos |
| Presentación | `markdown`, `diff`, `insights`, `robots` | Markdown, diffs y funciones puras de formato |
| Interfaz | `ui/*` | Chat, panel de cajas, gráficas, visores y diálogos |
| Sistema | `sync/*`, `mcp`, `startup` | Sincronización con Codex/Cursor, servidor MCP y verificación al arrancar |
| Infra | `config`, `settings`, `task`, `fuzzy` | Configuración, panel CONFIG, trabajo en hilos y búsqueda difusa |

## Piezas clave

- `crates/core/src/model.rs`: estado de una sesión, alimentado solo con `Event`; no conoce la terminal, por eso casi todo se prueba sin interfaz.
- `src/app.rs` y `src/app/modals.rs`: bucle de teclas y ratón, despacho de atajos (`keys::Cmd`) y ventanas modales (`Modal`).
- `src/markdown.rs`: renderizador propio de Markdown (títulos, listas, citas, código resaltado, tablas alineadas) usado por el chat y por los visores de planes y docs (`src/ui/plans.rs`).
- `src/sync/mod.rs`: hace de `~/.claude` la fuente única de reglas, skills, agentes, hooks y MCP para Codex y Cursor. Detalle en [Sistema compartido](sync.md).
