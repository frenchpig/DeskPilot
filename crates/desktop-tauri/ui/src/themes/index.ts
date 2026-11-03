/**
 * CSS de las pieles. Los `tokens.css` (variables, pequeños) se cargan todos de forma estática: así cambiar
 * de piel nunca deja variables sin definir. El `skin.css` (decoración, 20-40 KB por piel) se carga bajo
 * demanda: solo el de la piel activa, y cada otro la primera vez que se elige. El presupuesto de CSS inicial
 * (`scripts/check-budget.mjs`) no admite 16 pieles completas en la carga.
 *
 * El módulo se auto-gestiona: espera (top-level await) a la piel del anti-destello (`data-skin`, escrita antes
 * del primer pintado) y observa el atributo para cargar la siguiente cuando `prefs` la cambie.
 * Los efectos (`effects.ts`/`effects.css`) los carga el manifiesto de cada piel, no este módulo.
 */
import.meta.glob('./*/tokens.css', { eager: true });

const skins = import.meta.glob<unknown>('./*/skin.css');
const pending = new Map<string, Promise<void>>();

/**
 * Carga (una sola vez) el `skin.css` de una piel. Una piel sin `skin.css` resuelve sin hacer nada.
 * @param id identificador de la piel (nombre de su carpeta).
 * @returns promesa que se cumple cuando la hoja está aplicada; si la carga falla se rechaza y se permite reintentar.
 */
export function loadSkin(id: string): Promise<void> {
  const load = skins[`./${id}/skin.css`];
  if (!load) return Promise.resolve();
  let promise = pending.get(id);
  if (!promise) {
    promise = load().then(
      () => undefined,
      (error: unknown) => {
        pending.delete(id);
        throw error;
      },
    );
    pending.set(id, promise);
  }
  return promise;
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
