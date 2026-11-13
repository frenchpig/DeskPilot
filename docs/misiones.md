---
title: Misiones multi-proyecto
description: Equipos mixtos con coordinador separado, aprobación humana y ejecución persistente
order: 7
updated: 2026-10-20
---

# Misiones multi-proyecto

Una misión reúne proyectos y agentes bajo un objetivo común. Claude, Codex y Cursor pueden ocupar cualquier rol. El coordinador tiene una sesión separada, reparte investigación, contrasta planes y entrega el resultado conjunto. Los miembros implementan en sus carpetas.

## Uso en Agent Team

Misiones es una vista propia, no un diálogo: ocupa el área del chat y el panel como una pestaña más y no bloquea nada. **F5/F6**, **Alt+1..9**, el árbol y las pestañas siguen funcionando; **Alt+M** (configurable con `keys.missions`) o `/mision` la abren y la cierran, y **F5/F6** vuelve primero a la pestaña donde estabas.

**Árbol lateral.** Arriba de los proyectos está la sección **◆ MISIONES · N en marcha ⚠N**, con una fila por misión: símbolo de lo que espera (`⚠` permiso, `?` pregunta o tarea detenida, `◇` aprobación, `✖` fallos, `▶` en marcha, `⏸` pausada), objetivo y tareas hechas/totales. Las terminadas y canceladas van plegadas en «▸ N terminadas». Un clic en la cabecera abre el resumen; en una misión, la abre. El árbol aparece aunque no haya sesiones si hay misiones.

**Resumen.** Tabla de todas las misiones con lo que necesita tu atención arriba: estado, equipo, objetivo, etapa, barra de progreso, costo y hace cuánto se movió. **Enter** abre, **n** crea una misión (eliges equipo y luego coordinador, modelo y objetivo; **s** empieza a planificar) y **e** abre los equipos.

**Equipos.** **n** crea uno y **e** edita el elegido. **Enter** en proyecto, agente o modelo abre un selector con búsqueda: escribe para filtrar, **↑↓** y **Enter**; **Esc** cancela. Los proyectos salen del registro de la app y deben existir (regístralos desde **F2**). Al elegir proyecto se completa el nombre de un miembro nuevo. **a** añade miembro, **Supr** lo quita y **s** guarda. Cambiar de agente limpia el modelo; no se guardan equipos ni se inician misiones con selecciones fuera del catálogo.

**Una misión.** Arriba: objetivo, equipo, estado, costo y la barra de etapas (`reparto ✓ ─ planes ✓ ─ … ─ ▶ ejecución 3m ─ ○ revisión ─ ○ lista`). En aprobación aparece una franja con **v** ver plan · **y** aprobar · **c** pedir cambios (también clicables). Debajo:

- **CARRILES**: uno para el coordinador y otro por miembro (proyecto · agente · modelo) con sus cuentas `✔` hechas, `▶` en marcha, `⚠` permiso o pregunta, `?` detenidas, `◌` bloqueadas detrás de una detenida, `○` en cola, `✖` fallidas y `⊘` canceladas, y su costo. Cada carril tiene una línea de tiempo con el tramo real de cada tarea coloreado por estado (`▶` marca la que está en marcha) y sus tareas como chips. **↑↓** cambia de carril, **←→** de tarea, **Enter** o un clic abre su detalle. La tarea elegida resalta sus dependencias (`←`) y las que la esperan (`→`).
- **Panel derecho**: el registro de **EVENTOS** en vivo (etapas, tareas que empiezan o terminan, mensajes de los agentes, permisos, errores; **h** añade cada herramienta que usan), el detalle de una **TAREA** (estado; si está parada, **POR QUÉ ESTÁ PARADA** con su causa, desde cuándo, cuántas esperan y el paso recomendado; **ACCIONES** disponibles o por qué no; dependencias, tiempos, turnos, tokens, costo, encargo, últimos mensajes y **RESULTADO**, que dice «(vacío)» si el agente no entregó nada) o el **PLAN** (**v**). **Esc** vuelve a los eventos y, desde ahí, al resumen.
- **PERMISOS Y PREGUNTAS**: tarjetas con el mismo diff y comando completos que el diálogo de las pestañas. **y** permite, **n** deniega, **d** deniega con un motivo que escribes abajo, **Tab** pasa a la siguiente. En preguntas, **Enter** las responde una a una en la entrada.

