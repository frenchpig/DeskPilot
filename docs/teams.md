---
title: Equipos multi-proyecto
description: Varias pestañas coordinadas entre pares
order: 46
updated: 2026-10-19
---

# Equipos multi-proyecto

Para planificación conjunta, aprobación y ejecución persistente usa [Misiones](misiones.md), disponible con **Alt+M**. Lo descrito a continuación conserva el envío colectivo a pestañas; no sustituye el flujo de misiones.

Cada miembro es dueño de su carpeta y se coordina con los demás vía MCP `agent-team` y, con la TUI abierta, `send_to_session`.

## Configurar un equipo

Archivo `~/.local/state/agent-team-claude/teams.toml`:

```toml
[[team]]
id = "wiwo"
name = "WiWO"

[[team.members]]
label = "WiWO.me"
path = "/ruta/a/wiwo.me"
backend = "claude"

[[team.members]]
label = "ops.wiwo"
path = "/ruta/a/ops.wiwo"
backend = "claude"
```

## Uso en la TUI

- **Shift+F2** (o `/equipo` sin argumentos): elige un equipo; abre las pestañas que falten.
- **Ctrl+Shift+Enter**: envía el mensaje del editor a todas las pestañas del equipo activo (misma `mission_id` y roster en el prefijo).
- `/equipo wiwo`: activa el equipo por id.

Límite de delegaciones: `[teams] max_delegate_per_turn` en `config.toml` (por defecto 5 por misión).

La caja **EQUIPO** del panel (módulo `team` en `layout.modules`) muestra miembros, misión activa y las últimas líneas del log A2A (broadcast y delegaciones). En la cabecera AGENT aparece `EQ · …` y en el árbol lateral las sesiones del equipo llevan `◆`.

## MCP

Con la TUI en marcha, las herramientas `list_sessions`, `send_to_session` y `session_snapshot` usan el socket local (`AGENT_TEAM_TUI_SOCKET`). `ask_agent` sigue siendo solo lectura en otro `cwd`.
