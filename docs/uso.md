---
title: Uso
description: Arranque, atajos de teclado y configuración
order: 10
updated: 2026-10-17
---

# Uso

## Arranque

```bash
cargo build --release
./target/release/agent-team-claude                # restaura tus sesiones; si no hay, abre el selector de proyectos
./target/release/agent-team-claude --no-restore   # empieza sin restaurar
./target/release/agent-team-claude --model haiku --no-motion --config otra.toml
agent-claude sync                                 # sincroniza ~/.claude hacia Codex y Cursor
```

El acceso directo de Windows y el resto de opciones están en el [README](../README.md#uso).

## Atajos por defecto

Se cambian en la sección `[keys]` de `config.toml` (ver `config.example.toml`). Evitan los de Zellij; Windows Terminal se queda F11, Alt+Enter y Ctrl+,.

| Tecla | Acción |
|---|---|
| F1 | Documentación del proyecto activo |
| F2 | Nueva sesión (selector de proyectos) |
| F3 | Modo del chat |
| F4 | Relanzar el agente si terminó |
| F5 / F6 | Pestaña anterior / siguiente |
| F7 | Siguiente modelo |
| F8 | Planes guardados |
| F9 | Soltar el ratón para seleccionar texto |
| F10 | Salir |
| F12 | Historial del swarm |
| Alt+S | Panel CONFIG |
| Alt+1…9 | Ir a la pestaña N |
| Shift+Tab | Siguiente modo de permisos |
| Ctrl+F | Buscar en el chat |
| Ctrl+J | Salto de línea en la entrada |
| Ctrl+W | Cerrar pestaña |
| Ctrl+C | Interrumpir el turno |
| Alt+Y / Alt+D | Permitir / denegar un permiso |
| Alt+V | Adjuntar imagen del portapapeles |
| Alt+C | Copiar la última respuesta |
| RePág / AvPág | Desplazar el chat |
| Alt+RePág / Alt+AvPág | Desplazar el panel |

## Vista de documentación (F1)

Lista `README.md` y `docs/**/*.md` del proyecto de la pestaña activa, con buscador difuso. Títulos, descripciones y orden salen del frontmatter que deja la skill `normalizar-docs`; sin frontmatter usa el primer encabezado o el nombre del archivo. En el visor: ↑↓ y RePág/AvPág (o espacio) desplazan, Inicio/Fin saltan y Esc vuelve a la lista.

## Configuración

`config.toml` cubre cómo se lanza cada agente, colores, layout y módulos del panel; todas las opciones se editan también desde el panel CONFIG (Alt+S). Referencia comentada: `config.example.toml`.
