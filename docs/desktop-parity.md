---
title: Escritorio y paridad
description: Contrato de entrega, matriz de paridad y avance verificable
order: 80
updated: 2026-10-20
---

# Escritorio y paridad

## Decisiones confirmadas

Fuente: conversación del 20 de octubre de 2026. Rust y Slint, Linux primero
(Wayland/X11), terminal conservada y sesiones compartidas en vivo. Mantener
identidad, distribución y los seis temas actuales. Editor de apariencia y
extensiones locales con componentes Slint y lógica WebAssembly aislada.
Instalación local sin publicación externa.

El servicio es propietario único de sesiones y persistencia. Cerrar un cliente
no termina agentes. Borradores, pestaña activa, selección y scroll son locales.
Finalizar una sesión es una acción explícita compartida. Una caída no provoca
reenvío automático de mensajes ni aprobaciones.

## Estado de implementación

Base: `4006c87`, rama de trabajo `feat/desktop-parity`. Los cambios sin commit del
directorio original no forman parte de esta base.

| Fase | Estado | Evidencia / condición de cierre |
|---|---|---|
| Inventario y referencia | Hecho | Matriz inferior, baseline de pruebas y benchmark de 60 s con dos sesiones simuladas |
| Núcleo y contrato | Implementado | Core sin UI, DTO/validación/replay, comandos reales y transporte Unix compartido |
| Servicio de sesiones | Verificado | `tests/sessions_e2e.py`: dos TUI, permisos concurrentes, cola, deduplicación durable y recuperación explícita |
| Escritorio básico | Verificado en X11 | Ventanas reales con renderizadores GPU y software; escalas 100/150/200 % |
| Paridad funcional | Implementada; aceptación detallada inferior | Interacción real, historial de 10.000 entradas, misiones y plugins; quedan comprobaciones manuales de plataforma |
| Apariencia y movimiento | Implementado y probado | Seis temas, edición, persistencia, importación/exportación y movimiento reducido |
| Extensiones | Verificadas | Ejemplos WASM, capacidades, almacenamiento, instalación y revocación inmediata desde la UI |
| Entrega | Instalada y verificada | Lanzador y menú reales, binarios cotejados por SHA-256 e informes incluidos |

El servicio anuncia `shared_sessions_v1` y el ejecutable `agent-team-desktop`
usa sus sesiones. Una ventana cerrada deja vivos los agentes. Los clientes
rechazan un servicio antiguo que no anuncie esta capacidad.

La implementación incluye formularios de preguntas/permisos, adjuntos por ruta,
arrastre y portapapeles, búsqueda de conversación, exportación Markdown,
historial paginado, paneles, configuración con control de revisión, equipos y
misiones. La prueba de interacción cubre borradores, Unicode, adjuntos, historial,
permisos, cola, exportación, temas y configuración. La prueba AT-SPI comprueba
nombres, roles, el editor y una acción accesible real. No sustituye una revisión
con un usuario de lector de pantalla ni una prueba de composición IME física.
El modo software cumple las metas de CPU/RSS en reposo. En este WSL quedan sin
cumplir las metas de RSS e intervalo p95 entre cuadros del modo GPU; las cifras
finales y el alcance de la medición aparecen al final de este documento.

## Ejecutar y verificar

```sh
cargo build -p agent-team-claude -p agent-team-desktop -p agent-team-plugin-host
target/debug/agent-team-desktop --config /ruta/absoluta/perfil.toml
target/debug/agent-team-desktop --software --no-motion --safe-mode
python3 tests/sessions_e2e.py target/debug/agent-team-claude
python3 tests/desktop_smoke.py --backend x11 --software
python3 tests/plugins_e2e.py
python3 tests/desktop_smoke.py --backend x11 --software --plugins
python3 tests/desktop_interactions.py
python3 tests/desktop_history.py
python3 tests/desktop_plugins.py
python3 tests/desktop_missions.py
python3 tests/desktop_questions.py
python3 tests/desktop_accessibility.py
python3 tests/desktop_smoke.py --backend x11 --software --plugins --corrupt-plugin --safe-mode
python3 tests/desktop_install.py --bin-dir target/release
```

