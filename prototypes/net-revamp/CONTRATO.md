# Contrato de la maqueta NET (app.html)

Maqueta estática navegable (HTML/CSS/JS sin dependencias, sin recursos remotos) que muestra TODAS las funciones de la app en la piel `net`. Datos simulados. Servida en http://127.0.0.1:4190/app.html (ya activo; basta recargar). Inventario de funciones: `INVENTARIO.md` (fuente de verdad; no inventar funciones que no estén ahí).

## Shell (ya hecho, NO editar app.html/app.css/app.js/data.js; si falta algo, avisa en tu informe)
- `NET.h(sel, attrs, ...kids)` crea elementos (`h("div.a#id", {onclick, class, "aria-label"}, hijos)`); texto siempre por nodos, nunca innerHTML con datos.
- `NET.view(id, {mount(root, ctx)})`: `root` = `#stage` (scroll propio, padding 22/26). `ctx.arg` llega desde `NET.go(id, arg)`.
- `NET.dialog(id, (props, api) => elemento)`: el elemento raíz debe ser `h("div.dlgb", {"data-title":"..."}, ...)` (usa h2, p, `.grid2`, `.acts` con botones). `api.close()`. Abrir con `NET.open(id, props)`. Ya existe `confirm` {title,text,ok,danger,onok}.
- `NET.cmd({id,title,group,keys,run})` registra comando de paleta; `NET.demo(grupo, etiqueta, fn)` añade botón al panel ESTADOS (para forzar estados raros: error, vacío, cargando, permisos, banners…). Úsalo mucho: cada estado de la lista del inventario debe ser alcanzable por clic en la vista o por ESTADOS.
- `NET.toast(msg,{kind:"ok|danger|warn|info", action:{label,run}})`, `NET.banner(kind)`, `NET.go(id,arg)`, `NET.tree(bool)`, `NET.status()`, `NET.D` = datos de `data.js` (puedes añadir los tuyos en tu módulo).
- Hooks opcionales: `NET.onTree = (el)=>…` (llamado al abrir el árbol; lo define tree.js), `NET.onBoot = ()=>…`.
- Módulos se cargan en este orden (cada uno con su `.css` opcional del mismo nombre): views/tree, views/chat, views/side, dialogs/chat-dialogs, views/missions, views/usage, views/conversations, views/library, views/settings, views/appearance, views/world, dialogs/session-dialogs, dialogs/quickhacks. Cada módulo = IIFE `(function(){"use strict";const {h,clear}=NET; …})();`.
- Pestañas de sesión: contenedor `#tabs` (role=tablist), las pinta `views/tree.js`. Vista actual en `NET.state.view`, sesión activa `NET.state.session`.

## Piel y reglas (obligatorias)
- Tokens CSS del shell: `--bg --fg --dim --line --panel --acc(amarillo) --cy --err --ok --warn --ui --num --mono`. Usa SOLO variables, para que las 4 variantes (Net/Arasaka/Militech/Afterlife) funcionen. Clases comunes de app.css: `.pane .pg-h .btn(.go/.no) .chip(.ok/.err/.warn/.cy/.acc) .dot(.work/.wait/.done/.err/.idle) .fld .tabs .tbl .bar(.hot/.warn) .empty .skel .cap .sec kbd`. Reutilízalas; no redefinas.
- Personalidad, no «chatbot típico»: sin tarjetas redondeadas genéricas ni sombras difusas; esquinas cortadas (clip-path), filas con líneas, tipografía Michroma para cifras/títulos, Rajdhani mayúsculas espaciadas para etiquetas, mono para datos. Metáforas: NET (sesiones/proyectos), DAEMONS (subagentes/misiones), BREACH (misión con etapas), ICE/Blackwall (permisos, planes, preguntas), RAM (contexto/límites/relevo), QUICKHACKS (macros/paleta), DECK (ajustes). Los textos funcionales siguen el inventario (etiquetas reales de la app en español); la metáfora va en estilo, títulos de sección y microcopia, sin cambiar la función.
- Animación solo `transform`/`opacity`; todo se apaga con `prefers-reduced-motion` (el shell ya lo hace global); <3 destellos/s; sin sombras/glows en textos/logos; contraste AA.
- Accesibilidad: roles/aria, foco visible, teclado completo (los atajos del inventario deben funcionar donde apliquen y mostrarse con `<kbd>`), diálogos con Esc.
- Responsive: debe verse bien a 1440×860, 1100 y 390 px (sin desbordes horizontales).
- Cada vista que tenga estados de carga/vacío/error debe poder mostrarlos (botón en ESTADOS).
- Prohibido: UI para notas incrementales al coordinador (steer); recursos remotos; `innerHTML` con datos; heredoc/sed para editar (usa Write/Edit).
- Verificación: sin errores en consola; pruébalo con Playwright como en `crates/desktop-tauri/ui` (`import {chromium} from "@playwright/test"`, `executablePath: ~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome`, script temporal `.tmp.mjs` en esa carpeta, bórralo al terminar). Capturas en `prototypes/net-revamp/capturas/<tu-modulo>-*.png`.
- Tu informe final: estado A2A (completed/failed), archivos creados, lista corta de lo que NO alcanzaste. Sin pegar código.
