---
title: Plan completo del escritorio Rust
description: Implementación, paridad visual y funcional, validación y entrega de la nueva aplicación
order: 81
updated: 2026-10-20
---

# Plan completo del escritorio Rust

## Objetivo y criterio de finalización

Completar la versión de escritorio en Rust/Slint conservando la apariencia,
organización y funciones de la aplicación actual, con renderizado GPU,
personalización y animaciones fluidas. La TUI sigue disponible y comparte las
sesiones mediante el servicio. Linux es la primera plataforma de entrega.

**Corrección del usuario, 2026-10-20:** la versión instalada se ve demasiado
distinta de la aplicación actual. Conservar su identidad visual es un requisito
de aceptación, no una mejora opcional posterior. La nueva interfaz no se
considera terminada por tener botones equivalentes o pasar pruebas funcionales.
Las animaciones y los estilos personalizables se construyen sobre esa referencia.

Este documento es el plan de ejecución completo. Las casillas pendientes no
implican que todo deba reimplementarse: primero se conserva y verifica lo existente.
Una fase solo se cierra con evidencia de sus criterios de salida. La aceptación
visual del usuario no se presupone por el paso de tiempo ni por una captura propia.

## Estado de partida y ubicación del trabajo

La implementación está en el worktree hermano
`../agent-team-claude-wt-desktop-parity`, rama `feat/desktop-parity`, base
`4006c87`. Sus cambios aún no están integrados en el repositorio principal.
Las rutas de código y pruebas de este plan se refieren a ese worktree; la TUI
actual del repositorio principal es la referencia que se debe capturar de nuevo.
No reemplazar cambios ajenos ni asumir que la base antigua sigue siendo idéntica
a la aplicación actual.

El informe técnico existente está en
`../agent-team-claude-wt-desktop-parity/docs/desktop-parity.md` desde la raíz
del repositorio. Contiene la matriz P01–L01 y la evidencia funcional anterior.
Este plan incorpora la corrección visual posterior y prevalece sobre cualquier
lectura de ese informe que sugiera aceptación visual completa.

| Área | Estado al redactar el plan | Trabajo restante |
|---|---|---|
| Núcleo, IPC y servicio compartido | Implementados y probados | Conservar contratos; revisar diferencias con la TUI actual |
| Funciones del escritorio | Implementadas; pruebas automatizadas existentes | Cerrar escenarios manuales y diferencias detectadas |
| Apariencia | Temas y editor implementados | Reproducir la referencia actual y obtener aceptación visual |
| Plugins | SDK, aislamiento y ejemplos probados | Validar integración con la presentación definitiva |
| Instalación | Instalada y abierta desde su lanzador | Actualizar con la versión final y repetir aceptación de entrega |
| Rendimiento | CPU cumple; GPU incumple dos metas | Reducir RSS y mejorar intervalo p95 entre cuadros |
| Plataforma y accesibilidad | X11 y AT-SPI parcial probados | Wayland nativo, IME físico y recorrido completo con lector |

La regresión anterior registró 570 pruebas correctas y 7 ignoradas, además de
pruebas GUI y E2E. Es evidencia histórica de esa versión, no de cambios futuros.

Instalación de prueba: `~/.local/opt/agent-team-desktop`, menú **Agent Team
Desktop**. Lanzadores: `bin/agent-team-desktop` y `bin/agent-team-desktop-tui`.
El servicio nuevo usa `~/.local/state/agent-team-claude/desktop-preview-service`
y los clientes `~/.local/state/agent-team-desktop`.

## Restricciones de implementación

- Mantener el servicio habitual y sus misiones activas; no reiniciarlo para probar
  cambios de protocolo. Usar la instalación y el servicio independientes.
- Mantener Slint 1.18.1 como base actual. Cambiar de toolkit exige primero evidencia
  de una limitación que impida cumplir el objetivo; no reiniciar la aplicación desde cero.
- El servicio posee procesos, historial, cola, permisos y estado compartido.
  Cerrar una ventana no finaliza agentes. Borrador, foco, selección y scroll son locales.
- No reenviar automáticamente mensajes ni aprobaciones de resultado incierto.
  Mantener deduplicación durable, revisión de estado y recuperación explícita.
