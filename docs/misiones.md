---
title: Misiones multi-proyecto
description: Equipos mixtos con coordinador separado, aprobación humana y ejecución persistente
order: 7
updated: 2026-10-19
---

# Misiones multi-proyecto

Una misión reúne proyectos y agentes bajo un objetivo común. Claude, Codex y Cursor pueden ocupar cualquier rol. El coordinador tiene una sesión separada, reparte investigación, contrasta planes y entrega el resultado conjunto. Los miembros implementan en sus carpetas.

## Uso en Agent Team

Misiones es una vista propia, no un diálogo: ocupa el área del chat y el panel como una pestaña más y no bloquea nada. **F5/F6**, **Alt+1..9**, el árbol y las pestañas siguen funcionando; **Alt+M** (configurable con `keys.missions`) o `/mision` la abren y la cierran, y **F5/F6** vuelve primero a la pestaña donde estabas.

**Árbol lateral.** Arriba de los proyectos está la sección **◆ MISIONES · N en marcha ⚠N**, con una fila por misión: símbolo de lo que espera (`⚠` permiso, `?` pregunta, `◇` aprobación, `✖` fallos, `▶` en marcha, `⏸` pausada), objetivo y tareas hechas/totales. Las terminadas y canceladas van plegadas en «▸ N terminadas». Un clic en la cabecera abre el resumen; en una misión, la abre. El árbol aparece aunque no haya sesiones si hay misiones.

**Resumen.** Tabla de todas las misiones con lo que necesita tu atención arriba: estado, equipo, objetivo, etapa, barra de progreso, costo y hace cuánto se movió. **Enter** abre, **n** crea una misión (eliges equipo y luego coordinador, modelo y objetivo; **s** empieza a planificar) y **e** abre los equipos.

**Equipos.** **n** crea uno y **e** edita el elegido. **Enter** en proyecto, agente o modelo abre un selector con búsqueda: escribe para filtrar, **↑↓** y **Enter**; **Esc** cancela. Los proyectos salen del registro de la app y deben existir (regístralos desde **F2**). Al elegir proyecto se completa el nombre de un miembro nuevo. **a** añade miembro, **Supr** lo quita y **s** guarda. Cambiar de agente limpia el modelo; no se guardan equipos ni se inician misiones con selecciones fuera del catálogo.

**Una misión.** Arriba: objetivo, equipo, estado, costo y la barra de etapas (`reparto ✓ ─ planes ✓ ─ … ─ ▶ ejecución 3m ─ ○ revisión ─ ○ lista`). En aprobación aparece una franja con **v** ver plan · **y** aprobar · **c** pedir cambios (también clicables). Debajo:

- **CARRILES**: uno para el coordinador y otro por miembro (proyecto · agente · modelo) con sus cuentas `✔ ▶ ⚠ ○ ✖` y su costo. Cada carril tiene una línea de tiempo con el tramo real de cada tarea coloreado por estado (`▶` marca la que está en marcha) y sus tareas como chips. **↑↓** cambia de carril, **←→** de tarea, **Enter** o un clic abre su detalle. La tarea elegida resalta sus dependencias (`←`) y las que la esperan (`→`).
- **Panel derecho**: el registro de **EVENTOS** en vivo (etapas, tareas que empiezan o terminan, mensajes de los agentes, permisos, errores; **h** añade cada herramienta que usan), el detalle de una **TAREA** (estado, tiempos, turnos, tokens, costo, dependencias, encargo, últimos mensajes y artefactos) o el **PLAN** (**v**). **Esc** vuelve a los eventos y, desde ahí, al resumen.
- **PERMISOS Y PREGUNTAS**: tarjetas con el mismo diff y comando completos que el diálogo de las pestañas. **y** permite, **n** deniega, **d** deniega con un motivo que escribes abajo, **Tab** pasa a la siguiente. En preguntas, **Enter** las responde una a una en la entrada.

