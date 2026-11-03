# Prototipos de temas

Maqueta estática (HTML/CSS/JS, sin build) de la app de escritorio para diseñar pieles antes de portarlas a
`crates/desktop-tauri/ui/src/themes/<id>/`. Ver una piel: `cd prototypes/temas && python3 -m http.server 8000` y abrir
`http://localhost:8000/`. No funciona con `file://` (la mascota se carga con `fetch`).

## Estructura

```
_base/shell.css   estructura neutra + defaults de tokens (capas: reset, tokens, components, skin)
_base/shell.js    monta árbol, pestañas, chat, panel de agentes, barra de estado y la barra de control
_ejemplo/         piel neutra de referencia (no es un tema); copiar para empezar
<id>/             index.html · tokens.css · skin.css · mascot.svg · voice.js
```

## Contrato de una piel `<id>/`

- `index.html`: copiar el de `_ejemplo`. `<html data-skin="<id>">`; carga `../_base/shell.css`, `tokens.css`, `skin.css`,
  luego `voice.js` y `../_base/shell.js` (en ese orden).
- `tokens.css`: solo variables, en `@layer tokens`, bajo `:root[data-skin='<id>']`. Los nombres son los de
  `themes/glass/tokens.css` (`--bg`, `--surface-*`, `--fg*`, `--accent*`, `--r-*`, `--pane-*`, `--btn-*`, `--sel-row-*`, …).
  Lo que no se define cae al default neutro de `shell.css`. Extra de la maqueta: `--mascot-md|sm|xs` (tamaños de la figura).
- `skin.css`: personalidad, en `@layer skin`, con selectores `:root[data-skin='<id>'] .clase`. Las clases son las de la app
  real (`.pane`, `.tree__brand`, `.navbtn`, `.sess`, `.tab`, `.msg`, `.tool`, `.card`, `.composer__box`, `.status__mark`, `.sbar`…),
  para que el port a Svelte sea copiar el bloque.
- `voice.js`: `window.TEMA_VOICE = { brand, prompt, assistant, user, live, idle, waiting }`. Es `ThemeManifest.voice`;
  `waiting` es el séptimo texto libre (estado «espera»).
- `mascot.svg`: SVG sin `id` ni `<script>`, `viewBox` cuadrado. Se inyecta inline (con clase `.mascot`) en tres ranuras: `md`
  al pie del árbol, `sm` en la cabecera del panel, `xs` junto al último mensaje. Marcar partes con `data-part="..."` y animarlas
  desde `skin.css`; usar `currentColor` o variables CSS (`var(--accent)`) para heredar color.

## Estado expuesto en `<html>` (lo que anima cada piel)

| Atributo | Valores |
|---|---|
| `data-mood` | `idle` · `running` · `waiting` · `ok` · `error` (`MascotState`, sin `killed`) |
| `data-subagents` | `0`–`8` (también se ve como `×N` en la pestaña activa) |
| `class="reduced-motion"` y `data-motion` | `none` o `full`; `--ms` pasa a `0`. Respeta `prefers-reduced-motion` al cargar |

La barra flotante (abajo a la derecha) cambia mood, subagentes y movimiento; también por URL: `?mood=waiting&n=3&rm=1`.
Con movimiento reducido todas las animaciones se anulan; cada piel debe seguir legible sin ellas (no depender del movimiento para
distinguir estados).

## Notas

- Animar solo `transform` y `opacity` (regla del proyecto). `d: path()` en CSS solo funciona en Chromium (WebView2).
- Las sesiones y textos de la maqueta son fijos; cambiarlos es tocar `_base/shell.js`, no una piel.
