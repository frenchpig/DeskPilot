# Mejoras: agent-team-claude (todos los módulos) — 2026-10-17

**Alcance**: `src/` completo · **Lentes**: visual-ux, funcional, estructural, rendimiento, seguridad-calidad · **Hallazgos**: 40 (32 tras deduplicar)

## Resumen
El reposo ya era sólido (0 % de CPU), pero en el uso real fallaban varias cosas: el texto se perdía si el envío fallaba, las sesiones se guardaban solo al salir bien, los errores de API aparecían vacíos, los permisos se aprobaban sin ver el diff y cada cuadro costaba proporcional al historial. Además, `sync` pisaba archivos del usuario en cada arranque y `ask_agent` no era realmente de solo lectura en Cursor. Todo se implementó en la rama `feat/mejoras` (worktree `agent-team-claude-wt-mejoras`) en 6 fases. El detalle del plan está en `~/.claude/plans/siendo-brutalmente-honesto-usa-wobbly-newell.md`.

## Estado por hallazgo
| ID | Mejora | Estado |
|---|---|---|
| F1 | Texto vuelve al editor; cola en Codex/Cursor | hecho |
| F2 | Motivo real del error de turno; salida de la herramienta fallida | hecho |
| F3 | Guardado automático; confirmar salida con turnos activos; `resume_id` | hecho (sin manejar SIGHUP: el guardado continuo lo cubre) |
| F4 | Historial: HTML pegado, imágenes, `isCompactSummary` | hecho |
| F5 | `control_cancel_request`; navegación con diálogos abiertos | hecho (el evento del CLI no está verificado en vivo) |
| F6+S7 | Reescalado, PDF, MIME del portapapeles, carpeta privada | hecho |
| F7 | Pestaña «terminada sin ver» y campana/OSC 9 | hecho |
| F8 | `/export`, historial ↑ sembrado, aviso de recorte | hecho; la búsqueda sigue sobre líneas envueltas |
| V1+S6 | Diálogo de permisos con diff y comando completo desplazable | hecho |
| V2 | Barras de 1/8 de celda con umbrales | hecho |
| V3 | Cabecera compacta (`ui.compact`) | hecho |
| V4 | Pie por prioridad y pestañas deslizantes con medidor | hecho |
| V5 | Roles de tema derivados | hecho (sin foco por panel: la app no tiene foco de panel, solo la entrada) |
| V6 | Diff y bloques de código con fondo, barra y resaltado | hecho |
| V7 | Ritmo SEM/5H, franja temporal, sparklines por métrica, Gantt, costo por turno | hecho |
| V8 | Bienvenida, errores en rojo, formulario de preguntas envuelto | hecho |
| R1+R3 | Caché del chat por huella y streaming incremental | hecho (de ~1,8 ms a 42 µs por cuadro con 500 respuestas) |
| R2+R8 | Memo de Markdown; topes del swarm | hecho |
| R4 | Perfil release (lto, strip) | hecho (3,8 MB; 4,2 MB de RSS en reposo) |
| R5 | Lectura tipada de transcripts; caché del selector | hecho (−35 % en un transcript de 42 MB) |
| R6 | Índice `@` compartido, git acotado, fuzzy sin reservas | hecho |
| R7 | Sondeo de workflows en otro hilo | hecho |
| S1 | `ask_agent` de solo lectura de verdad | hecho |
| S2 | Profundidad por procesos antecesores | hecho |
| S3 | `cwd` limitado; `session_id` validado | hecho; la aprobación automática de Codex sigue en todas las herramientas (las tres son de lectura) |
| S4+S5 | Sync: solo lo propio, `--force`, symlinks, nombres saneados, hook escapado | hecho, con verificación al arrancar y pantalla de carga |
| S8 | Abortar si falla la denegación; lock con PID | hecho |
| E1 | Modales | parcial: movidos a `app/modals.rs`; sin trait `Modal` |
| E2 | Perfil por agente | hecho (`Config::agent`, `HostConfig::from_agent`, `BackendKind::readonly_mode`) |
| E3 | Config `[app]` | no hecho: rompía config.toml sin beneficio visible |
| E4 | `ChildProc` común | hecho |
| E5 | `Task<T>` | hecho |
| E6/E7 | `Session::awaiting`; `do_action` sin brazos muertos | hecho; `Cmd`/`Action` siguen separados |
| E8 | Constantes a config | no hecho (bajo impacto) |

## No revisado / pendiente
- Visual en Windows Terminal real: verificado con vistas previas en texto (`vista_previa`), no con capturas.
- Conducta real de los CLIs: `control_cancel_request`, filtrado del entorno de Codex en MCP y `--mode ask` de Cursor.
