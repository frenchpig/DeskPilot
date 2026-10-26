# Plugins de escritorio

Un paquete local contiene `plugin.json`, un componente visual Slint y un
componente WebAssembly. El contrato estable está en
`crates/plugin-api/wit/plugin.wit`; `crates/plugin-sdk` genera las funciones Rust.

Para construir los dos ejemplos:

```sh
rustup target add wasm32-unknown-unknown
bash scripts/build_plugins.sh
cargo build -p agent-team-plugin-host
```

En Apariencia, indica la carpeta `plugins/examples/animated-metrics` o
`plugins/examples/send-message`. La instalación deja el paquete deshabilitado.
Revisa las capacidades y confirma la confianza en su código visual para
habilitarlo. Reinicia la ventana para recomponer los componentes Slint.

La lógica WASM se ejecuta en `agent-team-plugin-host`, un proceso separado que
arranca cuando el plugin recibe su primer evento. No se enlaza WASI. Los imports
disponibles son almacenamiento privado y solicitud de acciones. `read_session`
permite recibir el resumen, revisión, modelo, modos y métricas de contexto de la
sesión. El evento no incluye el historial ni adjuntos, por lo que su tamaño no
crece con la conversación. `send_message` permite proponer un
mensaje solo como resultado de una acción explícita de la persona. El destino
lo decide la ventana, nunca el plugin.

Los límites predeterminados son 64 MiB de memoria, 1 MiB por mensaje, 1 MiB de
almacenamiento y 100 ms por callback. Hay combustible, interrupción por época y
un supervisor externo. Un trap deshabilita esa instancia; no se reintenta.
Las propuestas de acción no pueden aprobar permisos, modificar configuración ni
lanzar procesos.

**Slint es código visual de confianza.** Su compilador no es un sandbox de
seguridad. La declaración de recursos y el cargador de imports reducen errores
de empaquetado, pero no convierten el código visual en contenido no confiable.
`--safe-mode` arranca sin cargar componentes ni procesos de plugins.

Para actualizar, desactiva el plugin e instala la carpeta de la nueva versión.
Se conserva la versión anterior en una carpeta oculta. Desactivar revoca las
acciones de inmediato; reiniciar retira el componente visual. Retirar el paquete
conserva una copia oculta y su almacenamiento privado para recuperación.
