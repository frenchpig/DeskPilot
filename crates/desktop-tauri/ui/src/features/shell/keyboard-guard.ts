import { BROWSER_RESERVED, type KeyboardEventLike } from '../../lib/keys/dispatch.ts';
import { fromKeyboardEvent } from '../../lib/keys/event.ts';

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/** Hay un diálogo modal abierto (el nativo `<dialog>` con `showModal`): ningún atajo global debe actuar debajo. */
export function modalOpen(doc: Pick<Document, 'querySelector'> = document): boolean {
  return doc.querySelector('dialog[open]') !== null;
}

/**
 * Envuelve el objetivo del teclado global para que, mientras `blocked()` sea verdadero, los atajos de la app no
 * se ejecuten (por ejemplo `Ctrl+C` interrumpiendo al agente desde un diálogo). Los atajos reservados del
 * navegador se siguen cancelando para que WebView2 no recargue ni abra la ayuda.
 *
 * @param target normalmente `window`.
 * @param blocked indica si hay algo modal encima.
 * @returns un objetivo con la misma interfaz mínima.
 */
export function guardKeyboard(target: Target, blocked: () => boolean = modalOpen): Target {
  const wrapped = new Map<EventListenerOrEventListenerObject, EventListener>();
  return {
    addEventListener(type, listener, options) {
      const call = (e: Event): void => {
        if (!blocked()) {
          if (typeof listener === 'function') listener(e);
          else listener?.handleEvent(e);
          return;
        }
        const ev = fromKeyboardEvent(e as unknown as KeyboardEventLike);
        if (ev && BROWSER_RESERVED.some((s) => s.matches(ev))) e.preventDefault();
      };
      wrapped.set(listener as EventListenerOrEventListenerObject, call);
      target.addEventListener(type, call, options);
    },
    removeEventListener(type, listener, options) {
      const call = wrapped.get(listener as EventListenerOrEventListenerObject);
      if (call) target.removeEventListener(type, call, options);
      wrapped.delete(listener as EventListenerOrEventListenerObject);
    },
  };
}
