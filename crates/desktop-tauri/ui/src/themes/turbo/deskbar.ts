import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { FKEYS, MENUS, MOOD_CHIP, keyLabel, splitHot, stopwatch, type MenuSpec } from './menus.ts';
import { MOTION as M } from './motion.config.ts';

/** Comando de la aplicación tal como lo necesita la barra (subconjunto de `Command`). */
export interface DeskCommand {
  id: string;
  title: string;
  key?: string;
  run: () => void | boolean | Promise<void>;
}

/** Lo que la barra toma de la aplicación; se inyecta para no cargar el registro entero en las pruebas. */
export interface DeskbarDeps {
  /** Todos los comandos registrados. */
  commands(): DeskCommand[];
  /** Atajo vigente de un comando (`f2`, `ctrl+w`), según `[keys]` del config. */
  keyOf(command: DeskCommand): string | undefined;
}

/** Idioma de la hora; el reloj sigue al resto de la interfaz. */
const CLOCK_LOCALE = 'es-CL';
const SHELL_SELECTOR = '.shell';
const STATUS_SELECTOR = '[data-region="status"]';
const SPARK_BARS = 12;

/**
 * Hora del reloj de la barra de menú: con movimiento completo lleva segundos; sin él, solo minutos.
 *
 * @param now instante a mostrar.
 * @param motion nivel de movimiento efectivo.
 * @returns hora lista para pintar.
 */
export function clockText(now: Date, motion: MotionLevel): string {
  const opts: Intl.DateTimeFormatOptions = motion === 'full' ? { hour: 'numeric', minute: '2-digit', second: '2-digit' } : { hour: 'numeric', minute: '2-digit' };
  return now.toLocaleTimeString(CLOCK_LOCALE, opts);
}

/**
 * Resuelve los comandos de cada menú contra el registro; los ids desconocidos se omiten y un menú vacío desaparece.
 *
 * @param commands comandos registrados.
 * @param menus definición de los menús.
 * @returns cada menú con sus comandos reales, en el orden declarado.
 */
export function resolveMenus(commands: DeskCommand[], menus: readonly MenuSpec[] = MENUS): { menu: MenuSpec; items: DeskCommand[] }[] {
  const byId = new Map(commands.map((c) => [c.id, c]));
  return menus
    .map((menu) => ({ menu, items: menu.commands.map((id) => byId.get(id)).filter((c): c is DeskCommand => c !== undefined) }))
    .filter((m) => m.items.length > 0);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Ejecuta un comando de la aplicación sin dejar que un fallo suyo rompa la barra.
 *
 * @param command comando a lanzar.
 */
function run(command: DeskCommand): void {
  try {
    void Promise.resolve(command.run()).catch(() => undefined);
  } catch {
    // El comando decide si aplica; la barra no tiene nada que mostrar.
  }
}

/**
 * Barra de menú real (reemplaza el rótulo estático de `skin.css`): `Archivo Editar Ejecutar Agentes …` con desplegables
 * de comandos y el reloj a la derecha. Teclado: flechas, Intro y Esc; clic fuera cierra.
 *
 * @param ctx contexto del motor de temas.
 * @param deps comandos y atajos de la aplicación.
 * @returns la barra, su `attach` (la ancla en `.shell`) y su `destroy`.
 */
function buildMenubar(ctx: EffectContext, deps: DeskbarDeps): { nav: HTMLElement; paint(): void; destroy(): void } {
  const nav = el('nav', 'fx-tb-menu');
  nav.setAttribute('aria-label', 'Menú de Turbo');
  const clock = el('span', 'fx-tb-clock');
  clock.setAttribute('aria-hidden', 'true');
  const drop = el('div', 'fx-tb-drop');
  drop.setAttribute('role', 'menu');
  drop.hidden = true;
  const buttons: HTMLButtonElement[] = [];
  const groups = resolveMenus(deps.commands());
  let open = -1;

  const close = (refocus = false): void => {
    const was = open;
    open = -1;
    drop.hidden = true;
    buttons.forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (refocus && was >= 0) buttons[was]?.focus();
  };

  const items = (): HTMLButtonElement[] => [...drop.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];

  const show = (index: number, focusFirst: boolean): void => {
    const group = groups[index];
    if (!group) return;
    open = index;
    drop.replaceChildren();
    for (const cmd of group.items) {
      const item = el('button', 'fx-tb-mi');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.append(el('span', 'fx-tb-mi__t', cmd.title), el('kbd', 'fx-tb-mi__k', keyLabel(deps.keyOf(cmd))));
      item.addEventListener('click', () => {
        close();
        run(cmd);
      });
      drop.append(item);
    }
    buttons.forEach((b, i) => b.setAttribute('aria-expanded', String(i === index)));
    drop.hidden = false;
    drop.style.left = `${buttons[index].offsetLeft}px`;
    drop.dataset.motion = ctx.motion();
    if (focusFirst) items()[0]?.focus();
  };

  groups.forEach(({ menu }, index) => {
    const b = el('button', 'fx-tb-mb');
    b.type = 'button';
    b.dataset.mb = menu.id;
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    if (menu.hot < 0) {
      b.textContent = menu.label;
      b.setAttribute('aria-label', 'Sistema');
    } else {
      const [a, h, z] = splitHot(menu.label, menu.hot);
      b.append(a, el('span', 'fx-tb-hot', h), z);
    }
    b.addEventListener('click', () => (open === index ? close() : show(index, false)));
    b.addEventListener('pointerenter', () => open >= 0 && open !== index && show(index, false));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        show(index, true);
      }
    });
    buttons.push(b);
    nav.append(b);
  });
  nav.append(clock, drop);

  const onKey = (e: KeyboardEvent): void => {
    if (open < 0) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = (open + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length;
      show(next, true);
    }
  };
  const onPointer = (e: PointerEvent): void => {
    if (open >= 0 && !nav.contains(e.target as Node)) close();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);

  return {
    nav,
    paint: () => {
      clock.textContent = clockText(new Date(), ctx.motion());
    },
    destroy: () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      nav.remove();
    },
  };
}

