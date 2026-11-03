/**
 * CSS de las pieles. Los `tokens.css` (variables, pequeños) se cargan todos de forma estática: así cambiar
 * de piel nunca deja variables sin definir. Todo lo demás de una piel vive en memoria SOLO mientras está activa:
 * `skin.css` (decoración, 20-40 KB), `effects.css`, `mascot.css` (movimiento de las partes de sus mascotas; lo inyecta
 * `loadSkin`, `Mascot.svelte` no debe importarlo), las tipografías (`fonts.ts`, lista de CSS `?inline` con sus
 * `@font-face`) y el detalle (`detail.ts`: voz, textos, fondos de contraste; ver `lib/theme/types.ts`).
 *
 * `loadSkin(id)` inyecta esos CSS como `<style data-skin-style="id">` y carga el detalle; `unloadSkin(id)` los quita
 * (con ellos los `@font-face`, así el navegador libera las tipografías) y suelta el detalle. Por eso los CSS por piel
 * se importan con `?inline` y nunca con `import 'x.css'`: un import normal no se puede deshacer.
 *
 * El módulo se auto-gestiona: espera (top-level await) a la piel del anti-destello (`data-skin`, escrita antes
 * del primer pintado) y observa el atributo para cargar la siguiente cuando `prefs` la cambie. Quién descarga la
 * anterior es `prefs` (`activateSkin`), una vez que la nueva ya se ve; el montaje de los efectos sigue siendo del manifiesto.
 */
import { loadDetail, unloadDetail } from '../lib/theme/detail.svelte.ts';

import.meta.glob('./*/tokens.css', { eager: true });

const skinCss = import.meta.glob<string>('./*/skin.css', { query: '?inline', import: 'default' });
const effectsCss = import.meta.glob<string>('./*/effects.css', { query: '?inline', import: 'default' });
const mascotCss = import.meta.glob<string>('./*/mascot.css', { query: '?inline', import: 'default' });
const fonts = import.meta.glob<string[]>('./*/fonts.ts', { import: 'default' });
const pending = new Map<string, Promise<void>>();
const STYLE_ATTR = 'data-skin-style';

/**
 * Importa el CSS (cadenas) que una piel declara.
 * @param id identificador de la piel (nombre de su carpeta).
 * @returns los textos CSS en orden de cascada: tipografías, `skin.css`, `effects.css`, `mascot.css`.
 */
async function cssOf(id: string): Promise<string[]> {
  const [faces, skin, effects, mascot] = await Promise.all([
    fonts[`./${id}/fonts.ts`]?.() ?? [],
    skinCss[`./${id}/skin.css`]?.(),
    effectsCss[`./${id}/effects.css`]?.(),
    mascotCss[`./${id}/mascot.css`]?.(),
  ]);
  return [...faces, skin, effects, mascot].filter((css): css is string => typeof css === 'string' && css !== '');
}

/**
 * Carga (una sola vez) lo que una piel necesita para pintarse: sus estilos como `<style data-skin-style>` y su detalle.
 * Una piel sin nada de eso resuelve sin hacer nada.
 * @param id identificador de la piel (nombre de su carpeta).
 * @returns promesa que se cumple cuando todo está aplicado; si alguna carga falla se rechaza y se permite reintentar.
 */
export function loadSkin(id: string): Promise<void> {
  let promise = pending.get(id);
  if (!promise) {
    const current: Promise<void> = Promise.all([loadDetail(id, true), cssOf(id)]).then(
      ([, sheets]) => {
        // Si la piel se descargó mientras llegaba, no se aplica.
        if (pending.get(id) !== current) return;
        for (const css of sheets) {
          const style = document.createElement('style');
          style.setAttribute(STYLE_ATTR, id);
          style.textContent = css;
          document.head.append(style);
        }
      },
      (error: unknown) => {
        pending.delete(id);
        throw error;
      },
    );
    pending.set(id, current);
    promise = current;
  }
  return promise;
}

/**
 * Descarga una piel: quita sus `<style>` (y con ellos sus `@font-face`), suelta su detalle y olvida la carga para que
 * pueda volver a cargarse. No toca la piel que se muestre en `data-skin`: llámala tras mostrar la siguiente.
 * @param id identificador de la piel (nombre de su carpeta).
 */
export function unloadSkin(id: string): void {
  pending.delete(id);
  unloadDetail(id);
  for (const style of document.head.querySelectorAll(`style[${STYLE_ATTR}="${CSS.escape(id)}"]`)) style.remove();
}

/**
 * Carga la piel actual de la raíz y vigila cambios posteriores de `data-skin`.
 * @param root elemento raíz con el atributo `data-skin`.
 * @returns promesa de la carga inicial; un fallo se informa por consola y no bloquea el arranque.
 */
function bindRoot(root: HTMLElement): Promise<void> {
  const load = (id: string | undefined) =>
    id ? loadSkin(id).catch((error: unknown) => console.error(`No se pudo cargar la piel «${id}»`, error)) : Promise.resolve();
  new MutationObserver(() => void load(root.dataset.skin)).observe(root, { attributes: true, attributeFilter: ['data-skin'] });
  return load(root.dataset.skin);
}

if (typeof document !== 'undefined') await bindRoot(document.documentElement);
