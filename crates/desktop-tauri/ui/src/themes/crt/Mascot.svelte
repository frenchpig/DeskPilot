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
   * Mascota del catálogo CRT a partir de un `kind` cualquiera.
   *
   * @param kind identificador de mascota.
   * @returns `terminal`, `owl` o `cassette`; cualquier otro valor cae en el terminal, el de por defecto.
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
   * Mascota del CRT: terminal VT100, búho de fósforo o casete dibujados a píxel en un canvas (pose por estado, parpadeo,
   * mirada que sigue al cursor, aleteo al pasar el puntero y rebote al tocarla). El canvas se crea al montar y se libera
   * al desmontar; sin movimiento la pose queda congelada y con la ventana sin foco no se redibuja. Los huecos `xs` (filas
   * del chat y del swarm, que pueden ser muchas) conservan la figura ASCII de una línea.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const art = $derived(artKindOf(kind));
  const run = $derived(prefs.effective === 'full' && prefs.active);
  let cv = $state<HTMLCanvasElement>();
  let handle: MascotHandle | null = null;

  /**
   * Crea el controlador al montar el canvas, con el ánimo del instante en que llega su módulo (se importa aquí para que el
   * inicio de la app no cargue ni el arte ni el motor de animación); los cambios posteriores los lleva el efecto de abajo.
   * Si el canvas se desmonta antes de que llegue el módulo, no se crea nada.
   */
  $effect(() => {
    const canvas = cv;
    if (!canvas) return;
    let mine: MascotHandle | null = null;
    let gone = false;
    void import('./mascot/controller.ts').then(({ createMascot }) => {
      if (gone) return;
      mine = createMascot(canvas, { size: 'sm', kind: art, state: artStateOf(mood), level: () => (prefs.active ? prefs.effective : 'none') });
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
  <AsciiMascot kind={art} {mood} {pose} {size} />
{:else}
  <span class="mascot crt-mascot" data-kind={art} data-state={mood} data-run={run} aria-hidden="true"><canvas bind:this={cv}></canvas></span>
{/if}