/**
 * Barra de teclas F real (reemplaza el rótulo estático de `skin.css`): botones `F1 Docs … F10 Salir`, el chip con el estado
 * y su cronómetro, y el sismógrafo de actividad. Es cromo del IDE: los botones ejecutan los mismos comandos que los atajos.
 *
 * @param ctx contexto del motor de temas.
 * @param deps comandos y atajos de la aplicación.
 * @returns la fila, `paint` (cronómetro) y `destroy`.
 */
function buildFkeys(ctx: EffectContext, deps: DeskbarDeps): { row: HTMLElement; paint(): void; destroy(): void } {
  const row = el('div', 'fx-tb-fkeys');
  const byId = new Map(deps.commands().map((c) => [c.id, c]));
  for (const spec of FKEYS) {
    const cmd = byId.get(spec.command);
    if (!cmd) continue;
    const b = el('button', 'fx-tb-fk');
    b.type = 'button';
    b.dataset.fk = spec.key;
    b.setAttribute('aria-label', `${spec.key} ${cmd.title}`);
    b.append(el('b', 'fx-tb-fk__k', spec.key), el('span', 'fx-tb-fk__l', spec.label));
    b.addEventListener('click', () => run(cmd));
    row.append(b);
  }
  const chip = el('span', 'fx-tb-chip');
  chip.setAttribute('aria-hidden', 'true');
  const spark = el('span', 'fx-tb-spark');
  spark.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < SPARK_BARS; i++) {
    const bar = el('i', 'fx-tb-spark__b');
    bar.style.setProperty('--i', String(i));
    spark.append(bar);
  }
  row.append(chip, spark);

  let mood = ctx.root.dataset.mood ?? 'idle';
  let since = Date.now();
  const watcher = new MutationObserver(() => {
    const next = ctx.root.dataset.mood ?? 'idle';
    if (next === mood) return;
    mood = next;
    since = Date.now();
    paint();
  });
  watcher.observe(ctx.root, { attributes: true, attributeFilter: ['data-mood'] });

  function paint(): void {
    const label = MOOD_CHIP[mood] ?? mood.toUpperCase();
    chip.dataset.mood = mood;
    chip.textContent = `${label} ${stopwatch(Date.now() - since)}`;
  }
  return { row, paint, destroy: () => { watcher.disconnect(); row.remove(); } };
}

/**
 * Monta la barra de menú y la barra de teclas F de Turbo Azul. Si `.shell` o la barra de estado aún no existen, espera a
 * que se pinten; si la aplicación las vuelve a crear, las reengancha. En Mundo la barra de menú se oculta con CSS.
 * El reloj y el cronómetro solo corren con la ventana activa.
 *
 * @param ctx contexto del motor de temas.
 * @param deps comandos y atajos de la aplicación.
 * @returns función que retira los elementos, el temporizador y los observadores.
 */
export function mountDeskbar(ctx: EffectContext, deps: DeskbarDeps): () => void {
  const menubar = buildMenubar(ctx, deps);
  const fkeys = buildFkeys(ctx, deps);
  let timer = 0;

  const paint = (): void => {
    menubar.paint();
    fkeys.paint();
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.active()) timer = window.setInterval(paint, ctx.motion() === 'full' ? M.clock.full : M.clock.calm);
  };
  const attach = (): void => {
    const shell = document.querySelector<HTMLElement>(SHELL_SELECTOR);
    if (shell && menubar.nav.parentElement !== shell) {
      shell.prepend(menubar.nav);
      shell.dataset.fxMenu = 'true';
    }
    const bar = document.querySelector<HTMLElement>(STATUS_SELECTOR);
    if (bar && fkeys.row.parentElement !== bar) {
      bar.prepend(fkeys.row);
      bar.dataset.fxFkeys = 'true';
    }
  };

  attach();
  const waiting = new MutationObserver(() => {
    if (!menubar.nav.isConnected || !fkeys.row.isConnected) attach();
  });
  waiting.observe(document.body, { childList: true, subtree: true });
  schedule();
  const unsubscribe = ctx.subscribe(schedule);

  return () => {
    window.clearInterval(timer);
    waiting.disconnect();
    unsubscribe();
    document.querySelector<HTMLElement>(SHELL_SELECTOR)?.removeAttribute('data-fx-menu');
    document.querySelector<HTMLElement>(STATUS_SELECTOR)?.removeAttribute('data-fx-fkeys');
    menubar.destroy();
    fkeys.destroy();
  };
}
