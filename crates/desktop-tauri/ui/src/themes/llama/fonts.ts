/**
 * Tipografías de Llama: Rajdhani (chasis), VT323 (pantallas LCD) y DSEG7 Classic (dígitos de siete segmentos).
 * Solo el subconjunto latino y los pesos que usa la piel.
 */
import dseg400 from '@fontsource/dseg7-classic/latin-400.css?inline';
import dseg700 from '@fontsource/dseg7-classic/latin-700.css?inline';
import rajdhani500 from '@fontsource/rajdhani/latin-500.css?inline';
import rajdhani600 from '@fontsource/rajdhani/latin-600.css?inline';
import rajdhani700 from '@fontsource/rajdhani/latin-700.css?inline';
import vt323 from '@fontsource/vt323/latin-400.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [rajdhani500, rajdhani600, rajdhani700, vt323, dseg400, dseg700];
