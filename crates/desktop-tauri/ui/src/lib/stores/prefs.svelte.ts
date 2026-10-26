import { effectiveMotion, parseMotion, transitionView, type MotionLevel } from '../motion/engine.ts';
import { DEFAULT_SKIN, parseSkin, themeById, type SkinId } from '../theme/registry.ts';
import type { EffectContext } from '../theme/types.ts';

/** Clave de `localStorage`; el script anti-destello de `index.html` lee la misma. */
export const PREFS_KEY = 'atc.prefs';

interface StoredPrefs {
  skin: SkinId;
  motion: MotionLevel;
}

function readStored(): StoredPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<StoredPrefs>;
    return { skin: parseSkin(raw.skin), motion: parseMotion(raw.motion) };
  } catch {
    return { skin: DEFAULT_SKIN, motion: 'full' };
  }
}

/**
 * Estado de apariencia: piel y movimiento elegidos, más las señales del sistema.
 * Aplica `data-skin` / `data-motion` / `data-focus` y monta los efectos de la piel.
 */
class Prefs {
  skin = $state<SkinId>(DEFAULT_SKIN);
  motion = $state<MotionLevel>('full');
  reducedMotion = $state(false);
  /** Ventana con foco y visible. */
  active = $state(true);
  effective = $derived(effectiveMotion(this.motion, this.reducedMotion));

  private listeners = new Set<() => void>();
  private disposeEffect: (() => void) | null = null;
  private generation = 0;
  private persist = true;

  /**
   * Lee preferencias guardadas y parámetros de URL (`?skin=&motion=`, sin persistir),
   * y engancha las señales del sistema.
   *
   * @param search cadena de consulta de la URL.
   * @returns función que desengancha los listeners.
   */
  init(search: string): () => void {
    const stored = readStored();
    const params = new URLSearchParams(search);
    this.persist = !params.has('skin') && !params.has('motion');
    this.skin = parseSkin(params.get('skin'), stored.skin);
    this.motion = parseMotion(params.get('motion'), stored.motion);

    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = mq.matches;
    const onMq = () => { this.reducedMotion = mq.matches; this.sync(); };
    const onActivity = () => { this.active = document.hasFocus() && !document.hidden; this.sync(); };
    mq.addEventListener('change', onMq);
    window.addEventListener('focus', onActivity);
    window.addEventListener('blur', onActivity);
    document.addEventListener('visibilitychange', onActivity);
    onActivity();
    void this.mountEffect();
    return () => {
      mq.removeEventListener('change', onMq);
      window.removeEventListener('focus', onActivity);
      window.removeEventListener('blur', onActivity);
      document.removeEventListener('visibilitychange', onActivity);
      this.unmountEffect();
    };
  }

  setSkin(skin: SkinId): void {
    this.skin = skin;
    this.save();
    this.sync();
    void this.mountEffect();
  }

  setMotion(level: MotionLevel): void {
    this.motion = level;
    this.save();
    this.sync();
  }

  /**
   * Cambia de vista con View Transition según el movimiento efectivo.
   *
   * @param update función que cambia el estado de la vista.
   */
  switchView(update: () => void): Promise<void> {
    return transitionView(this.effective, update);
  }

  private save(): void {
    if (!this.persist) return;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ skin: this.skin, motion: this.motion }));
    } catch {
      // Sin almacenamiento (modo privado): las preferencias duran solo la sesión.
    }
  }

  /** Aplica los atributos al `<html>` y avisa a los efectos montados. */
  sync(): void {
    const root = document.documentElement;
    const theme = themeById(this.skin);
    root.dataset.skin = this.skin;
    root.dataset.motion = this.effective;
    root.dataset.focus = String(this.active);
    root.style.colorScheme = theme.scheme;
    this.listeners.forEach((cb) => cb());
  }

  private async mountEffect(): Promise<void> {
    const gen = ++this.generation;
    this.unmountEffect();
    const loader = themeById(this.skin).effects;
    if (!loader) return;
    const mod = await loader();
    if (gen !== this.generation) return;
    const ctx: EffectContext = {
      root: document.documentElement,
      motion: () => this.effective,
      active: () => this.active,
      subscribe: (cb) => {
        this.listeners.add(cb);
        return () => this.listeners.delete(cb);
      },
    };
    this.disposeEffect = mod.mount(ctx);
  }

  private unmountEffect(): void {
    this.disposeEffect?.();
    this.disposeEffect = null;
  }
}

export const prefs = new Prefs();
