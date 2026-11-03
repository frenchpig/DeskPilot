/** Tipografías de «unix»: Archivo (interfaz, grotesca tipo Helvetica) e IBM Plex Mono (consola), solo latino. */
import archivo from '@fontsource-variable/archivo/wght.css?inline';
import plex400 from '@fontsource/ibm-plex-mono/latin-400.css?inline';
import plex600 from '@fontsource/ibm-plex-mono/latin-600.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [archivo, plex400, plex600];
