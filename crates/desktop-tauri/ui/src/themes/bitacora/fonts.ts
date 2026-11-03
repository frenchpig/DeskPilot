/** Tipografías de la bitácora: máquina de escribir (cuerpo), rótulos retro (mono) y letra a mano (anotaciones). */
import courier400 from '@fontsource/courier-prime/400.css?inline';
import courier400i from '@fontsource/courier-prime/400-italic.css?inline';
import courier700 from '@fontsource/courier-prime/700.css?inline';
import space400 from '@fontsource/space-mono/400.css?inline';
import space700 from '@fontsource/space-mono/700.css?inline';
import caveat from '@fontsource-variable/caveat/wght.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [courier400, courier400i, courier700, space400, space700, caveat];
