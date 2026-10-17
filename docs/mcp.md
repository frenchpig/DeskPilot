# Servidor MCP `agent-team`

`agent-claude mcp` sirve MCP por stdio (JSON-RPC por líneas). `agent-claude sync` lo registra en Claude, Codex y Cursor para que cualquiera consulte a los otros.

| Herramienta | Qué hace |
|---|---|
| `list_agents` | Agentes disponibles (claude, codex, cursor) con su modelo por defecto de `config.toml`. |
| `ask_agent {target, prompt, cwd?, session_id?, timeout_s?}` | Un turno headless con ese agente en **solo lectura** (Claude `plan`, Codex `read-only` + `never`, Cursor `--mode ask`); toda petición de permiso se deniega. Devuelve la respuesta y `session_id` para seguir la conversación. Timeout por defecto 600 s (máx. 1800). |
| `memory_path {cwd?}` | Ruta de la memoria compartida del proyecto (`memoria-proyecto locate`). |

Anidación: cada servidor pasa `AGENT_TEAM_DEPTH+1` a sus hijos y `ask_agent` se rechaza desde profundidad 2, para que dos agentes no se consulten en bucle.

Pendiente: conectar con la instancia viva del TUI (socket) para enviar mensajes a una pestaña abierta (`send_to_tab`).