- Conservar capacidades y diferencias reales de Claude, Codex y Cursor. No
  inventar cuotas, contextos ni porcentajes cuando falte información del proveedor.
- Conservar proyectos, configuración, comentarios, historial y respaldos de migración.
  No copiar ni restaurar automáticamente sesiones antiguas en la instalación paralela.
- Usar fixtures sin credenciales para pruebas y capturas. El texto visible de las
  capturas de referencia debe ser equivalente entre ambas interfaces.
- No publicar, desplegar ni fusionar la rama por el hecho de terminar las pruebas.
  La entrega local y la integración son pasos distintos.

## Arquitectura y responsabilidades

| Componente | Responsabilidad y archivos de referencia |
|---|---|
| Núcleo | `crates/core`: modelos, parsers y lógica reutilizable sin Slint/Ratatui/Crossterm |
| Protocolo y cliente | `crates/protocol`, `crates/client`: DTO, capacidades, revisiones, cursores, límites, timeouts y errores |
| Servicio | `src/service.rs`, `src/shared_sessions.rs`, `src/session_queue.rs`, `src/session_archive.rs`: única autoridad del estado persistente |
| Escritorio | `crates/desktop/ui/main.slint`, `composer.slint`, `types.slint`: presentación; `src/window.rs` y módulos de flujo: adaptación y acciones |
| Referencia TUI | `src/ui`, `src/app.rs`, `src/app/modals.rs`, `src/settings`: comportamiento y presentación actuales |
| Plataforma | `crates/platform` y `crates/desktop/src/platform.rs`: integración nativa y fallos recuperables |
| Extensiones | `crates/plugin-api`, `plugin-sdk`, `plugin-host` y `plugins`: contratos, capacidades y ejecución auxiliar |
| Entrega | `scripts/install_desktop.py`, `tests/desktop_install.py`: instalación paralela, respaldos y artefactos verificables |

Separar widgets reutilizables por responsabilidad cuando reduzca duplicación real.
No duplicar reglas de negocio dentro de los callbacks de la interfaz ni reemplazar
datos reales por valores de demostración para conseguir una captura.

## Orden de ejecución

Todas las fases siguientes están pendientes de cierre para la versión final.
La implementación previa es el punto de partida, no una aceptación de estas fases.

```plan
- [ ] 1. Fijar la referencia actual y actualizar el inventario de diferencias
- [ ] 2. Reproducir la estructura y los estilos de la interfaz actual
- [ ] 3. Completar la paridad visual de todas las vistas y estados
- [ ] 4. Cerrar la paridad funcional y la convivencia entre clientes
- [ ] 5. Integrar personalización, animaciones y plugins sobre la apariencia fiel
- [ ] 6. Cumplir las metas de rendimiento con mediciones reproducibles
- [ ] 7. Completar accesibilidad y validación nativa de plataforma
- [ ] 8. Verificar regresiones, actualizar la instalación y cerrar la entrega
```

### 1. Referencia e inventario

- [ ] Registrar revisión de la TUI actual y del escritorio, tema, fuente, tamaño,
  escala, backend gráfico y estado de datos de cada captura.
- [ ] Capturar inicio vacío, proyectos y pestañas, chat corto y largo, streaming,
  composer multilínea, panel lateral, permisos, preguntas, planes, configuración,
  equipos y misiones. Incluir estados de carga, error, desconexión y contenido vacío.
- [ ] Inventariar los seis temas y los controles reales: ubicación, tamaño relativo,
  jerarquía, etiquetas, colores, bordes, espaciado, foco, estados y atajos.
- [ ] Comparar los cambios posteriores a `4006c87`, especialmente misiones, paneles
  y configuración; incorporar funcionalidades nuevas al inventario de paridad.
- [ ] Registrar diferencias con ID, vista, referencia, implementación afectada,
  prioridad, prueba y evidencia de cierre. P0: datos/acciones incorrectas;
  P1: función ausente o diferencia visual estructural; P2: acabado visual menor.

**Salida:** catálogo de referencia y diferencias completo. Si una vista no existe
en la TUI, documentar cómo se adapta a su lenguaje visual. No inventar un nuevo
dashboard como sustituto del diseño existente.

