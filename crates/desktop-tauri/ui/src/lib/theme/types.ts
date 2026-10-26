import type { MotionLevel } from '../motion/engine.ts';

/** Tipo de ventana nativa que la piel pide al núcleo Tauri (en navegador se simula). */
export type WindowKind = 'opaque' | 'mica' | 'acrylic';

/** Contexto que reciben los efectos diferidos de una piel. */
export interface EffectContext {
  root: HTMLElement;
  /** Nivel de movimiento efectivo en este momento. */
  motion(): MotionLevel;
  /** `true` si la ventana tiene foco y está visible. */
  active(): boolean;
  /** Avisa cuando cambian movimiento o actividad; devuelve la baja. */
  subscribe(cb: () => void): () => void;
}

/** Módulo de efectos cargado bajo demanda. */
export interface EffectModule {
  /** Monta el efecto y devuelve su limpieza. */
  mount(ctx: EffectContext): () => void;
}

/** Perfil de movimiento propio de la piel. */
export type MotionProfile = 'phosphor' | 'steps' | 'soft-spring' | 'bounce-spring';

/** Manifiesto de una piel: lo único que el motor necesita saber de ella. */
export interface ThemeManifest {
  id: string;
  name: string;
  /** Una línea para el selector. */
  tagline: string;
  scheme: 'dark' | 'light';
  window: WindowKind;
  motionProfile: MotionProfile;
  /** Tipografías que la piel pide (documental; las carga su CSS). */
  fonts: readonly string[];
  /** Presupuesto de RAM objetivo en MiB para esta piel. */
  ramBudgetMiB: number;
  /**
   * Mascota de la piel (pie del árbol, chat y cabecera del panel): `terminal` (ASCII del CRT, `mascot.rs::TERMINAL`), `robot`
   * (ASCII de la TUI, `mascot.rs::ROBOT`), `drop` (la gota SVG de Aero) u `orb` (el orbe de cristal SVG de Glass).
   */
  mascot: 'terminal' | 'robot' | 'drop' | 'orb';
  /** Textos de marca de la piel (tomados de `look.rs`). */
  voice: {
    brand: string;
    prompt: string;
    assistant: string;
    user: string;
    live: string;
    idle: string;
    waiting: string;
  };
  /** Colores de la muestra del selector. */
  swatch: readonly [string, string, string];
  /** Efectos opcionales; se importan solo cuando la piel está activa. */
  effects?: () => Promise<EffectModule>;
}