La captura automatizada usa un HOME temporal y agentes simulados. La prueba
X11/software pasó en este entorno; falta confirmar Wayland nativo. En WSL,
Slint/Winit puede seleccionar X11 aunque exista `WAYLAND_DISPLAY`.
El entorno de prueba necesitó `libxkbcommon-x11`, extraído temporalmente para la
verificación sin alterar los paquetes del sistema.

Para paquetes y SDK, véase [Plugins](../plugins/README.md). La instalación local
se prepara con `scripts/install_desktop.py`, que comprueba los tres binarios y
conserva copias de los archivos sustituidos. No cambia el servicio que ya esté
corriendo ni publica una versión.

Para convivir con un servicio anterior que aún tiene misiones activas:

```sh
python3 scripts/install_desktop.py \
  --prefix "$HOME/.local/opt/agent-team-desktop" \
  --service-dir "$HOME/.local/state/agent-team-claude/desktop-preview-service" \
  --state-home "$HOME/.local/state/agent-team-desktop" \
  --applications-dir "$HOME/.local/share/applications" \
  --desktop-id agent-team-desktop --desktop-name "Agent Team Desktop" \
  --with-example-plugins
```

El instalador crea `bin/agent-team-desktop` y `bin/agent-team-desktop-tui` con el
mismo directorio de servicio. El segundo permite abrir la TUI o usar sus comandos
CLI/MCP contra las sesiones nuevas. `--state-home` separa también el estado de los
clientes e importa solo el catálogo de proyectos en la primera instalación;
no restaura automáticamente los procesos de la instalación anterior.
El selector de conversaciones anteriores enumera los archivos locales de Claude
y Cursor. Codex puede retomarse mediante su ID en las opciones de inicio; su
historial no se enumera, igual que en la interfaz de terminal de referencia.
Los paquetes de ejemplo quedan deshabilitados
en `share/agent-team/plugins`; se instalan y autorizan desde el gestor de plugins.
`--software` selecciona el modo de menor consumo y reduce el movimiento.
Si el sistema carece de `libxkbcommon-x11`, `--runtime-lib-dir` permite copiar una
biblioteca local a ese prefijo sin modificar los paquetes del sistema.
En WSL, si Mesa selecciona llvmpipe y se ha verificado D3D12 con la GPU real,
`--opengl-driver d3d12` fija ese controlador únicamente en los lanzadores de esta
instalación. No cambia variables globales ni la configuración de otras aplicaciones.
La prueba del instalador verifica el menú, ambos lanzadores, la importación
privada del catálogo, el servicio separado y una segunda instalación que
conserva los cambios del usuario y respalda los ejecutables sustituidos.
`--verification-dir target/desktop-checks` adjunta los cuatro informes finales
en `share/doc/agent-team/verification` y rechaza informes correspondientes a
otro ejecutable mediante SHA-256.

La entrega local quedó instalada y probada en
`~/.local/opt/agent-team-desktop`, con la entrada de menú
`~/.local/share/applications/agent-team-desktop.desktop`. El lanzador abrió una
ventana real y el servicio nuevo anunció `shared_sessions_v1`. Se cotejaron los
tres ejecutables y los cuatro informes contra los artefactos verificados.
El servicio anterior conservó su proceso durante la instalación.

## Matriz de aceptación

“Verificado” identifica el alcance de las pruebas ejecutadas; “Implementado”
indica que existe el flujo, pero su aceptación manual completa sigue abierta.
No se equipara una prueba del servicio con una prueba física de todos los
controles de la ventana.

