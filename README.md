# DeskPilot

Una app de escritorio para trabajar con Claude, Codex y Cursor en varios proyectos. Construida con Tauri 2, Svelte 5 y Rust, con una estética de escritorio clásico y cuatro temas: Aero, Glass, CRT y terminal.

## Funciones

- Conversaciones persistentes: búsqueda, cambio de nombre, reapertura y eliminación definitiva de chats detenidos.
- Seguimiento de subagentes: encargos, estados, herramientas, resultados, archivos mencionados y actividad en vivo cuando el proveedor la informa.
- Misiones con equipos, planificación, aprobación, revisión de informes y continuación con indicaciones.
- Mensajes en cola con edición y reordenamiento mientras están pausados.
- Permisos, preguntas interactivas, planes, adjuntos, worktrees y biblioteca de documentación.
- Atajos configurables, preferencias de movimiento y reconexión al servicio.

## Desarrollo

La aplicación de Windows usa WebView2 y conecta con el servicio Rust dentro de WSL. Requiere los proveedores que quieras utilizar instalados y autenticados. Consulta la [guía del escritorio](docs/desktop.md) y las [instrucciones de desarrollo de la interfaz](crates/desktop-tauri/ui/README.md).

```sh
# Desde WSL, en la raíz del repositorio
cargo build --release
cd crates/desktop-tauri/ui
pnpm install --frozen-lockfile
pnpm dev
```

Para abrir la aplicación nativa con recarga en caliente, ejecuta desde la raíz:

```sh
scripts/desktop/dev-windows.sh
```

La vista de navegador usa datos de demostración; las sesiones reales se conectan desde Tauri.

## Verificación

```sh
cargo test --workspace --all-targets
cd crates/desktop-tauri/ui
pnpm check
pnpm test
pnpm build
pnpm budget
```

## Compatibilidad

DeskPilot conserva los nombres técnicos `agent-team-claude`, `agent-team-desktop` y los identificadores de almacenamiento existentes para mantener configuraciones e historiales. El desarrollo de producto se centra en Tauri; la interfaz de terminal permanece como componente heredado.
