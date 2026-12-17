---
title: Propuesta de rework «NET» (netrunner / Blackwall)
fecha: 2026-12-16
alcance: crates/desktop-tauri/ui/src
lentes: visual-ux, estructural, funcional
estado: propuesta, sin ejecutar
---

# Rework «NET»: estética y organización inspiradas en Cyberpunk 2077

Fuente: tres analistas de solo lectura (visual-ux V, estructural E, funcional F). Las citas `archivo:línea` son de ellos; no se ejecutó nada. Las mayores zonas no revisadas están al final.

## Diagnóstico

- Las 16 pieles comparten la misma rejilla `rail | tree | center | side | status` (`App.svelte:194-209`). Cambia el maquillaje, no la organización. 12 de las 16 son pastiches retro; ninguna es futurista.
- La navegación es plana: 7 vistas en el Rail sin jerarquía, 12 diálogos sueltos y una paleta con grupos incoherentes («Vista», «Sesión», «Herramientas», «Macros»…).
- Permisos en 4 sitios (chat, misiones, ajustes, árbol), subagentes en 5 superficies, uso/contexto con vistas duplicadas.
- Buena noticia: la lógica ya vive en stores y en un registro declarativo, y la raíz ya publica estados (`data-st`, `data-subagents`, `data-mode`…) que sirven como vocabulario netrunner casi gratis.

## Concepto

La app es un **cyberdeck**. Cada agente es un netrunner; cada proyecto, un nodo de la NET; lo que pide permiso es ICE; lo que se desconecta cae tras el Blackwall.

| Metáfora | Capacidad real que ya existe | Dónde |
|---|---|---|
| NET | proyectos, sesiones, conversaciones, biblioteca | Rail, Tree |
| DAEMONS | subagentes (SwarmAgent), carriles de misión | Swarm, Lanes |
| BREACH PROTOCOL | misión: 7 etapas, `dependencies`, `blocked_by`, `BlockReason` | missions/model.ts:6-19 |
| ICE / Blackwall | permisos, plan, pregunta, política | PermissionCard, PendingCard |
| RAM | ContextMeter, límites 5 h y semana, relevo automático | ContextMeter.svelte:39-45 |
| QUICKHACKS | macros, promptgen, análisis, paleta | macros/, palette/ |
| Flatline / trace | error, fallos fijados, `BlockReason` | swarm-summary.ts:118-127 |
| Reboot | relevo de sesión | chat/relay.ts |
| CYBERDECK | Apariencia / pieles | themes/ |

No inventar (no existe en backend): niveles, XP, tiempo límite de breach, daño real de ICE, «Blackwall» como entidad, coste de RAM por daemon, jerarquía de subagentes. Las confirmaciones destructivas deben seguir diciendo qué comando se ejecuta.

## Estética (piel nueva `net`, no retematizar las 16)

La regla «respetar-piel» y el contrato revamp prohíben tocar las 16 pieles: el rework es una **piel nueva** más un **layout alterno**, como ya hace el modo Mundo.

- **Paleta (V2)**: fondo casi negro azulado; amarillo `#fcee0a` como acento, cian `#00f0ff`, magenta/rojo `#ff2a6d` para error. Solo oscura (el amarillo falla AA sobre claros). Verificar contra `contrast.test.ts`.
- **Forma**: esquinas achaflanadas con `clip-path` estático en `.pane/.btn/.chip`; títulos «// NOMBRE»; sin blur animado.
- **Tipografía**: Rajdhani (UI), Michroma (cifras), JetBrains Mono (código); ya son devDeps.
- **Voz (V3)**: `ThemeVoice` renombra paneles: agents→DAEMONS, context→RAM, sessions→NETRUN, swarm→BREACH. Estados: trabajando=breach en curso, error=flatline rojo, desconectado=Blackwall, plan=matriz hex de Breach Protocol, RAM=celdas segmentadas.
- **Variantes**: Arasaka, Militech y Afterlife con `[data-variant]`, que ya existe.
- **Motion (V4)**: glitch RGB con pseudo-elementos, solo `transform` + `opacity` en `steps()`; barrido de scanline por `translateY`; boot «jack-in» vía `choreo.ts`. Añadir perfil `glitch` a `MotionProfile`. Límites: menos de 3 destellos/s (WCAG 2.3.1), `prefers-reduced-motion` lo apaga todo, `forced-colors` respetado, sin animar `filter/clip-path/text-shadow` (lo impide `motion-lint.test.ts`).
- **Mundo 3D (V5)**: nueva `WorldForm` `net` por el camino `customWorld`: torres=servidores, cables=enlaces, paquetes=daemons, niebla lejana=Blackwall, desarme rojo=flatline. Sin bloom (pixelRatio 1): emisivos y sprites aditivos. **Conflicto**: `PRODUCT.md:21` exige conservar el mundo Unix low-poly; `net` convive como forma alterna, no lo sustituye.

## Organización (layout «NET»)

