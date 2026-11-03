/** Tipografías de Goo (Michroma para marca y etiquetas, Figtree para texto, JetBrains Mono para código), cargadas junto a su `skin.css`. */
import michroma from '@fontsource/michroma/400.css?inline';
import figtree from '@fontsource-variable/figtree/wght.css?inline';
import jetbrains from '@fontsource-variable/jetbrains-mono/wght.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [michroma, figtree, jetbrains];
