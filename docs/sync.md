---
title: Sistema compartido
description: agent-claude sync lleva ~/.claude a Codex y Cursor
order: 60
updated: 2026-10-17
---

# Sistema compartido: Claude, Codex y Cursor

`~/.claude` es la única fuente. `agent-claude sync` lleva su contenido a Codex y Cursor de forma global, así que también vale al usarlos fuera de la app.

Al arrancar la app, `[sync] on_start` decide qué pasa:
- `verify` (por defecto): una pantalla de carga verifica cada parte (skills, reglas, agentes, hooks y MCP) y sincroniza solo lo que difiere. Si todo está al día se cierra sola. Si hubo cambios, cosas ajenas o fallos, espera una tecla y deja un resumen. Esc la oculta y la verificación sigue.
- `background`: lo mismo, sin pantalla.
- `off`: nada; solo a mano.

Los valores antiguos `true` y `false` siguen valiendo: `true` equivale a `verify` y `false` a `off`.

| Qué | Origen | Destino | Cómo |
|---|---|---|---|
| Skills | `~/.claude/skills/<n>` | `~/.agents/skills/<n>` (lo leen Codex y Cursor) | symlink; se retiran las copias de `~/.codex/skills/<n>` y `~/.cursor/skills/<n>` |
| Reglas | `~/.claude/CLAUDE.md` + `RTK.md` + `~/.claude/sync/<cli>.md` | `~/.codex/AGENTS.md`, `~/.cursor/rules/claude-global.mdc` | generadas; sin los bloques `<!-- solo-claude -->…<!-- /solo-claude -->` |
| Subagentes | `~/.claude/agents/*.md` | `~/.codex/agents/*.toml`, `~/.cursor/agents/*.md` | traducidos; sin Edit/Write en `tools` = solo lectura |
| Hooks | — | `~/.codex/hooks.json`, `~/.cursor/hooks.json` | añade RTK e impeccable si faltan, al final, sin tocar lo demás |
| MCP `agent-team` | este binario (`agent-claude mcp`) | Claude (`claude mcp add -s user`), Codex (`config.toml`), Cursor (`mcp.json`) | solo si falta |
| Skills ECC | `[sync.ecc] skills` del repo [ECC](https://github.com/affaan-m/ecc) en `ref` | `~/.claude/skills/<n>` y `~/.agents/skills/<n>` | clon en `~/.local/share/agent-team-claude/ecc/<ref>`; symlinks; quitar una de la lista la retira. Sin reglas, agentes, comandos ni hooks de ECC (gasto de contexto mínimo) |
| Memoria | `~/.claude/projects/<slug>/memory` | — | `memoria-proyecto` (`memory.py locate`) devuelve esa ruta a cualquier agente |

No se tocan `~/.codex/skills/.system`, `~/.cursor/skills-cursor`, las skills que solo existen en `~/.agents/skills` (p. ej. `impeccable`, instalación propia para Codex/Cursor), `~/AGENTS.md` ni el resto de `config.toml`.

## Seguridad
- Calcula un plan y no hace nada si ya está todo al día (`--dry-run` lo muestra).
- **Solo pisa lo que es suyo**: lo que no existe, symlinks hacia `~/.claude` (o rotos), archivos con el marcador «agent-claude sync», los que se fusionan (`hooks.json`, `config.toml`, `mcp.json`) y copias de skills idénticas a las de `~/.claude`. Lo demás (un `AGENTS.md` escrito a mano, una skill propia con el mismo nombre…) se informa como «ajeno» y no se toca. `agent-claude sync --force` lo aplica, con respaldo.
- Si el destino es un symlink (dotfiles gestionados), se escribe en el archivo real y el enlace se conserva.
- Los nombres de agentes con `/`, `..` o caracteres raros se omiten: no se escribe fuera de `agents/`.
- Lo que reemplaza o retira se mueve antes a `~/.local/state/agent-team-claude/backups/<segundos>/`. Se guardan las 10 últimas pasadas y todas las de los últimos 30 días. Restaurar = mover de vuelta.
- Un lock con el PID impide dos pasadas a la vez; si el proceso que lo tomó murió, se descarta.
- Codex confía en sus hooks por posición: un hook nuevo hay que aceptarlo una vez en `codex` → `/hooks`.

## Ajustes por CLI
`~/.claude/sync/codex.md` y `~/.claude/sync/cursor.md` (opcionales) se añaden al final de las reglas de esa CLI.