| ID | Área | Escenario de aceptación | Desktop |
|---|---|---|---|
| P01 | Proyectos | Registrar carpeta, rechazar inválida/duplicada, buscar, renombrar y restaurar | Servicio verificado; controles implementados |
| P02 | Sesiones | Crear Claude/Codex/Cursor, renombrar, agrupar, alternar y retomar | Tres proveedores verificados; alternancia GUI probada |
| P03 | Sesiones | Diferenciar ocultar pestaña, desconectar cliente y finalizar sesión | Verificado en GUI y dos TUI |
| P04 | Concurrencia | Dos clientes ven el mismo turno y responden una petición una sola vez | Verificado: primera respuesta válida gana |
| P05 | Recuperación | Reconectar desde cursor; snapshot si se perdió la ventana o cambió instancia | Protocolo y recuperación verificados |
| P06 | Recuperación | Reiniciar servicio sin reenviar mensajes ni autorizaciones | Verificado con SIGKILL y recuperación explícita |
| C01 | Entrada | Multilínea, historial, Unicode, IME y borrador por cliente/sesión | GUI probada; composición IME física pendiente |
| C02 | Comandos | Autocompletar `/` y `@`, cancelar sugerencia y respetar capacidades | Implementado; token y posición Unicode probados |
| C03 | Chat | Streaming, búsqueda, copia fiel y selección entre bloques | Implementado; selección continua en vista de texto |
| C04 | Chat | Renderizar Markdown parcial, tablas, código, enlaces y errores | Parser probado y capturas reales |
| C05 | Adjuntos | Pegar, arrastrar, retirar y enviar imágenes/PDF; tratar formatos y rutas inválidos | Envío por ruta probado en GUI; resto implementado |
| C06 | Historial | Paginar 10.000 mensajes sin crear todos los widgets; exportar conversación | 50 páginas, exportación y posición al alternar sesiones probadas; ListView virtualizado |
| A01 | Agentes | Interrumpir, reiniciar y conservar la cola cuando corresponda | Cola FIFO durable y recuperación explícita verificadas |
| A02 | Agentes | Modelo y catálogo, colaboración, razonamiento, permisos y sandbox reales | Capacidades y modos propios de cada perfil/proveedor |
| A03 | Agentes | Compactar cuando esté disponible, mostrar ausencia de capacidad | Implementado con validación en servicio |
| A04 | Permisos | Aprobar, reglas de sesión, denegar con motivo y cancelar petición retirada | Servicio probado; denegación desde GUI probada |
| A05 | Preguntas | Opción única, múltiple, texto libre, campos secretos y cancelar | Modelo probado; responder/cancelar y aislamiento entre sesiones probados en GUI |
| A06 | Planes | Ver, aceptar, pedir cambios y reabrir planes de los tres agentes | Revisión/versionado probado; controles implementados |
| V01 | Panel | Header, plan, team, worktrees, diff, code y origin | Implementado con datos del servicio |
| V02 | Panel | Asked, said, flows, swarm, activity, recap y log | Implementado con datos del servicio |
| V03 | Información | Costos, contexto, límites, gráficas, Gantt y alertas con datos reales | Cuotas persistidas y contexto por backend probados; gráficas implementadas |
| M01 | Equipos | Crear/editar miembros, proyectos, proveedores y modelos con validación | Editor GUI probado con los tres proveedores |
| M02 | Misiones | Crear, planificar, aprobar, pedir cambios y mostrar etapas | GUI: creación, aprobación y cierre; E2E de los tres coordinadores |
| M03 | Misiones | Carriles, dependencias, detalle, artefactos, eventos, permisos y preguntas | Servicio probado; carriles y detalle implementados |
| M04 | Misiones | Pausar, continuar, cancelar, reintentar, bloquear y resolver según disponibilidad | E2E de reconciliación/reintento; controles implementados |
| S01 | Configuración | Buscar, editar, validar y restaurar; conservar comentarios y `--config` | Control de revisión y comentarios probado; carga GUI probada |
| S02 | Configuración | Aplicación inmediata o en sesiones nuevas; confirmaciones sensibles | Implementado según descriptor; máximo de sesiones probado |
| S03 | Integración | F1 documentación, planes, worktrees, verificación inicial y sync | Verificación inicial/GUI probada; sincronización explícita |
| S04 | Integración | CLI/MCP siguen operativos sin TUI abierta | E2E de sesiones y misiones sin TUI |
| D01 | Apariencia | Seis temas, editor con previsualización, guardar/cancelar/restaurar/importar/exportar | Presets probados; exportar/importar/guardar en GUI probado |
| D02 | Movimiento | Transiciones 120–200 ms, velocidad y reducción; lectura sin saltos | Posición por sesión probada; intervalo p95 de 20,17 ms, meta 16,7 ms pendiente |
| D03 | Accesibilidad | Foco, teclado completo, lector de pantalla, contraste y escalado | AT-SPI real probado; revisión humana completa pendiente |
| X01 | Plugins | Instalar, actualizar, desactivar y eliminar paquete local versionado | Instalar/habilitar/desactivar/retirar probado en GUI; actualización con respaldo |
| X02 | Plugins | API WIT, SDK Rust, datos/acciones por capacidades y almacenamiento privado | WASM real y cuotas/capacidades probados |
| X03 | Plugins | Límites de recursos, revocación, crash del auxiliar y modo seguro | Revocación inmediata GUI y arranque con paquete corrupto verificados |
| X04 | Plugins | Panel de métricas y acción de mensaje instalables como ejemplos | Ambos ejecutados; acción real y capturas con componentes |
| L01 | Linux | Wayland/X11, escalas 100/150/200 %, menú e instalador de usuario | X11 GPU/software y escalas probados; Wayland nativo pendiente |

