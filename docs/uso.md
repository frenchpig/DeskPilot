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
| Shift+F5 / Shift+F6 | Proyecto anterior / siguiente (su primera sesión) |
| Alt+P | Mostrar / ocultar el árbol de proyectos (se guarda en `layout.tree`) |
| F7 | Siguiente modelo |
| F8 | Planes guardados |
| F9 | Soltar el ratón para seleccionar texto |
| F10 | Salir |
| F12 | Historial del swarm |
| Alt+W | Worktrees del proyecto y sus cambios recientes (`r` relee) |
| Alt+S | Panel CONFIG |
| Alt+1…9 | Ir a la pestaña N |
| Shift+Tab | Siguiente modo de permisos |
| Ctrl+F | Buscar en el chat |
| Ctrl+J | Salto de línea en la entrada |
| Ctrl+W | Cerrar pestaña |
| Ctrl+R | Renombrar la pestaña activa (el nombre se infiere del primer mensaje si no lo cambias) |
| Ctrl+C | Interrumpir el turno |
| Alt+Y / Alt+D | Permitir / denegar un permiso |
| Alt+V | Adjuntar imagen del portapapeles |
| Alt+C | Copiar la última respuesta |
| RePág / AvPág | Desplazar el chat |
| Alt+RePág / Alt+AvPág | Desplazar el panel |

## Árbol de proyectos

Las sesiones se agrupan por proyecto: una nueva queda junto a las de su carpeta, y al restaurar se reordenan igual. Con dos o más sesiones y al menos 110 columnas aparece el árbol **PROYECTOS** en el lado contrario al panel (`layout.tree = auto | show | hide`, ancho `layout.tree_width`). Cada proyecto muestra cuántas sesiones tiene y la marca de la más urgente (permiso > trabajando > terminada). Clic en una sesión la activa; clic en un proyecto lo pliega o despliega (la sesión activa siempre se ve), y la rueda lo desplaza. Los plegados se guardan con las sesiones. Con el árbol visible, la barra de pestañas muestra solo las sesiones del proyecto activo.

## Vista de documentación (F1)

Lista `README.md` y `docs/**/*.md` del proyecto de la pestaña activa, con buscador difuso. Títulos, descripciones y orden salen del frontmatter que deja la skill `normalizar-docs`; sin frontmatter usa el primer encabezado o el nombre del archivo. En el visor: ↑↓ y RePág/AvPág (o espacio) desplazan, Inicio/Fin saltan y Esc vuelve a la lista.

## Configuración

`config.toml` cubre cómo se lanza cada agente, colores, layout y módulos del panel; todas las opciones se editan también desde el panel CONFIG (Alt+S). Referencia comentada: `config.example.toml`.