### 2. Estructura y estilos base

- [ ] Ajustar el marco principal: cabecera, proyectos/pestañas, conversación,
  panel lateral, composer y barra de estado, con el orden y densidad de la referencia.
- [ ] Centralizar colores semánticos, tipografía, tamaños, espaciados, bordes,
  selección, foco y estados; derivar los seis temas de los valores actuales.
- [ ] Ajustar proporciones y comportamiento al redimensionar; mantener visibles
  acciones principales y evitar recortes a escalas 100 %, 150 % y 200 %.
- [ ] Reproducir botones, campos, listas, pestañas, diálogos y paneles con estados
  normal, hover, foco, pulsado, seleccionado, deshabilitado y error.
- [ ] Preparar comparativas emparejadas de la vista principal en vacío, con una
  conversación y con misión activa; corregir primero las diferencias estructurales.

**Salida:** estructura reconocible y fiel a la TUI, con comparativas revisables.
No exigir igualdad de píxeles entre celdas de terminal y widgets nativos: se
conservan jerarquía, distribución, proporciones, densidad e identidad.

### 3. Todas las vistas y estados

- [ ] Proyectos y sesiones: árbol, agrupación, selección, actividad, nombres largos,
  menú contextual y diferencias entre ocultar, desconectar y finalizar.
- [ ] Conversación: autor, herramientas, estados, Markdown parcial, código, tablas,
  enlaces, errores, búsqueda, copia, historial paginado y exportación.
- [ ] Composer: multilínea, adjuntos, autocompletado `/` y `@`, cola, historial,
  borrador por sesión, contador de contexto y acciones disponibles por proveedor.
- [ ] Permisos, preguntas y planes: mensajes completos, selección, motivos,
  cancelación, petición retirada y revisión obsoleta; sin acciones ambiguas.
- [ ] Paneles: header, plan, team, worktrees, diff, code, origin, asked, said,
  flows, swarm, activity, recap y log; conservar contenido y prioridad visual.
- [ ] Misiones: vista principal y árbol, equipo, planificación, aprobación,
  dependencias, carriles, detalle, artefactos, eventos y recuperación.
- [ ] Configuración, documentación F1, integraciones y gestores de apariencia/plugins:
  navegación, búsqueda, validación, guardar/cancelar/restaurar y errores.
- [ ] Revisar cada vista en los seis temas; resolver defectos de contraste,
  truncamiento, desbordamiento, scroll y pérdida de foco.

**Salida:** ninguna vista del inventario sin correspondencia, con capturas de
estados normales y excepcionales. Solicitar revisión visual del conjunto concreto;
registrar correcciones del usuario y dejar pendientes las que no estén resueltas.

### 4. Paridad funcional y estado compartido

- [ ] Reconciliar todos los escenarios P01–L01 del informe existente con el nuevo
  inventario. Cada fila debe distinguir implementación, prueba y aceptación manual.
- [ ] Probar Claude, Codex y Cursor: crear, retomar, alternar, renombrar, interrumpir,
  finalizar; modelo, razonamiento, permisos y compactación según capacidades reales.
- [ ] Verificar dos clientes simultáneos, respuesta única a permisos/preguntas,
  conflictos de revisión, pérdida de conexión, snapshot y reinicio del servicio.
- [ ] Verificar cola FIFO, pausa, reanudación, descarte, adjuntos, deduplicación y
  recuperación de operaciones inciertas sin reenvío automático.
- [ ] Verificar 10.000 entradas, paginación, selección/copia, búsqueda, exportación
  completa, cambio de sesión y posición de lectura sin saltos ni pérdida de borrador.
- [ ] Completar los flujos de planes, preguntas y misiones: crear/editar equipo,
  planificar, aprobar, pedir cambios, pausar, continuar, cancelar, reintentar y resolver.
- [ ] Verificar configuración con revisión y comentarios, catálogos, proyectos,
  documentación e integraciones; CLI/MCP operativos sin TUI abierta.
- [ ] Probar entradas vacías/inválidas, caminos inexistentes, capacidades ausentes,
  errores del proveedor y recuperación con mensajes comprensibles.

