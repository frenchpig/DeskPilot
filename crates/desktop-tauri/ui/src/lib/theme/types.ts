import type { Component } from 'svelte';
import type { FigureProps, MascotState } from '../../features/shell/mascot.ts';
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

/** Familia de la piel en el selector: las cuatro originales o las de «alma». */
export type ThemeFamily = 'clasica' | 'alma';

/** Mascota propia de una piel, cargada bajo demanda. */
export interface ThemeMascot {
  kind: string;
  name: string;
  text: string;
  /** `true` si la figura cuenta en el pie del árbol qué herramienta usa el agente (con una frase). */
  narrates?: boolean;
  /** Carga el componente de la figura; recibe `kind` para que uno solo sirva a varias. */
  load: () => Promise<{ default: Component<FigureProps> }>;
}

/** Manifiesto de una piel: lo único que el motor necesita saber de ella. */
export interface ThemeManifest {
  id: string;
  name: string;
  /** Posición en el ciclo de pieles (menor primero); `SKIN_ORDER` se deriva de aquí. */
  order: number;
  family: ThemeFamily;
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
   * Mascota por defecto de la piel. El selector de Apariencia ofrece al menos tres por piel (`mascot-choice.ts`).
   */
  mascot: string;
  /** Textos de marca de la piel (tomados de `look.rs`). */
  voice: {
    brand: string;
    prompt: string;
    assistant: string;
    user: string;
    live: string;
    idle: string;
    waiting: string;
    /** Títulos de paneles que la piel renombra. */
    titles?: Partial<Record<'agents' | 'context' | 'sessions' | 'swarm', string>>;
    /** Etiquetas del estado de ánimo de la mascota. */
    moodLabels?: Partial<Record<MascotState, string>>;
    /** Texto del ticker según el estado de la mascota. */
    ticker?: Partial<Record<MascotState, string>>;
    /** Prefijo de las líneas de herramienta según su resultado. */
    toolPrefix?: Partial<Record<'running' | 'ok' | 'error', string>>;
    /** Decoración tipográfica especial de la piel. */
    decor?: 'ransom';
  };
  /** Colores de la muestra del selector. */
  swatch: readonly [string, string, string];
  /** Fondos reales sobre los que se apoyan las superficies translúcidas (pruebas de contraste). */
  backdrops?: string[];
  /** Mascotas propias de la piel (se registran en el selector). */
  mascots?: ThemeMascot[];
  /** Efectos opcionales; se importan solo cuando la piel está activa. */
  effects?: () => Promise<EffectModule>;
}
