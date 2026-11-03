/** Tipografía de Turbo Azul (IBM Plex Mono, ancho fijo real: la rejilla de caracteres de `skin.css` depende de ello). */
import plex400 from '@fontsource/ibm-plex-mono/latin-400.css?inline';
import plex600 from '@fontsource/ibm-plex-mono/latin-600.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [plex400, plex600];