**Salida:** todos los escenarios soportados conservan el comportamiento esperado.
Las excepciones de cada proveedor se documentan y se muestran en la UI; una
prueba del servicio no sustituye la prueba del control gráfico correspondiente.

### 5. Personalización, animaciones y extensiones

- [ ] Mantener un aspecto inicial fiel a la referencia y una restauración fiable.
  Verificar previsualización, guardar/cancelar e importación/exportación de temas.
- [ ] Aplicar transiciones de 120–200 ms donde expliquen cambios de estado, con
  velocidad configurable y movimiento reducido; evitar animaciones decorativas en reposo.
- [ ] Mantener estable la lectura y el foco durante streaming, carga de historial,
  apertura de paneles, cambios de tema y cambios de sesión.
- [ ] Comprobar modo software y `--no-motion` sin pérdida de funciones.
- [ ] Adaptar componentes visuales de plugins al sistema de estilos y dimensiones
  del escritorio; conservar lógica WASM aislada y capacidades explícitas.
- [ ] Verificar instalar, actualizar con respaldo, habilitar, revocar, desactivar y
  eliminar; cuotas, almacenamiento privado, fallo del auxiliar y modo seguro.
- [ ] Comprobar los dos ejemplos con acciones reales y registrar su coste separado.

**Salida:** personalización persistente sin romper la apariencia por defecto;
movimiento desactivable y plugins sin acceso fuera de las capacidades concedidas.

### 6. Rendimiento

| Métrica | Medición anterior | Meta de aceptación |
|---|---|---|
| CPU en reposo, GUI + servicio | 0,565 % de un núcleo | <1 % |
| RSS en reposo, GPU D3D12 | 213,488 MiB | <200 MiB |
| RSS en reposo, software | 97,324 MiB | <200 MiB |
| Intervalo entre cuadros p95, GPU | 20,17 ms | ≤16,7 ms |
| Entrada sintética → AfterRendering p95 | 14,06 ms | <50 ms dentro de ese alcance |

- [ ] Medir el ejecutable optimizado con SHA, entorno/controlador identificados,
  dos sesiones simuladas inactivas, sin proveedores ni plugins en el total base,
  15 s de calentamiento y al menos 60 s de observación para reposo.
- [ ] Perfilar memoria y trabajo por cuadro; priorizar modelos duplicados, cachés,
  estructuras retenidas, construcción de componentes y redibujado innecesario.
  Mantener virtualización y límites de caché sin eliminar historial persistido.
- [ ] Medir cada cambio de optimización contra la misma carga; no reducir calidad,
  funciones o cantidad de datos para presentar una mejora artificial.
- [ ] Medir streaming, scroll, cambio de sesión, apertura de paneles y animaciones;
  distinguir tiempo de envío de render, intervalo entre cuadros y presentación real.
- [ ] Registrar carga del sistema, duración, muestras y percentiles. Medir plugins
  y auxiliares aparte. Repetir solo ante cambios o resultados inconsistentes.
- [ ] Cumplir ambas metas GPU pendientes o documentar una limitación concreta y
  presentar una propuesta de ajuste al usuario; no relajar metas unilateralmente.

**Salida:** informes ligados al binario final. El dato hasta `AfterRendering` no
demuestra latencia del teclado físico ni finalización GPU ni presentación en pantalla.
El buen resultado del modo software no cierra las metas incumplidas de GPU.

### 7. Accesibilidad y plataforma

- [ ] Probar X11 y una sesión Wayland nativa; confirmar el backend realmente usado.
  La presencia de `WAYLAND_DISPLAY` en WSL no constituye evidencia de Wayland.
- [ ] Validar escalas 100/150/200 %, redimensionado, portapapeles, arrastre de
  archivos, apertura de enlaces y errores de integración recuperables.
- [ ] Probar composición IME con teclado real: preedición, confirmación,
  cancelación, Unicode y cursor, sin envíos accidentales ni pérdida de texto.
- [ ] Recorrer las vistas con teclado y lector de pantalla: orden de foco,
  etiquetas, roles, estados, diálogos, errores, acciones y retorno de foco.
- [ ] Comprobar contraste en todos los temas, foco visible, movimiento reducido
  y que la información no dependa exclusivamente del color o la animación.