La entrada de abajo sirve para escribir: **c** (o **i**) empieza un mensaje de cambios para el coordinador, que replanifica la misión al enviarlo con **Enter** (exige que no haya turnos en marcha: pausa con **p** y espera). Mientras escribes, las letras no disparan atajos; **Esc** descarta.

Otras teclas: **p** pausa nuevos encargos, **r** reanuda, **x** dos veces cancela (los cambios hechos se conservan), **t** dos veces reintenta la tarea elegida tras revisar los efectos del intento anterior, **o** abre la sesión del agente de esa tarea en una pestaña normal para seguir a mano (solo con la tarea detenida). Con menos de `teams.narrow_cols` columnas (100), carriles y panel se alternan con **Tab**.

**Avisos.** Si una misión pasa a pedir permiso, una respuesta o tu aprobación, falla o termina mientras miras otra cosa, suena el aviso de `ui.notify` (campana u OSC 9), su fila del árbol se marca con `•` y el contador de la cabecera lo refleja. Abrirla quita la marca.

**En vivo.** La vista espera cambios del servicio (`mission_board`, espera larga) en vez de consultar cada pocos segundos, así nunca bloquea el teclado. Si el servicio está detenido, el árbol se llena leyendo `missions.json` y el servicio arranca al abrir, crear o actuar sobre una misión.

Las sesiones y modelos elegidos quedan fijados en la misión. Editar el equipo guardado afecta a misiones futuras. Varios miembros pueden compartir proyecto; el servicio serializa sus escrituras y el coordinador debe definir su responsable de integración. Los editores y procesos externos no participan en ese bloqueo.

Los selectores se cargan al abrir Misiones. Ofrecen proveedores cuyo binario configurado está instalado y, por proveedor, los modelos anunciados por las sesiones abiertas. Si todavía no hay catálogo, muestran los modelos de la configuración local, indicando que su disponibilidad en la cuenta no está verificada. Si la lista está vacía, abre una sesión de ese agente y vuelve a Misiones para recoger su catálogo. Los nombres y el objetivo siguen siendo texto libre; proyectos, agentes y modelos se eligen de las listas.

## Servicio y CLI

El servicio arranca bajo demanda y es independiente de la TUI. Usa la configuración habitual de Agent Team; cambiarla requiere reiniciar el servicio. Cerrar un cliente no detiene sus misiones.

```sh
agent-claude service start
agent-claude service status
agent-claude service stop
agent-claude mission teams
agent-claude mission start EQUIPO codex MODELO "Objetivo entre proyectos"
agent-claude mission list
agent-claude mission get ID
agent-claude mission approve ID
agent-claude mission pause ID
agent-claude mission resume ID
agent-claude mission revise ID "Corrección del objetivo"
agent-claude mission retry ID TAREA
agent-claude mission cancel ID
```

`approve` muestra el plan y sus tareas, y exige escribir su huella en un terminal interactivo. No acepta confirmación mediante stdin redirigido. Un proceso con control completo de la cuenta puede acceder al socket privado; esta confirmación no constituye una frontera de seguridad contra ese proceso.

`mission answer ID TAREA JSON` muestra la solicitud y exige confirmación interactiva. Para permisos, el JSON es `{"allow":true}` o `{"allow":false}`. Para preguntas, es `{"answers":{"identificador_o_pregunta":"respuesta"}}`; consulta los identificadores en `mission get`.

`mission team-put ARCHIVO.json` importa un equipo:

```json
{"id":"wiwo","name":"WiWO","members":[{"id":"web","label":"WiWO.me","path":"/ruta/real/wiwo.me","agent":{"backend":"claude","model":"modelo-elegido"}}]}
```

Añade ops.wiwo y wiwo.center con sus rutas y modelos. La interfaz configura lo mismo sin JSON. Se importan los equipos anteriores de `teams.toml` al primer arranque, sin sobrescribirlos; se aceptan `member` y `members`. Si un equipo antiguo no especificaba modelos, complétalos antes de iniciar una misión.