La entrada de abajo sirve para escribir. En revisión, **c** (o **Enter** sin tarea elegida) indica al coordinador sin cancelar pendientes (`mission_followup`); **R** dos veces replanifica y avisa cuántas tareas cancelará. Fuera de revisión, **c** sigue pidiendo cambios que replanifican (exige que no haya turnos en marcha: pausa con **p** y espera). Mientras escribes, las letras no disparan atajos; **Esc** descarta. Las etiquetas de la entrada distinguen «indicación al coordinador (no replanifica)» de «replanificar (cancela pendientes)».

Otras teclas: **p** pausa nuevos encargos, **r** reanuda, **x** dos veces cancela (los cambios hechos se conservan), **t** dos veces reintenta la tarea elegida tras revisar los efectos del intento anterior, **o** abre la sesión del agente de esa tarea en una pestaña normal para seguir a mano (solo con la tarea detenida). Sin tarea elegida, **t**, **a** y **o** actúan sobre la primera tarea detenida. Con menos de `teams.narrow_cols` columnas (100), carriles y panel se alternan con **Tab**. El pie y la línea de entrada solo anuncian las teclas que sirven en ese momento.

**Tareas detenidas.** Una tarea que pudo escribir y no terminó bien queda **detenida** (`?`, «tarea detenida» en el resumen), distinta de una pregunta del agente. Una franja bajo las etapas la nombra con su causa y cuántas tareas esperan, con botones **a acciones**, **t reintentar**, **o abrir sesión** y, si la misión está en pausa, **r reanudar misión**. Causas registradas: turno sin texto final (con `stop_reason` y última herramienta), error del proveedor, sin `complete:true` con resumen, proceso terminado sin resultado, servicio reiniciado (conserva la causa anterior), no arrancó, o respuesta inválida del coordinador. Las detenidas con una versión anterior del servicio dicen «sin causa registrada».

**a** abre el menú de acciones de la tarea, con el efecto de cada una:

- **reintentar**: nuevo turno en la misma sesión; conserva cambios y contexto.
- **reintentar con indicaciones**: escribes qué debe hacer distinto y se añade al encargo.
- **reintentar en sesión nueva**: sin el contexto anterior del agente.
- **cambiar agente y reintentar**: eliges proveedor y modelo del catálogo.
- **marcar como hecha**: escribes qué comprobaste; queda como artefacto `resumen-manual` y sus dependientes arrancan.
- **saltar tarea**: escribes por qué; sus dependientes arrancan sin su resultado.
- **abrir sesión**: como **o**.