**Salida:** evidencia con entorno, pasos y resultado de cada recorrido. AT-SPI
automatizado es una parte de la validación, no aceptación humana completa.
Si falta un entorno, registrar la prueba como pendiente y preparar pasos reproducibles.

### 8. Regresión, instalación y entrega

- [ ] Ejecutar las pruebas proporcionales durante los cambios y la regresión final
  del workspace; investigar las 7 ignoradas y documentar su motivo vigente.
- [ ] Ejecutar E2E de sesiones, misiones y plugins, y pruebas GUI de interacción,
  historial, preguntas, misiones, plugins, accesibilidad y arranque seguro.
- [ ] Compilar juntos los tres ejecutables en release; asociar capturas e informes
  a esa revisión y SHA. Evitar presentar resultados de binarios distintos como uno.
- [ ] Actualizar la instalación paralela con respaldos y verificar menú, ambos
  lanzadores, documentación, permisos y conservación de proyectos/configuración.
- [ ] Abrir desde el lanzador instalado; comprobar versión, capacidades del servicio
  nuevo y que el servicio habitual sigue intacto. Verificar recuperación del respaldo.
- [ ] Revisar el conjunto visual con el usuario y resolver diferencias pendientes.
  Preparar el diff de integración sin incluir cambios ajenos ni fusionar automáticamente.
- [ ] Actualizar matriz de paridad, documentación de uso/desarrollo y este checklist
  con evidencia final, excepciones aceptadas y cualquier bloqueo real.

**Salida:** instalación utilizable, regresión aprobada, paridad visual aceptada,
metas cumplidas y ninguna incidencia P0/P1 abierta. No declarar finalización
completa con pruebas manuales obligatorias o metas todavía pendientes.

## Verificación y artefactos

Ejecutar desde el worktree de escritorio. La herramienta del sistema evita mezclar
toolchains; `-j1` limita presión de memoria durante la compilación de este entorno.

```sh
cargo test --workspace --all-targets -j1
/usr/bin/cargo-clippy clippy --workspace --all-targets -j1 -- -D warnings
cargo build --release -j1 -p agent-team-claude -p agent-team-desktop -p agent-team-plugin-host
python3 tests/sessions_e2e.py target/release/agent-team-claude
python3 tests/missions_e2e.py target/release/agent-team-claude
python3 tests/plugins_e2e.py
python3 tests/desktop_interactions.py
python3 tests/desktop_history.py
python3 tests/desktop_questions.py
python3 tests/desktop_missions.py
python3 tests/desktop_plugins.py
python3 tests/desktop_accessibility.py
python3 tests/desktop_smoke.py --backend x11 --software
python3 tests/desktop_smoke.py --backend x11 --software --plugins --corrupt-plugin --safe-mode
python3 tests/desktop_install.py --bin-dir target/release
git diff --check
```

Antes de cada campaña, comprobar los argumentos y la selección de binario de los
scripts: algunos usan debug por defecto. Registrar el binario realmente probado;
compilar release no convierte automáticamente todas las pruebas GUI en pruebas release.
Para rendimiento usar `tests/benchmark_desktop.py` y el modo de métricas del escritorio,
con los parámetros vigentes documentados en el informe de paridad.

Guardar resultados locales en `target/desktop-checks/`, separados por revisión y
escenario. La documentación debe referenciar capturas comparativas, informes JSON,
matriz de escenarios y pasos manuales; no versionar builds, secretos ni logs completos.

Para cada escenario registrar: ID, requisito, proveedor/tema/backend/escala,
precondiciones, pasos, resultado esperado, resultado observado, revisión/SHA,
evidencia y estado. Estados permitidos: pendiente, implementado, verificado,
aceptado o bloqueado con causa. No convertir «implementado» en «aceptado» sin evidencia.

## Próximo paso concreto

Comenzar por la fase 1: capturar la aplicación actual y la instalada con los mismos
datos y elaborar la lista de diferencias visuales. Después corregir el marco
principal de la fase 2 antes de ampliar estilos o animaciones. El pedido de escribir
este plan no ejecuta ni da por cerradas esas tareas.
