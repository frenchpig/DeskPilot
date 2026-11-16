import { effectiveMotion, parseMotion, transitionView, type MotionLevel } from '../motion/engine.ts';
import { DEFAULT_SKIN, parseSkin, themeById, type SkinId } from '../theme/registry.ts';
import type { EffectContext, EffectModule } from '../theme/types.ts';
import { applyWindowFx, NATIVE_FX, type WindowEffectCall } from '../theme/window-fx.ts';

/** Clave de `localStorage`; el script anti-destello de `index.html` lee la misma. */
export const PREFS_KEY = 'atc.prefs';

export type InterfaceMode = 'classic' | 'world';

/** Valida una preferencia persistida o recibida por URL; un valor desconocido conserva el modo ligero. */
function parseInterfaceMode(value: unknown): InterfaceMode {
  return value === 'world' ? 'world' : 'classic';
}

/**
 * Disposición del Mundo con un chat abierto: `full` deja el mundo enfocado en una franja y el chat a lo ancho;
 * `freecam` mantiene el mundo a pantalla completa con el chat flotante.
 */
export type WorldLayout = 'full' | 'freecam';

/** Valida la disposición guardada o recibida por URL; por defecto, chat completo. */
function parseWorldLayout(value: unknown): WorldLayout {
  return value === 'freecam' ? 'freecam' : 'full';
}

interface StoredPrefs {
  skin: SkinId;
  motion: MotionLevel;
  sound: boolean;
  interfaceMode?: InterfaceMode;
  worldLayout?: WorldLayout;
  /** `scheme` tal como estaba guardado (`undefined` en prefs antiguas), para migrarlo. */
  scheme?: string;
}

function readStored(): StoredPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<StoredPrefs>;
    return { sound: raw.sound !== false, skin: parseSkin(raw.skin), motion: parseMotion(raw.motion), scheme: raw.scheme, interfaceMode: parseInterfaceMode(raw.interfaceMode), worldLayout: parseWorldLayout(raw.worldLayout) };
  } catch {
    return { skin: DEFAULT_SKIN, motion: 'full', sound: true };
  }
}

/**
 * Estado de apariencia: piel y movimiento elegidos, más las señales del sistema.
 * Aplica `data-skin` / `data-motion` / `data-focus` y monta los efectos de la piel.
 */
class Prefs {
  skin = $state<SkinId>(DEFAULT_SKIN);
  motion = $state<MotionLevel>('full');
  /** Efectos de sonido de la app (Apariencia). `ui.notify=off` los silencia igual. */
  sound = $state(true);
  interfaceMode = $state<InterfaceMode>('classic');
  /** Ventanas del mundo; no alteran las preferencias de paneles del modo clásico. */
  worldChatOpen = $state(true);
  worldPanelOpen = $state(false);
  worldLayout = $state<WorldLayout>('full');
  reducedMotion = $state(false);
  /** Ventana con foco y visible. */
  active = $state(true);
  effective = $derived(effectiveMotion(this.motion, this.reducedMotion));

  private listeners = new Set<() => void>();
  private disposeEffect: (() => void) | null = null;
  /** Módulo de efectos montado y piel a la que pertenece: al dejarla se llama a su `dispose()`. */
  private effectModule: { mod: EffectModule; skin: SkinId } | null = null;
  private generation = 0;
  private persist = true;
  /** Piel cuyos recursos ya están cargados y que `data-skin` muestra; va por detrás de `skin` durante la carga. */
  private shown: SkinId = DEFAULT_SKIN;
  private skinGeneration = 0;
  private windowCall: WindowEffectCall | null = null;
  private windowGeneration = 0;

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
    this.persist = !params.has('skin') && !params.has('motion') && !params.has('interface') && !params.has('layout');
    this.skin = parseSkin(params.get('skin'), stored.skin);
    this.shown = this.skin;
    this.motion = parseMotion(params.get('motion'), stored.motion);
    this.sound = stored.sound;
    this.interfaceMode = parseInterfaceMode(params.get('interface') ?? stored.interfaceMode);
    this.worldLayout = parseWorldLayout(params.get('layout') ?? stored.worldLayout);
    // Prefs antiguas sin `scheme`: lo añade para que el anti-destello acierte desde el siguiente arranque.
    if (stored.scheme !== themeById(this.skin).scheme) this.save();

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

  /**
   * Elige la piel: la preferencia cambia y se guarda al instante, pero `data-skin` (y los efectos y la ventana nativa)
   * esperan a que se carguen los recursos de la piel, para no pintar un fotograma sin estilos.
   *
   * @param skin piel elegida.
   */
  setSkin(skin: SkinId): void {
    this.skin = skin;
    this.save();
    void this.activateSkin(skin);
  }

