---
title: Servidor MCP
description: agent-team por stdio para que un agente consulte a los otros
order: 50
updated: 2026-10-17
---

# Servidor MCP `agent-team`

Además de las herramientas de consulta y pestañas, el servidor expone equipos y [misiones persistentes](misiones.md): `team_list`, `team_put`, `mission_start`, `mission_list`, `mission_get`, `mission_watch`, `mission_artifact`, `mission_message`, `mission_pause`, `mission_resume`, `mission_cancel` y `mission_retry`. Sus esquemas completos están en `tools/list`.

`mission_start` exige equipo, proveedor/modelo del coordinador, objetivo y un `request_id` único para evitar duplicados. Inicia planificación; **no concede permisos de implementación**. `mission_get` devuelve estados y referencias a artefactos; `mission_artifact` recupera su contenido. `mission_watch` espera cambios hasta 30 segundos desde la revisión indicada. Por MCP, `mission_get` omite las conversaciones (`messages`), el contenido de los artefactos y el registro de eventos (`events`). Cada tarea detenida trae su causa en `block.kind` y su texto en `error`. `mission_retry` acepta `text` y `fresh`, no reanuda misiones en pausa y rechaza las tareas de ejecución que pudieron escribir sin conciliar: esas, igual que el cierre manual (`mission_resolve`, no expuesto), las decide una persona en la TUI o la CLI.

Quedan fuera de MCP, solo para la persona en la TUI o la CLI: `mission_approve`, `mission_answer` (permisos y preguntas, con `reason` opcional al denegar) y `mission_board`, el tablero de la vista de misiones (resumen de todas, una misión completa con sus eventos, permisos pendientes, tareas en marcha y herramientas recientes; espera cambios igual que `mission_watch`, también de actividad en memoria).

No hay herramientas MCP para aprobar planes o responder permisos. Los agentes administrados solo consultan su propia misión: no pueden abrir encargos independientes con `ask_agent` o `send_to_session`. Esta restricción organiza el flujo de clientes cooperativos; no es aislamiento frente a procesos con acceso completo a la cuenta local.

`agent-claude mcp` sirve MCP por stdio (JSON-RPC por líneas). `agent-claude sync` lo registra en Claude, Codex y Cursor para que cualquiera consulte a los otros.

| Herramienta | Qué hace |
|---|---|
| `list_agents` | Agentes disponibles (claude, codex, cursor) con su modelo por defecto de `config.toml`. |
| `ask_agent {target, prompt, cwd?, session_id?, timeout_s?}` | Un turno headless con ese agente en **solo lectura** (Claude `plan`, Codex `read-only` + `never`, Cursor `--mode ask`); toda petición de permiso se deniega. Devuelve la respuesta y `session_id` para seguir la conversación. Timeout por defecto 600 s (máx. 1800). |
| `memory_path {cwd?}` | Ruta de la memoria compartida del proyecto (`memoria-proyecto locate`). |
| `list_sessions` | Pestañas abiertas en la TUI (requiere instancia en marcha). |
| `send_to_session {key, prompt}` | Encola un mensaje en la pestaña `tab:N` (permisos normales allí). |
| `session_snapshot {key}` | Estado breve de una pestaña (ocupación, plan, última respuesta). |

Límites:
- **Anidación**: la profundidad es el mayor valor entre `AGENT_TEAM_DEPTH` (cada servidor pasa +1 a sus hijos) y la cantidad de servidores `agent-claude mcp` que hay entre los procesos antecesores. Así no depende de que Codex pase el entorno a sus MCP. `ask_agent` se rechaza desde profundidad 2, para que dos agentes no se consulten en bucle.
- **Carpetas**: `cwd` debe estar dentro de la carpeta desde la que se lanzó el servidor o de un proyecto de agent-claude. Se compara la ruta real, así que un enlace no sirve para salir.
- **Solo lectura de verdad**: los `extra_args` del usuario no se pasan (podrían cambiar el modo o forzar escrituras) y Cursor en `ask` no aprueba MCP de antemano.
- **`session_id`**: solo letras, dígitos, `-` y `_`.

Codex registra el servidor con `default_tools_approval_mode = "approve"`, porque sin eso `codex exec` (aprobación `never`) bloquea las herramientas. Las tres herramientas son de solo lectura.

`ask_agent` con Cursor acumula `TextDelta` del stream y evita duplicar el `AssistantText` final (misma regla que la TUI).

La TUI expone un socket Unix (`tui.sock` en el directorio de estado) y define `AGENT_TEAM_TUI_SOCKET` para los procesos hijos. Ver [Equipos multi-proyecto](teams.md).
