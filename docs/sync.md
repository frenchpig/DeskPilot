# Sistema compartido: Claude, Codex y Cursor

`~/.claude` es la única fuente. `agent-claude sync` (también al arrancar la app, `[sync] on_start`) lleva su contenido a Codex y Cursor de forma global, así que también vale al usarlos fuera de la app.

| Qué | Origen | Destino | Cómo |
|---|---|---|---|
| Skills | `~/.claude/skills/<n>` | `~/.agents/skills/<n>` (lo leen Codex y Cursor) | symlink; se retiran las copias de `~/.codex/skills/<n>` y `~/.cursor/skills/<n>` |
| Reglas | `~/.claude/CLAUDE.md` + `RTK.md` + `~/.claude/sync/<cli>.md` | `~/.codex/AGENTS.md`, `~/.cursor/rules/claude-global.mdc` | generadas; sin los bloques `<!-- solo-claude -->…<!-- /solo-claude -->` |
| Subagentes | `~/.claude/agents/*.md` | `~/.codex/agents/*.toml`, `~/.cursor/agents/*.md` | traducidos; sin Edit/Write en `tools` = solo lectura |
| Hooks | — | `~/.codex/hooks.json`, `~/.cursor/hooks.json` | añade RTK e impeccable si faltan, al final, sin tocar lo demás |
| MCP `agent-team` | este binario (`agent-claude mcp`) | Claude (`claude mcp add -s user`), Codex (`config.toml`), Cursor (`mcp.json`) | solo si falta |
| Memoria | `~/.claude/projects/<slug>/memory` | — | `memoria-proyecto` (`memory.py locate`) devuelve esa ruta a cualquier agente |

No se tocan `~/.codex/skills/.system`, `~/.cursor/skills-cursor`, las skills que solo existen en `~/.agents/skills` (p. ej. `impeccable`, instalación propia para Codex/Cursor), `~/AGENTS.md` ni el resto de `config.toml`.

## Seguridad
- Calcula un plan y no hace nada si ya está todo al día (`--dry-run` lo muestra).
- Lo que reemplaza o retira se mueve antes a `~/.local/state/agent-team-claude/backups/<segundos>/` (se guardan las 10 últimas pasadas). Restaurar = mover de vuelta.
- Un lock impide dos pasadas a la vez.
- Codex confía en sus hooks por posición: un hook nuevo hay que aceptarlo una vez en `codex` → `/hooks`.

## Ajustes por CLI
`~/.claude/sync/codex.md` y `~/.claude/sync/cursor.md` (opcionales) se añaden al final de las reglas de esa CLI.