  /**
   * Carga la piel y, si sigue siendo la elegida, la muestra y descarga la anterior: en memoria solo vive la piel activa.
   * Un fallo de carga se informa y la piel se muestra igualmente.
   */
  private async activateSkin(skin: SkinId): Promise<void> {
    const gen = ++this.skinGeneration;
    let skins: typeof import('../../themes/index.ts') | null = null;
    try {
      skins = await import('../../themes/index.ts');
      await skins.loadSkin(skin);
    } catch (error) {
      console.error(`No se pudo cargar la piel «${skin}»`, error);
    }
    if (gen !== this.skinGeneration) {
      if (skins && skin !== this.skin && skin !== this.shown) skins.unloadSkin(skin);
      return;
    }
    const previous = this.shown;
    this.shown = skin;
    this.sync();
    void this.mountEffect();
    void this.syncWindow();
    if (previous !== skin) this.leaveSkin(previous, skins);
  }

  /** Suelta lo que la piel que se deja tenía en memoria: módulo de efectos (`dispose`), estilos, tipografías y detalle. */
  private leaveSkin(previous: SkinId, skins: typeof import('../../themes/index.ts') | null): void {
    if (this.effectModule?.skin === previous) {
      this.effectModule.mod.dispose?.();
      this.effectModule = null;
    }
    skins?.unloadSkin(previous);
  }

  /**
   * Conecta el efecto de ventana nativo (Mica/Acrylic) y lo aplica a la piel vigente. Sin esta llamada
   * (navegador, pruebas) la UI pinta su propio fondo.
   *
   * @param call comando del núcleo que aplica el efecto.
   */
  bindWindow(call: WindowEffectCall): Promise<void> {
    this.windowCall = call;
    return this.syncWindow();
  }

  /** Pide el efecto de la piel y marca `data-window-fx="native"` solo si el sistema lo aplicó. */
  private async syncWindow(): Promise<void> {
    const call = this.windowCall;
    if (!call) return;
    const gen = ++this.windowGeneration;
    const root = document.documentElement;
    delete root.dataset.windowFx;
    const native = await applyWindowFx(call, themeById(this.shown).window);
    if (gen !== this.windowGeneration) return;
    if (native) root.dataset.windowFx = NATIVE_FX;
    else delete root.dataset.windowFx;
  }

  setMotion(level: MotionLevel): void {
    this.motion = level;
    this.save();
    this.sync();
  }

  setSound(on: boolean): void {
    this.sound = on;
    this.save();
  }

  /**
   * Cambia la navegación sin cambiar la sesión ni reconstruir el chat.
   * @param mode interfaz clásica o mundo opcional.
   * @returns nada; persiste la elección y transfiere la propiedad del renderer. No lanza excepciones propias.
   */
  setInterfaceMode(mode: InterfaceMode): void {
    if (this.interfaceMode === mode) return;
    this.interfaceMode = mode;
    this.worldChatOpen = true;
    this.worldPanelOpen = false;
    this.save();
    this.sync();
    void this.mountEffect();
  }

  /**
   * Elige cómo convive el chat con el Mundo y lo recuerda.
   * @param layout `full` (mundo en franja, chat amplio) o `freecam` (mundo completo, chat flotante).
   */
  setWorldLayout(layout: WorldLayout): void {
    if (this.worldLayout === layout) return;
    this.worldLayout = layout;
    this.save();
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
      const scheme = themeById(this.skin).scheme;
      localStorage.setItem(PREFS_KEY, JSON.stringify({ sound: this.sound, skin: this.skin, motion: this.motion, scheme, interfaceMode: this.interfaceMode, worldLayout: this.worldLayout }));
    } catch {
      // Sin almacenamiento (modo privado): las preferencias duran solo la sesión.
    }
  }

  /** Aplica los atributos al `<html>` y avisa a los efectos montados. */
  sync(): void {
    const root = document.documentElement;
    const theme = themeById(this.shown);
    root.dataset.skin = this.shown;
    root.dataset.motion = this.effective;
    root.dataset.focus = String(this.active);
    root.dataset.interfaceMode = this.interfaceMode;
    root.style.colorScheme = theme.scheme;
    this.listeners.forEach((cb) => cb());
  }

  private async mountEffect(): Promise<void> {
    const gen = ++this.generation;
    this.unmountEffect();
    if (this.interfaceMode === 'world') return;
    const skin = this.shown;
    const loader = themeById(skin).effects;
    if (!loader) return;
    const mod = await loader();
    if (gen !== this.generation) return;
    this.effectModule = { mod, skin };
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
