# Cobertura funcional de los prototipos del revamp (2026-11-20)

## Cobertura final tras la fase 3 (2026-11-23)
Las 16 pieles (unix y las 15 de la fase 3) cargan `revamp-ui/contrato.js` y llaman a `ap.skin` al arrancar. Los huecos 1–11 de abajo quedan resueltos en el contrato y cada piel les da su idioma visual.

Verificador (`verificar.mjs <piel>-revamp`, sin `--shots`), corrido en secuencia el 2026-11-23:

| Piel | Errores | faltanEnFuente | noClicables |
|---|---|---|---|
| crt | 0 | — | 3 |
| tui | 0 | — | 2 |
| neo | 0 | — | 9 |
| aero | 0 | — | 8 |
| expediente | 0 | — | 13 (0 con la máquina en reposo) |
| bitacora | 0 | — | 3 |
| manivela | 0 | — | 9 |
| golpe | 0 | — | 1 |
| consejo | 0 | — | 2 |
| goo | 0 | — | 10 |
| guru | 0 | — | 0 |
| llama | 0 | — | 0 |
| pestana | 0 | — | 0 |
| turbo | 0 | — | 0 |
| verbos | 0 | — | 0 |
| unix | 0 | — | 7 |

- **`noClicables`:** son timeouts de clic de 400 ms. La tanda corrió con carga ~9,7 porque había un agente activo. Expediente repetido en reposo dio 0, y los agentes vieron 0 en cada piel con carga baja, así que se consideran falsos positivos de carga.
- **`faltanEnDom`:** en todas son los mismos 11 IDs, que requieren más de un clic: BT-06, CO-06, CO-10, CT-29, CT-31, EQ-05, EQ-07, MI-23, MI-24, PA-21 y PA-22.
- **No verificado en ninguna piel:** el movimiento real, que bajo webdriver corre en `calm()` (arranque, Ship it animado, escenas three.js/WebGL a fps reales), el sonido, el modo estrecho por debajo de 1000 px y los atajos que reserva el navegador.
- **Detalles menores pendientes:**
  - Bitácora a 1000 px: el «…» del chat baja de línea y la barra de estado recorta.
  - Llama a 1000 px: el globo de la mascota tapa el composer.
  - Turbo: el chip de proyectos en el árbol queda truncado.
- **Integración en la app real** (`crates/desktop-tauri/ui`): pendiente.

## Análisis inicial (2026-11-20)

Referencia: `reviews/inventario-funcional-ui.md` (306 funciones). Alcance: `prototypes/revamp-ui` (wireframe) y las 16 pieles `prototypes/*-revamp`.

## Conclusión
Ninguna piel cubre todo el sistema. Las 16 pieles derivan del wireframe de fase 1 (solo distribución del chat) y heredan sus mismos huecos: la cobertura es casi idéntica entre pieles, así que el problema es del contrato (wireframe), no de cada piel.

Cobertura estimada por piel: ~25–30 % (chat, árbol, inspector, terminal, Ship it, paleta mínima, apariencia).

## Cubierto en todas
Rail de 5 vistas + paleta + ajustes; árbol con «Te esperan», proyectos, misiones; cabecera con contexto, modelo, modo; recientes; transcript con herramientas y swarm; tarjeta de permiso (Permitir/Denegar básicos); hoja de preguntas (parcial); composer con adjuntar; terminal plegable; inspector Ahora/Trabajo/Registro; Ship it propio de cada piel; menú de apariencia; ancho 1000.

## Huecos comunes (todas las pieles)
1. **Vistas vacías**: Conversaciones, Misiones, Uso y Biblioteca son un stub «vista en fase siguiente» (`unix.js:160-167` y equivalentes). Faltan MI (40), EQ (9), BI (14), CV (6), US (2) = 71 funciones.
2. **Ajustes, Permisos, Instalación, Análisis**: sin vista ni diálogo (AJ 10, PE 7, AR 7, AN 9).
3. **Diálogos de shell**: lanzador de sesión (agente, opciones, retomar), selector de proyectos, añadir carpeta, clonar GitHub, renombrar, cierre en 4 niveles, salir (DI 27). «+ Nueva» y «Abrir proyecto…» no abren nada real.
4. **Tarjetas del chat**: no hay aprobación de plan (CT-21..25); permiso sin «en esta sesión», «siempre aquí», «con motivo», «ejecutar yo»; sin diálogo de motivo.
5. **Acciones de sesión**: interrumpir / reiniciar y retomar como estados reales, compactar, exportar, buscar (Ctrl F), modo selección (F9), copiar mensaje, disposición Marcos/Zen/Original.
6. **Cola**: sin tira de cola (encolar, pausar, reordenar, editar, descartar); solo Llama la insinúa.
7. **Composer**: sin autocompletado `/` y `@` ni comandos locales; sin pegar/arrastrar ni chips quitables.
8. **Worktrees**: caja sin diálogo de limpieza (PA-08/23).
9. **Avisos y conexión**: sin banner de conexión ni toasts con Deshacer.
10. **Atajos divergentes**: las pieles usan Ctrl N, 1–5, Ctrl ` en vez del mapa real (F2, Alt+M, F1, F8, F10, Alt+P, Ctrl+W, F12…).
11. **Mundo**: cada piel tiene su vista 3D/alternativa en el centro, pero sin los controles de MU (volver a ligero, cámara, full/freecam, ocultar chat).

## Recomendación
Cerrar primero el contrato en `revamp-ui` (wireframe neutro con todas las vistas, diálogos y tarjetas), y después portarlo piel por piel en el orden del selector, empezando por unix, con el idioma visual de cada una.
