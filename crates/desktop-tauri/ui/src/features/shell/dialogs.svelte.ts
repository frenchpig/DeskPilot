/** Diálogos modales del shell (proyectos, carpetas, GitHub, lanzador, análisis, renombrar, cerrar, salir y macros). */

export type DialogId = 'projects' | 'path' | 'github' | 'launcher' | 'analysis' | 'promptgen' | 'rename' | 'close' | 'quit' | 'macro-preview' | 'macro-confirm' | 'macro-editor';

export interface ProjectRef {
  path: string;
  name: string;
}

export interface DialogState {
  id: DialogId;
  props: Record<string, unknown>;
}

/**
 * Pila de diálogos. `open` empieza un flujo; `push` abre uno encima (Esc vuelve al anterior);
 * `close` cierra todo. Solo el de arriba se muestra. Al quedar vacía la pila, el foco vuelve a
 * lo que lo tenía al empezar el flujo.
 */
export class DialogsStore {
  stack = $state.raw<DialogState[]>([]);
  private opener: HTMLElement | null = null;

  get current(): DialogState | null {
    return this.stack.at(-1) ?? null;
  }

  /** Empieza un flujo nuevo sustituyendo lo que hubiera abierto. */
  open(id: DialogId, props: Record<string, unknown> = {}): void {
    if (this.stack.length === 0 && typeof document !== 'undefined') this.opener = document.activeElement as HTMLElement | null;
    this.stack = [{ id, props }];
  }

  /** Abre `id` encima del actual. */
  push(id: DialogId, props: Record<string, unknown> = {}): void {
    this.stack = [...this.stack, { id, props }];
  }

  /** Cierra el de arriba; si no queda ninguno, no hay diálogo. */
  pop(): void {
    this.stack = this.stack.slice(0, -1);
    this.restoreFocus();
  }

  /** Sustituye el de arriba (p. ej. del selector de carpetas al lanzador del proyecto recién añadido). */
  replace(id: DialogId, props: Record<string, unknown> = {}): void {
    this.stack = [...this.stack.slice(0, -1), { id, props }];
  }

  close(): void {
    this.stack = [];
    this.restoreFocus();
  }

  is(id: DialogId): boolean {
    return this.current?.id === id;
  }

  private restoreFocus(): void {
    if (this.stack.length > 0) return;
    const target = this.opener;
    this.opener = null;
    queueMicrotask(() => {
      if (target?.isConnected) target.focus();
    });
  }
}

export const dialogs = new DialogsStore();
