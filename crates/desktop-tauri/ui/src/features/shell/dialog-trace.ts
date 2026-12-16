/**
 * Traza de diagnóstico de los diálogos modales. Solo se instala si existe el archivo marcador `debug-dialogs`
 * en el directorio de datos locales (ver `diag_dialogs_enabled`); sin él no engancha nada ni escribe nada.
 * Registra en `desktop.log` cada evento de `<dialog>`, cada cambio de la pila y quién lo provocó.
 */
import type { IpcClient } from '../../lib/ipc/client.ts';
import type { DialogsStore } from './dialogs.svelte.ts';

const FLUSH_MS = 200;
const MAX_PENDING = 500;
const STACK_FRAMES = 10;
const STACK_SKIP = 2;
const DIALOG_METHODS = ['open', 'push', 'pop', 'replace', 'close'] as const;
const POINTER_EVENTS = ['click', 'pointerdown', 'pointerup'] as const;
const DIALOG_EVENTS = ['cancel', 'close'] as const;

/** Descripción corta de un destino de evento: `etiqueta.clase1.clase2[dialog=nombre]`. */
export function describeTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) return String(target);
  const raw = target.getAttribute('class') ?? '';
  const classes = raw.split(/\s+/).filter(Boolean).slice(0, 3).join('.');
  const name = target.getAttribute('data-dialog');
  return `${target.tagName.toLowerCase()}${classes ? `.${classes}` : ''}${name ? `[dialog=${name}]` : ''}`;
}

/** Pila de llamadas actual en una línea (sin los marcos del propio rastreador). */
export function shortStack(): string {
  const frames = (new Error().stack ?? '').split('\n').slice(STACK_SKIP, STACK_SKIP + STACK_FRAMES);
  return frames.map((line) => line.trim().replace(/^at /, '')).join(' | ');
}

/** Acumula líneas y las manda juntas a `send` cada `FLUSH_MS`; un fallo de envío se descarta sin molestar. */
export class DialogTrace {
  private pending: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly send: (lines: string[]) => Promise<unknown>,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  /** Anota un evento con la marca de tiempo (ms desde el arranque de la página). */
  note(kind: string, detail = ''): void {
    if (this.pending.length >= MAX_PENDING) this.pending.shift();
    this.pending.push(`dlg t=${Math.round(this.clock())} ${kind}${detail ? ` ${detail}` : ''}`);
    this.timer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  /** Manda ya lo acumulado. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const lines = this.pending.splice(0);
    if (lines.length === 0) return;
    try {
      await this.send(lines);
    } catch {
      // el diagnóstico nunca debe afectar a la interfaz
    }
  }
}

/** Lo que la traza necesita del entorno. */
export interface TraceEnv {
  win: Window;
  doc: Document;
  /** Nombre de la piel activa. */
  skin: () => string;
}

type AnyFn = (...args: unknown[]) => unknown;

/**
 * Engancha la traza: eventos de `<dialog>` y de puntero/teclado en captura, `showModal`/`close` del elemento,
 * los métodos de la pila de diálogos y el foco/tamaño de la ventana. Anota también el entorno al arrancar.
 *
 * @returns función que lo deshace todo (para pruebas).
 */
export function attachDialogTrace(trace: DialogTrace, env: TraceEnv, dialogs: DialogsStore): () => void {
  const { win, doc } = env;
  const state = () => `stack=[${dialogs.stack.map((d) => d.id).join('>')}] open=${doc.querySelectorAll('dialog[open]').length}`;
  const undo: (() => void)[] = [];

  const listen = (target: EventTarget, type: string, handler: (e: Event) => void, capture = true) => {
    target.addEventListener(type, handler, capture);
    undo.push(() => target.removeEventListener(type, handler, capture));
  };

  for (const type of DIALOG_EVENTS) {
    listen(doc, type, (e) => trace.note(type, `target=${describeTarget(e.target)} trusted=${e.isTrusted} ${state()}`));
  }
  for (const type of POINTER_EVENTS) {
    listen(doc, type, (e) => {
      const p = e as PointerEvent;
      trace.note(type, `target=${describeTarget(e.target)} trusted=${e.isTrusted} ptr=${p.pointerType ?? '-'} btn=${p.button} n=${p.detail} at=${p.clientX},${p.clientY} ${state()}`);
    });
  }
  listen(doc, 'keydown', (e) => {
    const k = e as KeyboardEvent;
    if (k.key === 'Escape') trace.note('keydown', `key=Escape trusted=${k.isTrusted} repeat=${k.repeat} target=${describeTarget(k.target)} ${state()}`);
  });
  listen(win, 'blur', () => trace.note('window.blur', state()), false);
  listen(win, 'focus', () => trace.note('window.focus', state()), false);
  listen(win, 'resize', () => trace.note('window.resize', `inner=${win.innerWidth}x${win.innerHeight} dpr=${win.devicePixelRatio}`), false);
  listen(doc, 'visibilitychange', () => trace.note('visibility', `${doc.visibilityState} ${state()}`), false);

  const proto = (win as unknown as { HTMLDialogElement?: { prototype: Record<string, AnyFn> } }).HTMLDialogElement?.prototype;
  for (const method of ['showModal', 'close'] as const) {
    const original = proto?.[method];
    if (!proto || !original) continue;
    proto[method] = function (this: HTMLDialogElement, ...args: unknown[]) {
      trace.note(`dialog.${method}`, `target=${describeTarget(this)} ${state()} stack=${shortStack()}`);
      return original.apply(this, args);
    };
    undo.push(() => { proto[method] = original; });
  }

  const store = dialogs as unknown as Record<string, AnyFn>;
  for (const method of DIALOG_METHODS) {
    const original = store[method]!;
    store[method] = (...args: unknown[]) => {
      trace.note(`dialogs.${method}`, `arg=${String(args[0] ?? '')} before=${state()} stack=${shortStack()}`);
      return original.apply(dialogs, args);
    };
    undo.push(() => { delete store[method]; });
  }

  trace.note(
    'start',
    `skin=${env.skin()} ua=${win.navigator.userAgent} dpr=${win.devicePixelRatio} inner=${win.innerWidth}x${win.innerHeight}`
      + ` touchPoints=${win.navigator.maxTouchPoints} coarse=${win.matchMedia?.('(pointer: coarse)').matches ?? '-'} ${state()}`,
  );
  return () => undo.reverse().forEach((fn) => fn());
}

/**
 * Activa la traza si el marcador existe. Nunca falla: sin núcleo (navegador, modo simulado) o sin marcador no hace nada.
 *
 * @param ipc cliente IPC real.
 * @returns función que la desactiva, o `null` si no se activó.
 */
export async function startDialogTrace(ipc: Pick<IpcClient, 'call'>, env: TraceEnv, dialogs: DialogsStore): Promise<(() => void) | null> {
  const enabled = await ipc.call('diag_dialogs_enabled').catch(() => false);
  if (!enabled) return null;
  const trace = new DialogTrace((lines) => ipc.call('diag_dialogs_log', { lines }));
  return attachDialogTrace(trace, env, dialogs);
}
