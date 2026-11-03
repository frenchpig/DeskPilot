/** Tipografías de Pestaña Amarilla, cargadas junto a su `skin.css` (solo los pesos y estilos que usa la piel). */
import libreFranklin from '@fontsource-variable/libre-franklin/wght.css?inline';
import courier400 from '@fontsource/courier-prime/400.css?inline';
import courier700 from '@fontsource/courier-prime/700.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [libreFranklin, courier400, courier700];
