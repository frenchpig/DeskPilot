<script lang="ts" module>
  import type { MascotState } from '../../features/shell/mascot.ts';
  import type { ArtKind, ArtState } from './mascot/art.ts';

  /** Estado del arte para cada ánimo de la interfaz (el arte tiene cuatro: «ok» descansa y «killed» se enreda como un fallo). */
  const ART_STATE: Readonly<Record<MascotState, ArtState>> = { running: 'running', waiting: 'waiting', idle: 'idle', ok: 'idle', error: 'error', killed: 'error' };

  /**
   * Estado del arte para un ánimo.
   *
   * @param mood ánimo de la mascota.
   * @returns el estado que dibuja el controlador.
   */
  export function artStateOf(mood: MascotState): ArtState {
    return ART_STATE[mood];
  }

  /**
   * Mascota del catálogo TUI a partir de un `kind` cualquiera.
   *
   * @param kind identificador de mascota (`robot`, `owl` o `cassette`).
   * @returns el arte que la dibuja; cualquier otro valor cae en el terminal, el de por defecto.
   */
  export function artKindOf(kind: string | undefined): ArtKind {
    return kind === 'owl' || kind === 'cassette' ? kind : 'terminal';
  }
</script>

<script lang="ts">
  import AsciiMascot from '../../features/shell/AsciiMascot.svelte';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import type { MascotHandle } from './mascot/controller.ts';

  /**
   * Mascota de la TUI: robot-terminal, búho o casete dibujados como una rejilla de celdas de texto en un canvas (parpadeo,
   * mirada que sigue al cursor, aliento, salto al tocarla y mezcla por celdas al cambiar de estado). En el pie del árbol
   * (`md`) lleva además un globo con una frase del estado. Con movimiento «ninguno» la pose queda congelada y los huecos
   * `xs` (filas del chat y del swarm, que pueden ser muchas) conservan la figura ASCII de una línea.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const art = $derived(artKindOf(kind));
  const run = $derived(prefs.effective === 'full' && prefs.active);
  let cv = $state<HTMLCanvasElement>();
  let say = $state<HTMLElement>();
  let handle: MascotHandle | null = null;

  /**
   * Crea el controlador al montar el canvas, con el ánimo del instante en que llega su módulo (se importa aquí para que el
   * inicio de la app no cargue ni el arte ni el motor de animación); los cambios posteriores los lleva el efecto de abajo.
   * Si el canvas se desmonta antes de que llegue el módulo, no se crea nada.
   */
  $effect(() => {
    const canvas = cv;
    if (!canvas) return;
    const bubble = say;
    let mine: MascotHandle | null = null;
    let gone = false;
    void import('./mascot/controller.ts').then(({ createMascot }) => {
      if (gone) return;
      mine = createMascot(canvas, { size: 'small', font: size === 'md' ? 10 : 8, kind: art, state: artStateOf(mood), bubble, level: () => (prefs.active ? prefs.effective : 'none') });
      handle = mine;
    });
    return () => {
      gone = true;
      mine?.destroy();
      handle = null;
    };
  });

  $effect(() => handle?.setState(artStateOf(mood), art));
</script>

{#if size === 'xs'}
  <AsciiMascot kind={kind ?? 'robot'} {mood} {pose} {size} />
{:else}
  <span class="mascot tui-mascot" data-kind={art} data-state={mood} data-size={size} data-run={run} aria-hidden="true">
    <canvas bind:this={cv}></canvas>
    {#if size === 'md'}<span class="tui-mascot__say" bind:this={say} hidden></span>{/if}
  </span>
{/if}
