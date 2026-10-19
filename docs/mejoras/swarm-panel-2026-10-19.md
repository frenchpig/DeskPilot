---
title: Mejora del panel SWARM
description: Nodos activos e historial de rondas archivadas
order: 70
updated: 2026-10-19
---

# Panel SWARM — mejora visual (2026-10-19)

## Problema

- El panel listaba hasta 12 nodos aunque ya hubieran terminado; la lista crecía sin límite útil.
- F12 podía mezclar la ronda actual con el historial o recalcular markdown cada frame.

## Cambios

1. **Modelo** (`archive_idle_round`): al cerrar el último nodo de una ronda, los agentes pasan a `past_rounds` y el panel queda vacío hasta un nuevo spawn.
2. **Panel** (`boxes::swarm`): solo nodos activos (mini-cajas + mini-Gantt); pie con terminados recientes; botón `≡ historial · rondas: N` (F12).
3. **Modal F12** (`swarm::history_md`): solo rondas archivadas; aviso si `rounds_dropped > 0`. Caché en `SessionUi` (`history_stamp` / `swarm_history_text`).
4. **Compartido** (`swarm::gantt_lines`, `agent_detail`): misma lectura de estado en panel y modal.

## Verificación

- `cargo test` (incl. `al_terminar_la_ronda_archiva_sin_esperar_otro_spawn`, `historial_con_solo_rondas_archivadas`).
- Manual: spawn varios subagentes, comprobar que desaparecen al terminar la ronda; F12 muestra rondas pasadas.

## Decisiones descartadas

- Mantener terminados en el panel principal (ruido).
- Historial global sin distinguir ronda actual vs archivada.