## Contratos y límites

El core contiene parsers, modelo, preguntas, historial normalizado, planes, diffs,
límites e identidad/configuración de agentes. No importa Ratatui, Crossterm ni Slint.
Los adaptadores existentes siguen usando los mismos tipos mediante reexportación.

`agent-team-client` ya implementa el transporte empleado por `service::call`,
con framing, límites, timeout y errores que distinguen rechazo de resultado
desconocido. Las llamadas no se reintentan automáticamente. `cargo test` conserva
la cobertura del workspace mediante `default-members`.

El protocolo v1 distingue ID de sesión estable, revisión de sesión y cursor global
de eventos. El cursor incluye una instancia de servicio; reiniciar invalida
cursores anteriores. Un cliente atrasado pide snapshot si sus eventos ya se
expulsaron. Los mensajes y los identificadores se validan antes de efectos.

El servicio conecta estos tipos a comandos reales, deduplicación durable,
validación de capacidades y resolución atómica de interacciones. El journal de
eventos es una ventana en memoria; las reservas y resultados de comandos se
conservan por separado en disco. El historial usa archivos incrementales JSONL
con recuperación de la última escritura incompleta y migración respaldada.

El editor, las cachés Ratatui y la selección viven en cada cliente. El servicio
mantiene los proveedores y el estado compartido sin necesitar una TUI abierta.

## Verificación y rendimiento

```bash
cargo test --workspace --all-targets
cargo clippy --workspace --all-targets -- -D warnings
cargo tree -p agent-team-core
cargo build --release
python3 scripts/benchmark_tui.py target/release/agent-team-claude
```

La referencia anterior a cambios pasó 536 tests, con 7 ignorados. Tenía avisos
previos de imports y funciones sin uso; no confundirlos con regresiones.

El benchmark usa PTY 120x40, estado temporal y sincronización desactivada. Abre dos
proveedores simulados sin credenciales ni red y comprueba las sesiones mediante
RPC. Solo mide CPU/RSS del proceso TUI; excluye los proveedores. `--sessions 0`
mide el selector vacío. No modifica configuración del usuario ni permite afirmar
el consumo de una GUI. Detecta si el binario cambió durante la medición.

Última regresión integral: 570 pruebas correctas y 7 ignoradas, más un doctest.
Clippy estricto pasó en todo el workspace.
El servicio real pasó `tests/missions_e2e.py`: los tres coordinadores, turno vacío,
reintento humano, singleton, idempotencia, versión obsoleta y recuperación.

Referencia medida tras extraer el core (2026-10-20), sin cambios de presentación:

