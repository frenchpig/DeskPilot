/**
 * Tipografías de «golpe»: Anton (rótulos), Archivo (texto), JetBrains Mono (código) y las cinco de las letras de nota de
 * rescate. Solo los pesos y subconjuntos latinos que se usan.
 */
import anton from '@fontsource/anton/latin-400.css?inline';
import abril from '@fontsource/abril-fatface/latin-400.css?inline';
import elite from '@fontsource/special-elite/latin-400.css?inline';
import bungee from '@fontsource/bungee/latin-400.css?inline';
import rubik from '@fontsource/rubik-mono-one/latin-400.css?inline';
import playfairItalic from '@fontsource-variable/playfair-display/wght-italic.css?inline';
import archivo from '@fontsource-variable/archivo/wght.css?inline';
import jetbrains from '@fontsource-variable/jetbrains-mono/wght.css?inline';

/** CSS con los `@font-face`; `loadSkin` los inyecta y `unloadSkin` los quita. */
export default [anton, abril, elite, bungee, rubik, playfairItalic, archivo, jetbrains];