## Aprobaciones, fallos y recuperación

La investigación utiliza Claude `plan`, Codex `read-only` y Cursor `ask`; se deniegan permisos adicionales en esa etapa. El servicio solo despacha implementación con aprobación vigente del plan y de las instrucciones/dependencias de sus tareas.

Tras aprobar, Claude y Cursor pasan de sus modos de planificación al modo normal. Se conservan las demás políticas configuradas; Codex configurado expresamente con sandbox `read-only` bloquea implementación hasta habilitar `workspace-write`. La aprobación de un plan no responde automáticamente a permisos que solicite el proveedor.

Los cambios de alcance se tramitan como revisión del plan. Los miembros deben detenerse si detectan que requieren cambiar un contrato aprobado. El servicio no puede deducir por sí solo el significado de cada edición.

Un fallo mantiene pendientes sus dependientes y deja continuar tareas independientes. El reintento es explícito y conserva resultados anteriores. MCP admite sustituir proveedor/modelo con `mission_retry`, `agent` y `reconciled=true`; no se sustituye automáticamente un proveedor.

Al reiniciar se recuperan las misiones en pausa. Los turnos que pudieron haber ejecutado acciones quedan en `input-required`: revisa archivos, procesos y resultados antes de reintentarlos. No basta con continuar para repetirlos. Una tarea de escritura incierta bloquea nuevas escrituras sobre esa carpeta hasta conciliarla.

Cancelar conserva los cambios ya realizados. Para cerrar una misión con éxito, todos los encargos deben terminar y el coordinador debe comprobar las evidencias. Si falta verificación, devuelve el informe pendiente y pausa la misión.

## Estado, protocolo y consumo

El servicio guarda un snapshot transaccional en `~/.local/state/agent-team-claude/service/missions.json`: escribe, sincroniza y reemplaza atómicamente. Un lock del sistema garantiza un único escritor. La carpeta es privada y el socket tiene permisos 0600. `service.log` conserva errores de arranque.

`AGENT_TEAM_SERVICE_DIR` permite una instancia aislada para pruebas. El protocolo local es JSON por socket Unix y tiene versión explícita. El alcance inicial es Linux/WSL en una misma máquina.

Los encargos y resultados usan Task, Message y Artifact de A2A. Los IDs de miembros, tareas y sesiones son persistentes y no dependen de posiciones de pestañas. Las herramientas de pestañas anteriores siguen disponibles por separado.

La skill versionada `team-coordinator` se carga directamente en el coordinador y se distribuye mediante `agent-claude sync`. Una skill ajena del mismo nombre se detecta como conflicto y requiere la decisión de sincronización habitual.

El coordinador recibe planes, resultados pertinentes y referencias; los procesos recuperan su contexto anterior mediante el identificador de sesión del proveedor. `mission_watch` evita consultas repetidas de estado desde MCP. No se cambian modelos para ahorrar tokens. El consumo refleja lo disponible en cada adaptador; los datos ausentes se muestran como desconocidos y Cursor conserva la estimación normalizada de su adaptador.

En `[teams]`, `max_concurrent_tasks` limita procesos simultáneos (4 por defecto) y `max_plan_rounds` limita rondas de alineación (5). Superar las rondas deja la misión esperando revisión.

## Verificación

```sh
cargo test
cargo build
python3 tests/missions_e2e.py target/debug/agent-team-claude
```

Los tests `service::tests` recorren planificación, aprobación y ejecución con los tres protocolos simulados y proyectos temporales. El script adicional verifica servicio real, socket, arranque único y recuperación; requiere que el entorno permita sockets Unix.

Para aceptación con cuentas reales, configura los tres proveedores y modelos disponibles, crea proyectos de prueba y repite una misión pequeña con cada proveedor como coordinador. Verifica permisos pendientes, cierre/reapertura de la TUI y recuperación tras detener el servicio. Usa proyectos temporales para esta comprobación inicial.