| Dato | Resultado |
|---|---|
| Entorno | Linux 6.18.33.2, WSL2 x86_64, glibc 2.44 |
| Escenario | Dos sesiones Claude simuladas, 120x40, movimiento/sync desactivados |
| Duración | 60,001 s |
| CPU TUI | 0,317 % de un núcleo |
| RSS TUI | 7,363 MiB |
| Salida | Código 0 |
| SHA-256 del binario medido | `d5544f57199697459359acce9f2319ff14b52b6152cdcd2e2b1f7695b523d92c` |

Son medidas de esta ejecución, no garantías de rendimiento ni resultados de Slint.

Para escritorio: objetivos de 60 FPS (p95 ≤16,7 ms), respuesta local p95 <50 ms,
CPU media en reposo <1 % de un núcleo y RSS conjunto escritorio+servicio <200 MiB
con dos sesiones inactivas, sin agentes ni plugins incluidos en la medida.
Registrar el coste adicional de plugins por separado.

### Resultado del ejecutable optimizado

Medido el 20 de octubre de 2026 en WSL2, Linux 6.18.33.2, cuatro CPU lógicas,
X11 y dos proveedores simulados. Cada ejecución tuvo 15 s de calentamiento.
Los proveedores están excluidos; interfaz, servicio y, donde se indica,
auxiliares de plugins están incluidos.

SHA-256 del escritorio:
`8628d5112326ae5208e524390d65b73dff2dc150aed3376d6d00bef98a93bc5a`.

| Modo | Duración | CPU de un núcleo | Pico RSS | Metas de reposo |
|---|---:|---:|---:|---|
| GPU D3D12, Intel Iris Xe | 60,202 s | 0,565 % | 213,488 MiB | CPU cumple; RSS supera 200 MiB |
| Software, movimiento reducido | 60,195 s | 0,565 % | 97,324 MiB | CPU y RSS cumplen |
| GPU y dos plugins, incluidos sus auxiliares | 15,032 s | 0,998 % | 245,816 MiB | Medición adicional, sin aplicar metas del caso base |

Los dos auxiliares WASM ocuparon aproximadamente 15,2 y 16,1 MiB. El coste
conjunto adicional observado respecto del caso GPU base fue 32,3 MiB; las
ejecuciones tienen duraciones distintas y no constituyen una garantía universal.

El notifier público de Slint registró 482 cuadros y 72 entradas sintéticas:

| Medida p95 | Resultado | Objetivo |
|---|---:|---|
| Trabajo hasta `AfterRendering` | 8,27 ms | Informativo |
| Intervalo entre cuadros | 20,17 ms | ≤16,7 ms: pendiente |
| Entrada sintética hasta `AfterRendering` | 14,06 ms | <50 ms: cumple |

La medición de entrada termina antes de la presentación física y no incluye el
trayecto del teclado por el sistema operativo ni la finalización de la GPU.
La carga media del sistema durante el caso GPU fue 4,08 sobre cuatro CPU lógicas.
El controlador reportado por la propia ventana fue OpenGL ES 3.0, Microsoft
D3D12 sobre Intel Iris Xe. Una prueba GLX independiente detectó llvmpipe como
selección predeterminada de este entorno; el lanzador de entrega selecciona
D3D12 localmente.

Se conserva el asignador normal del sistema. Los ensayos cortos con ajustes de
glibc, jemalloc y TCMalloc no alcanzaron la meta de RSS y no justificaron añadir
un asignador alternativo al paquete.

Informes reproducibles en `target/desktop-checks/final-gpu-idle.json`,
`final-gpu-render.json`, `final-software-idle.json` y `final-plugins-idle.json`;
el instalador puede incluirlos junto a esta documentación.

### Aceptación que permanece abierta

- RSS <200 MiB y p95 entre cuadros ≤16,7 ms en el modo GPU de este entorno.
- Ejecución Wayland nativa: WSL hace que este backend seleccione X11.
- Composición IME física, uso completo con lector de pantalla y los escenarios
  marcados como implementados, pero todavía sin aceptación manual completa,
  en la matriz.

Estas comprobaciones pendientes impiden declarar el plan aceptado al 100 %,
aunque la aplicación, sus flujos y la instalación local estén implementados.
