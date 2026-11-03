---
title: Inicio
description: Qué es agent-team-claude y dónde está cada documento
order: 0
updated: 2026-10-26
---

# agent-team-claude

Front-end en Rust para Claude Code, Codex y Cursor Agent: varias sesiones y proyectos abiertos a la vez en pestañas, con panel lateral de cajas, aprobación de permisos y planes, y sincronización del sistema de `~/.claude` hacia las otras CLIs. Se lee dentro de la app con **F1**.

## Documentos

- [Uso](uso.md) — arranque, atajos de teclado y configuración
- [Arquitectura](arquitectura.md) — módulos y flujo de datos
- [Desarrollo](desarrollo.md) — build, pruebas y vista previa
- [Escritorio (Tauri)](desktop.md) — decisiones, presupuesto y matriz de paridad
- [Plan completo del escritorio Rust](desktop-implementation-plan.md) — paridad visual y funcional, fases pendientes, pruebas y entrega
- [Backends alternativos](backends.md) — Codex y Cursor Agent como agente principal
- [Servidor MCP](mcp.md) — `agent-team`: consultar a los otros agentes
- [Misiones multi-proyecto](misiones.md) — equipos, coordinador, aprobación y servicio persistente
- [Sistema compartido](sync.md) — `agent-claude sync` hacia Codex y Cursor

El [README](../README.md) tiene la descripción completa de la interfaz y sus límites.
