# Producto

<!-- impeccable:product-schema 1 -->

## Platform

web

## Product Purpose

Interfaz de escritorio para conversar con agentes y gestionar sus sesiones por proyecto. La aplicación web se ejecuta también dentro de Tauri.

## Capabilities and Constraints

El modo Mundo convierte el escenario Unix low-poly en navegación entre proyectos y chats. Utiliza las sesiones, mensajes, herramientas y permisos existentes; no simula actividad en uso real. Al elegir un chat acerca la cámara a su torre, muestra la actividad (edición, ejecución) y abre el panel de detalle; el ángulo se cambia arrastrando o con la rueda.

La interfaz clásica se conserva como alternativa de menor coste. El modo Mundo es opcional, mantiene la conversación al alternar y debe liberar sus recursos gráficos al salir. Debe seguir permitiendo navegar si WebGL no está disponible o se reduce el movimiento.

## Brand Commitments

Conservar el mundo Unix low-poly y los personajes que muestran la actividad real de los subagentes.

## Evidence on Hand

Petición del usuario del 2026-11-03: mundo como interfaz completa, incluyendo cambios de proyecto y chat, manteniendo la interfaz actual por rendimiento. La maqueta del navegador usa datos simulados; la aplicación usa los stores compartidos con el servicio.
