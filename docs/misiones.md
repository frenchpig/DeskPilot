---
title: Misiones multi-proyecto
description: Equipos mixtos con coordinador separado, aprobación humana y ejecución persistente
order: 7
updated: 2026-10-19
---

# Misiones multi-proyecto

Una misión reúne proyectos y agentes bajo un objetivo común. Claude, Codex y Cursor pueden ocupar cualquier rol. El coordinador tiene una sesión separada, reparte investigación, contrasta planes y entrega el resultado conjunto. Los miembros implementan en sus carpetas.

## Uso en Agent Team

1. Abre **Alt+M** (configurable con `keys.missions`) o `/mision`.
2. Pulsa **n** para ver equipos; **n** crea uno y **e** edita el seleccionado. **Enter** abre un selector con búsqueda para proyecto, agente y modelo: escribe para filtrar, usa **↑↓** y confirma con **Enter**; **Esc** cancela. Los proyectos salen del registro de la app y deben existir; si falta uno, regístralo desde **F2**. Al elegir proyecto se completa el nombre de un miembro nuevo. Añade miembros con **a**, quita uno con Supr y guarda con **s**.
3. En la lista de equipos, Enter crea una misión. Selecciona proveedor y modelo del coordinador con los mismos selectores y escribe el objetivo; **s** inicia planificación. Cambiar proveedor limpia el modelo anterior. No se guardan equipos ni se inician misiones con selecciones fuera del catálogo.
4. Abre la misión y entra en cada tarea para consultar su conversación, dependencias y consumo disponible. **v** muestra el plan y el resultado completos, con ajuste de líneas y desplazamiento.
5. En etapa `approval`, **a** abre el plan; **y** aprueba exactamente esa versión. Si otro cliente la cambia, la aprobación falla.
6. **q** abre permisos o preguntas pendientes. Puedes conceder o denegar permisos; en preguntas, edita cada respuesta con Enter y envía con **s**.

En una misión: **p** pausa nuevos encargos; **c** continúa; **e** solicita una revisión del objetivo; **x** pide confirmar cancelación. Una revisión exige que terminen los turnos actuales, conserva el historial e invalida la aprobación. En una tarea, **t** permite reintentar tras confirmar que revisaste los efectos del intento anterior.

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