1. **Dominios sobre el registro (E1)**: campo `domain` en `ViewDef` y rail agrupado: NET, DAEMONS, QUICKHACKS, BLACKWALL, RAM, DECK. Los ids actuales (`settings.view`, `?view=`) se mantienen como alias.
2. **Vista BLACKWALL (E2, F1)**: bandeja unificada de pendientes de todas las sesiones y misiones, más la política de permisos (hoy enterrada en Ajustes). Un solo componente «Intrusión» compartido por chat y misiones: objetivo, tipo de ICE (lectura/escritura/shell/red), breach (permitir) o abort (denegar), con los mismos atajos Y/S/A/N/D/E. Hoy `PendingCard` solo tiene clic y sin reglas ni diff.
3. **Vista DAEMONS (E3, F3)**: lista de procesos que absorbe Swarm, Lanes y OrchestratorDock; en el chat queda una «daemon bar» siempre visible bajo el composer. Hoy el swarm se pliega y no se puede abrir mientras hay un permiso pendiente (`SwarmLive.svelte:28`), justo cuando más interesa.
4. **Breach Protocol (F2)**: StageBar de misión como secuencia de celdas de código; `blocked_by` como conexión rota; acciones de tarea presentadas como reroute/reboot/bypass/skip sin cambiar el contrato.
5. **RAM siempre visible (F4)**: ContextMeter en la AgentBar; relevo = «purga de RAM en N s» con la cuenta atrás de 10 s existente. Sin ventana de contexto se mantiene «—».
6. **QUICKHACKS (E5, F5)**: macros, promptgen y análisis como «cartas» en una vista; la paleta pasa a «jack-in» con grupos por dominio y prefijos `>` quickhack, `#` sesión, `@` daemon. Se cambia solo `group`, nunca los ids de comando (los atajos de `[keys]` dependen de ellos).
7. **Cola global de atención (F6)**: orden por `ATTENTION_ORDER` (permiso, pregunta, conciliar, aprobación, fallo, pausa, en marcha), resuelta con las teclas de F1.
8. **Layout HUD de la piel (V6)**: grid propio en `skin.css` de `net`: rail=barra vertical de quickhacks, árbol=mapa NET, lateral=HUD de RAM+daemons, estado=ticker, chat como log de terminal.

## Hoja de ruta propuesta

| Fase | Contenido | Esfuerzo | Riesgo |
|---|---|---|---|
| 0 | Limpieza previa: vistas duplicadas (`builtin-views.ts`, dos `UsageView`), `ViewEntry` redeclarado 3 veces, `docs/desktop.md:26` dice «cuatro pieles» | S | tests del registro asumen builtins |
| 1 | `domain` en `ViewDef` + rail agrupado + grupos de paleta | M | alias de ids |
| 2 | Piel `net` piloto: tokens, tipografía, voz, esquinas, variantes (sin layout nuevo) | M | contraste AA, contrato 306 funciones, `theme-lint` (manifest ≤1400 B) |
| 3 | Componente Intrusión compartido + vista BLACKWALL | M | `PendingCard` sin `suggestions`; verificar IPC de misiones |
| 4 | DAEMONS (extraer `SwarmAgent` a `lib/`) + daemon bar | L | mascotas compartidas con 16 pieles |
| 5 | Breach Protocol en misiones + RAM + quickhack deck | M | solo mapear campos existentes |
| 6 | Layout HUD de `net` + motion glitch/jack-in | M | e2e dependen de `data-region` |
| 7 | Mundo `net` | L | conflicto con `PRODUCT.md`; WebGL opcional |

Ejecución: un agente por piel, máx. 3 en paralelo, verificar con `revamp-ui/verificar.mjs`, en worktree `feat/net-rework` (más de 4 archivos). La base e2e ya trae ~160 fallos previos: comparar por nombre contra la base.

## Restricciones duras

- Presupuesto real: JS 1024 KB gzip y CSS inicial 40 KB gzip (`scripts/check-budget.mjs:10-14`); `tokens.css` y `manifest.ts` son eager.
- Contraste AA por piel, tokens planos sin nesting, sin recursos remotos (`theme-lint.test.ts`).
- WebGL opcional con fallback plano; liberar recursos al salir del modo.
- Reorg pendiente y `feat/revamp-app` aún sin integrar: este rework debe ir después, o se pisan.

## Decisiones del usuario (2026-12-16)

- `net` es una **piel opcional, independiente** del resto. No cambia la predeterminada ni toca las 16 existentes.
- Las pieles actuales se **eliminarán todas eventualmente** y se rehará el sistema de pieles desde cero. `net` es la primera y debe servir de plantilla de ese sistema nuevo.

Consecuencias:
- No hace falta mantener compatibilidad con el contrato de las pieles viejas (`data-region`, `skin-contract`, revamp de 306 funciones): `net` define el suyo y las viejas se retirarán, no se migrarán. Mientras convivan, `net` no debe romper sus tests.
- `feat/revamp-app` deja de ser prerrequisito: invertir en integrar el revamp de pieles que se van a borrar es dudoso. Pendiente de confirmar si se pausa.
- Los cambios de organización (dominios, BLACKWALL, DAEMONS, RAM) afectan al shell compartido. Para no tocar las pieles viejas, van detrás del layout alterno de `net`, como el modo Mundo, hasta que las viejas desaparezcan.
- El mundo `net` convive con el Unix low-poly mientras este exista; `PRODUCT.md:21` se revisará al retirar Unix.

Pendiente: ¿se pausa `feat/revamp-app`? ¿Orden y fecha de retirada de las pieles viejas?

## No revisado

`lib/keys/registry` y atajos `[keys]` (Rust), AgentBar, Composer, QuestionSheet, PlanApprovalCard, `World.svelte` completo, CSS interno de pieles, e2e, y si `settings/UsageView` es copia muerta. Los conteos de `data-region` son parciales.