Marcar como hecha y saltar piden una segunda confirmación con **y** (otra tecla lo anula), solo existen para tareas de ejecución de un miembro y quedan en los eventos y en la revisión del coordinador como `resolved_manually`. Reintentar desde la TUI reanuda también la misión si estaba en pausa. Si la revisión final pide más trabajo (`complete:false`), la franja muestra **y** aceptar y cerrar · **c** indicar al coordinador · **R** replanificar. **y** da el informe por bueno y deja la misión lista; **c** encarga otra revisión con tu texto (válido con turnos de miembros en marcha); **R** cancela pendientes y vuelve al reparto. Un servicio sin la capacidad `followup` conserva el aviso anterior («c replanifica; r volvería a pausar»). Si la respuesta del coordinador no se puede interpretar, su tarea queda detenida y se reintenta con **t** sin pausar la misión. Con un servicio de una versión anterior solo se ofrecen reintentar y abrir sesión hasta reiniciarlo.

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
agent-claude mission accept ID
agent-claude mission followup ID "Indicación al coordinador"
agent-claude mission revise ID "Corrección del objetivo"
agent-claude mission retry ID TAREA ["indicaciones opcionales"]
agent-claude mission resolve ID TAREA completed|skipped "qué comprobaste"
agent-claude mission cancel ID
```

`retry` pide confirmación interactiva y, si la misión estaba en pausa, la reanuda. `resolve` cierra a mano una tarea detenida de ejecución y exige escribir el id de la tarea para confirmar. `accept` cierra una revisión pausada con informe. `followup` encarga otra revisión con el texto indicado, sin cancelar tareas ni invalidar el plan.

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

Un fallo mantiene pendientes sus dependientes y deja continuar tareas independientes. El reintento es explícito, conserva resultados anteriores y **no reanuda** una misión en pausa (la TUI y la CLI la reanudan aparte, como decisión de la persona). `mission_retry` acepta `text` (indicaciones), `fresh=true` (sesión nueva) y `agent` (otro proveedor/modelo) con `reconciled=true`, y rechaza tareas de etapas anteriores; cada reintento queda como evento. Por MCP no se reintentan tareas de ejecución detenidas sin conciliar: eso lo decide una persona en la TUI o la CLI. No se sustituye automáticamente un proveedor.

`mission_resolve` (`outcome` `completed` o `skipped`, `summary` y `confirm` igual al id de la tarea) cierra a mano una tarea detenida de ejecución. No está disponible por MCP. Una tarea saltada cuenta como satisfecha para sus dependientes y para avanzar de etapa; la revisión del coordinador recibe `resolved_manually` y debe señalarla en el informe.

`mission_accept` cierra la misión cuando la revisión está en pausa con informe (`complete:false`). `mission_followup` crea una tarea del coordinador en revisión con el informe vigente y el texto de la persona. Ninguno cancela tareas ni toca sesiones; no están disponibles por MCP.

Cada detención guarda su causa tipada en `block` (`empty_output`, `turn_error`, `incomplete`, `exited`, `restarted`, `permission`, `question`, `review_invalid`, `start_failed`) y su hora en `blocked_at`; `error` es su texto legible. El stderr de los proveedores se conserva en memoria y solo explica un cierre sin resultado: ya no pisa la causa ni queda en tareas terminadas. Los permisos ya no copian el contenido de la herramienta al error.

Al reiniciar se recuperan las misiones en pausa. Los turnos que pudieron haber ejecutado acciones quedan en `input-required` con causa `restarted`, que conserva la causa anterior; las tareas ya detenidas por otra causa la mantienen. Revisa archivos, procesos y resultados antes de reintentarlos. No basta con continuar para repetirlos. Una tarea de escritura incierta bloquea nuevas escrituras sobre esa carpeta hasta conciliarla (no cuentan las que tienen proceso vivo o una tarjeta pendiente); la TUI marca esas tareas como bloqueadas y dice por cuál.

Riesgo residual: cualquier proceso del mismo usuario puede hablar con el socket privado, incluido un agente con acceso a la terminal. Las restricciones de MCP, `confirm` y la huella de aprobación evitan errores y abusos casuales, pero no son una frontera de seguridad frente a un proceso malicioso de la misma cuenta; aislar a los agentes con sandbox queda pendiente.

Cancelar conserva los cambios ya realizados. Para cerrar una misión con éxito, todos los encargos deben terminar y el coordinador debe comprobar las evidencias. Si falta verificación, devuelve el informe pendiente y pausa la misión.

## Estado, protocolo y consumo

El servicio guarda un snapshot transaccional en `~/.local/state/agent-team-claude/service/missions.json`: escribe, sincroniza y reemplaza atómicamente. Un lock del sistema garantiza un único escritor. La carpeta es privada y el socket tiene permisos 0600. `service.log` conserva errores de arranque.

`AGENT_TEAM_SERVICE_DIR` permite una instancia aislada para pruebas. El protocolo local es JSON por socket Unix y tiene versión explícita. El alcance inicial es Linux/WSL en una misma máquina.

Los cambios del protocolo 1 son aditivos. `status` y `mission_board` anuncian `features` (`block`, `resolve`, `board_rev`, `followup`); la TUI oculta lo que un servicio anterior no anuncia. `mission_board` acepta `mission_revision`: si la misión no cambió responde `mission_unchanged` sin reenviarla, y cuando la envía recorta los mensajes a los últimos de cada tarea y deja texto solo en su último artefacto (`mission_artifact` da el completo). El servicio solo copia y escribe las misiones que pueden avanzar de etapa; en reposo el ciclo no escribe nada.

Tras actualizar el binario hay que reiniciar el servicio. Lo recomendado es `agent-claude service restart --graceful [--timeout SEGUNDOS]` (60 s por defecto): el servicio pasa a modo drenaje (feature `drain_v1`; `status` informa `draining` y `drain_busy`), encola los mensajes nuevos sin entregarlos, deja de despachar tareas de misiones, espera a que terminen los turnos en curso o venza el plazo, marca las sesiones vivas con `resume_on_start` en `sessions.json` y se cierra; después la CLI lo relanza desde la ruta instalada y espera su `status`. La CLI se separa en su propia sesión (`setsid`) y deja su progreso en `restart.log` dentro del directorio del servicio, así que funciona aunque se lance desde un agente hijo del servicio. La espera cuenta como activa a toda sesión con turno en curso, subagentes en segundo plano o una interacción pendiente. Si la CLI corre dentro de un agente del servicio (el servicio inyecta `AGENT_TEAM_SESSION_ID` a cada agente de sesión), esa sesión no se espera ni se da su turno por cortado: se reanuda sin aviso. Ni el servicio ni los agentes heredan `AGENT_TEAM_RESTART_CHILD` (la marca interna del proceso separado), para que un reinicio lanzado desde un agente no se confunda con él. Si vence el plazo con turnos activos, esos turnos se cortan. Al arrancar, el servicio consume las marcas `resume_on_start` (un crash posterior no reanuda solo) y reanuda esas sesiones de forma escalonada (primero las que tenían turno o cola; espaciado y tope simultáneo en constantes de `shared_sessions.rs`), despausa su cola y entrega lo encolado en orden; si el turno se había cortado, antepone un aviso de sistema (que también pide no relanzar el reinicio salvo que el usuario lo pida). Una sesión que no se reanuda tras tres intentos queda interrumpida con el motivo en su conversación, sin frenar a las demás. **Misiones tras un reinicio gracioso.** Al completar el drenaje el servicio deja el archivo `graceful-restart` en su directorio y el siguiente arranque lo consume. En ese caso solo quedan en pausa las misiones que tenían tareas cortadas (en marcha o esperando una tarjeta): esas tareas pasan a `input-required` con causa `restarted`, visible en la misión, y se recuperan de forma explícita. Las demás misiones conservan su estado, incluida una pausa puesta por el usuario, y siguen solas. `service stop` y un crash (sin ese archivo) mantienen el comportamiento de arriba: pausan todas las misiones no terminadas y dejan sus turnos para conciliar.

Instala el binario nuevo con `cp` a un archivo temporal en el mismo directorio y `mv` atómico sobre el instalado. Un proceso vivo conserva el binario anterior como «(deleted)»: al relanzar, el servicio usa la ruta instalada (o `AGENT_TEAM_SERVICE_BIN` si está definida). Un `bridge` que detecta su binario reemplazado o un servicio de otra instancia termina limpiamente (salida 0) para que el supervisor del cliente lo relance y lea las `features` del servicio nuevo.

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

Los tests `service::tests` recorren planificación, aprobación y ejecución con los tres protocolos simulados y proyectos temporales, además de turnos vacíos, reintentos (sin reanudar, por etapa, en sesión nueva, rechazados por MCP), cierre manual y revisión inválida. El script adicional verifica servicio real, socket, arranque único, un turno vacío con su causa y recuperación; requiere que el entorno permita sockets Unix.

Para aceptación con cuentas reales, configura los tres proveedores y modelos disponibles, crea proyectos de prueba y repite una misión pequeña con cada proveedor como coordinador. Verifica permisos pendientes, cierre/reapertura de la TUI y recuperación tras detener el servicio. Usa proyectos temporales para esta comprobación inicial.
