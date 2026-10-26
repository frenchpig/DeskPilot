/** Entradas de adjuntos: archivos elegidos o soltados, rutas del escritorio y la imagen del portapapeles (Alt+V). */
import { palette, rt, sessions } from '../../lib/stores/index.ts';
import { attachments, createUploader } from './attachments.svelte.ts';

/** Lee un `File` como bytes. */
async function bytesOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Adjunta archivos del navegador (selector, arrastrar o pegar) a la sesión activa.
 *
 * @param files archivos.
 * @returns cuántos se añadieron.
 */
export async function attachFiles(files: readonly File[]): Promise<number> {
  const session = sessions.activeId;
  if (!session || files.length === 0) return 0;
  const up = createUploader(rt().ipc);
  let added = 0;
  for (const file of files) {
    if (await attachments.addBytes(up, session, file.name || 'adjunto', await bytesOf(file), file)) added += 1;
  }
  return added;
}

/**
 * Adjunta archivos del disco por su ruta (el escritorio entrega rutas al soltar).
 *
 * @param paths rutas locales (Windows o Linux).
 * @returns cuántos se añadieron.
 */
export async function attachPaths(paths: readonly string[]): Promise<number> {
  const session = sessions.activeId;
  if (!session || paths.length === 0) return 0;
  const up = createUploader(rt().ipc);
  let added = 0;
  for (const path of paths) {
    if (await attachments.addPath(up, session, path)) added += 1;
  }
  return added;
}

/**
 * Adjunta la imagen del portapapeles (Alt+V). Avisa si no hay imagen o no se puede leer.
 *
 * @param clipboard portapapeles (inyectable en pruebas).
 */
export async function pasteClipboardImage(clipboard: Pick<Clipboard, 'read'> | undefined = globalThis.navigator?.clipboard): Promise<boolean> {
  if (!sessions.activeId) return false;
  if (!clipboard?.read) {
    palette.say('Este entorno no permite leer imágenes del portapapeles: arrastra el archivo o usa el clip.');
    return false;
  }
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = await item.getType(type);
      const ext = type.split('/')[1] ?? 'png';
      const file = new File([blob], `portapapeles-${Date.now().toString(36)}.${ext}`, { type });
      return (await attachFiles([file])) > 0;
    }
    palette.say('El portapapeles no tiene ninguna imagen.');
  } catch {
    palette.say('No se pudo leer el portapapeles: concede el permiso o arrastra el archivo.');
  }
  return false;
}

/**
 * Engancha el soltar de archivos al contenedor del chat. En la app de escritorio el sistema entrega rutas
 * (`onDragDropEvent`); en un navegador, objetos `File`.
 *
 * @param target elemento que recibe los archivos.
 * @param setOver avisa si hay algo arrastrado encima (para el recuadro de soltar).
 * @returns función que desengancha todo.
 */
export function installDrop(target: HTMLElement, setOver: (over: boolean) => void): () => void {
  const hasFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
  const over = (e: DragEvent): void => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setOver(true);
  };
  const leave = (e: DragEvent): void => {
    if (e.relatedTarget instanceof Node && target.contains(e.relatedTarget)) return;
    setOver(false);
  };
  const drop = (e: DragEvent): void => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setOver(false);
    void attachFiles([...(e.dataTransfer?.files ?? [])]);
  };
  target.addEventListener('dragover', over);
  target.addEventListener('dragleave', leave);
  target.addEventListener('drop', drop);

  let disposed = false;
  let unlisten: (() => void) | null = null;
  if ('__TAURI_INTERNALS__' in globalThis) {
    void import('@tauri-apps/api/webview').then(async ({ getCurrentWebview }) => {
      const stop = await getCurrentWebview().onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === 'enter' || p.type === 'over') setOver(true);
        else if (p.type === 'leave') setOver(false);
        else if (p.type === 'drop') {
          setOver(false);
          void attachPaths(p.paths);
        }
      });
      if (disposed) stop();
      else unlisten = stop;
    });
  }
  return () => {
    disposed = true;
    unlisten?.();
    target.removeEventListener('dragover', over);
    target.removeEventListener('dragleave', leave);
    target.removeEventListener('drop', drop);
  };
}
