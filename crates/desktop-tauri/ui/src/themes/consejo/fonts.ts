/** Tipografías de Consejo (solo los pesos y estilos que usa la piel), cargadas junto a su `skin.css`. */
import plex400 from '@fontsource/ibm-plex-sans-condensed/latin-400.css?inline';
import plex500 from '@fontsource/ibm-plex-sans-condensed/latin-500.css?inline';
import plex600 from '@fontsource/ibm-plex-sans-condensed/latin-600.css?inline';
import plex700 from '@fontsource/ibm-plex-sans-condensed/latin-700.css?inline';
import mono400 from '@fontsource/ibm-plex-mono/latin-400.css?inline';
import mono600 from '@fontsource/ibm-plex-mono/latin-600.css?inline';
import standard400 from '@fontsource/old-standard-tt/latin-400.css?inline';
import standard400i from '@fontsource/old-standard-tt/latin-400-italic.css?inline';
import standard700 from '@fontsource/old-standard-tt/latin-700.css?inline';
import rozha from '@fontsource/rozha-one/latin-400.css?inline';
import fraktur from '@fontsource/unifrakturcook/latin-700.css?inline';
import vt323 from '@fontsource/vt323/latin-400.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [plex400, plex500, plex600, plex700, mono400, mono600, standard400, standard400i, standard700, rozha, fraktur, vt323];
