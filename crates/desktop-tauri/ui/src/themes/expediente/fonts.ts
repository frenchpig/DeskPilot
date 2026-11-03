/** Tipografías de Expediente, cargadas junto a su `skin.css` (solo los pesos y estilos que usa la piel). */
import playfair from '@fontsource-variable/playfair-display/wght.css?inline';
import playfairItalic from '@fontsource-variable/playfair-display/wght-italic.css?inline';
import newsreader from '@fontsource-variable/newsreader/wght.css?inline';
import newsreaderItalic from '@fontsource-variable/newsreader/wght-italic.css?inline';
import courier400 from '@fontsource/courier-prime/400.css?inline';
import courier700 from '@fontsource/courier-prime/700.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [playfair, playfairItalic, newsreader, newsreaderItalic, courier400, courier700];
