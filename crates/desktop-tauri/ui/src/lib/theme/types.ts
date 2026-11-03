/**
 * Contrato de una piel, partido en dos para que el JS inicial no crezca con cada piel nueva:
 *
 * - `ThemeManifest` (`themes/<id>/manifest.ts`): lo mínimo que el arranque y el selector necesitan SIN cargar la piel
 *   (id, nombre, orden, familia, esquema, ventana, muestra, catálogo de mascotas). Es eager: lo importa `registry.ts`
 *   con `import.meta.glob(..., { eager: true })`, así que cada byte cuenta para `pnpm budget`. No pongas textos largos,
 *   voz, fondos de contraste ni metadatos documentales aquí.
 * - `ThemeDetail` (`themes/<id>/detail.ts`): todo lo demás (voz, textos de mascota, fondos de contraste, tipografías,
 *   RAM, perfil de movimiento). Es lazy y SOLO vive el de la piel activa: lo carga `loadSkin(id)` junto a sus estilos
 *   y queda en el store de `detail.svelte.ts`; `unloadSkin(id)` lo suelta al cambiar de piel. Los componentes lo leen
 *   con `activeVoice()` / `detailOf(id)` (reactivos) y, mientras no haya llegado, ven `NEUTRAL_VOICE` o `undefined`.
 *   La galería de Apariencia NO debe cargar el detalle de las demás pieles: usa solo el manifiesto (nombre, tagline,
 *   muestra, mascotas). Las pruebas lo cargan con `await loadDetails(SKIN_ORDER)`.
 *
 * Ciclo de vida de la piel activa (RAM: solo ella en memoria), gestionado por `themes/index.ts`:
 * - `loadSkin(id)`: inyecta `<style data-skin-style="id">` con `skin.css`, `effects.css` y las tipografías (`fonts.ts`,
 *   export por defecto = lista de CSS `?inline`), y carga `detail.ts`. Los estilos se importan con `?inline`: nada de
 *   `import 'x.css'` en archivos por piel, o no se podrían quitar.
 * - `unloadSkin(id)`: quita esos `<style>` (y con ellos sus `@font-face`), descarta el detalle y olvida la carga.
 * - `EffectModule.dispose()` (opcional): lo llama `prefs` al dejar la piel para soltar recursos de módulo (three.js).
 *
 * Una piel nueva = `manifest.ts` + `detail.ts` + `tokens.css` + `skin.css` (+ `fonts.ts`, `effects.ts`/`effects.css`);
 * `theme-lint.test.ts` exige los cuatro primeros.
 */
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
  /**
   * Libera lo que el módulo guarde a nivel de módulo (renderer, texturas, canvas de three.js...) cuando el usuario
   * deja la piel. Se llama una vez, después de la limpieza que devolvió `mount`; opcional si `mount` no deja nada vivo.
   */
  dispose?(): void;
}

/** Perfil de movimiento propio de la piel. */
export type MotionProfile = 'phosphor' | 'steps' | 'soft-spring' | 'bounce-spring';

/** Familia de la piel en el selector: las cuatro originales o las de «alma». */
export type ThemeFamily = 'clasica' | 'alma';

/** Mascota propia de una piel, cargada bajo demanda. Su descripción vive en `ThemeDetail.mascotTexts[kind]`. */
export interface ThemeMascot {
  kind: string;
  name: string;
  /** `true` si la figura cuenta en el pie del árbol qué herramienta usa el agente (con una frase). */
  narrates?: boolean;
  /** Carga el componente de la figura; recibe `kind` para que uno solo sirva a varias. */
  load: () => Promise<{ default: Component<FigureProps> }>;
}

/** Manifiesto EAGER de una piel: lo único que el motor y el selector necesitan sin cargarla. */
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
  /**
   * Mascota por defecto de la piel. El selector de Apariencia ofrece al menos tres por piel (`mascot-choice.ts`).
   */
  mascot: string;
  /** Mascotas propias de la piel (se registran en el selector); el texto va en `ThemeDetail.mascotTexts`. */
  mascots: ThemeMascot[];
  /** Colores de la muestra del selector. */
  swatch: readonly [string, string, string];
  /** Efectos opcionales; se importan solo cuando la piel está activa. */
  effects?: () => Promise<EffectModule>;
}

/** Textos de marca de la piel (tomados de `look.rs`). */
export interface ThemeVoice {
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
}

/** Detalle LAZY de una piel (`themes/<id>/detail.ts`, export por defecto): se carga con `loadSkin(id)` y se suelta con `unloadSkin(id)`. */
export interface ThemeDetail {
  motionProfile: MotionProfile;
  /** Tipografías que la piel pide (documental; las carga su CSS). */
  fonts: readonly string[];
  /** Presupuesto de RAM objetivo en MiB para esta piel. */
  ramBudgetMiB: number;
  voice: ThemeVoice;
  /** Descripción de cada mascota del manifiesto, por `kind`. */
  mascotTexts: Readonly<Record<string, string>>;
  /** Fondos reales sobre los que se apoyan las superficies translúcidas (pruebas de contraste). */
  backdrops?: string[];
}
