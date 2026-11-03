<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps, MascotSize } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import './mascot.css';

  /**
   * Mascotas de «golpe» (Golpe de Teatro). Un solo componente con tres figuras que `kind` elige:
   * `golpe-mascara` (máscara de gato), `golpe-tarjeta` (tarjeta de aviso con antifaz) y `golpe-cuervo` (cuervo con antifaz).
   * Todas comparten partes con nombre (`data-part`) y la animación vive en `mascot.css`, por `[data-state]`: ánimo en la
   * figura, collage de papel recortado alrededor, y una pegatina con la herramienta en curso (`pose`). En `xs` se ocultan los
   * adornos. Solo se mueve con movimiento completo, ventana activa y uso reciente (`mascotRun`); lo estático sigue legible.
   */
  let { kind = 'golpe-mascara', mood, pose = null, size = 'md' }: FigureProps = $props();

  /** Lado en píxeles de la figura por tamaño: pie del árbol, cabecera del panel y línea del chat. */
  const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 52, xs: 28 };

  const figure = $derived(kind === 'golpe-tarjeta' ? 'tarjeta' : kind === 'golpe-cuervo' ? 'cuervo' : 'mascara');
  const run = $derived(mascotRun.running);
  const holding = $derived(pose !== null && pose !== 'ready' && mood === 'running' && size !== 'xs');

  $effect(() => mascotRun.watch());
</script>

<svg
  class="gk"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind={figure}
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if figure === 'mascara'}
    <g data-part="stage">
      <polygon data-part="cut" class="f-red" points="4,74 66,6 98,6 98,32 34,96 4,96" />
      <g data-part="fx-run">
        <polygon data-part="cut-b" class="f-face" points="0,88 88,0 100,0 100,9 16,100 0,100" />
        <polygon data-part="cut-c" class="f-ink s-face" stroke-width="2" points="58,100 100,58 100,76 76,100" />
        <g data-part="speed" class="s-face" stroke-width="3" stroke-linecap="square" fill="none">
          <path d="M0 40h18" /><path d="M2 54h26" /><path d="M0 68h14" />
        </g>
      </g>
    </g>
    <g data-part="figure">
      <path data-part="shadow" class="f-ink" transform="translate(3 3)" d="M20 34L24 6 44 22Q50 21 56 22L76 6 80 34Q90 52 78 70Q68 90 50 94 32 90 22 70 10 52 20 34Z" />
      <g data-part="mask">
        <path data-part="face" class="f-face s-ink" stroke-width="2.5" stroke-linejoin="round" d="M20 34L24 6 44 22Q50 21 56 22L76 6 80 34Q90 52 78 70Q68 90 50 94 32 90 22 70 10 52 20 34Z" />
        <path class="f-red" d="M27 16L38 25 26 31Z" />
        <path class="f-red" d="M73 16L62 25 74 31Z" />
        <path class="f-red" d="M47 27h6l-2 13h-2z" />
        <g data-part="eyes">
          <g data-part="lids">
            <path class="f-ink" d="M24 46Q34 42 46 48L44 58Q34 60 26 54Z" />
            <path data-part="eye-r" class="f-ink" d="M76 46Q66 42 54 48L56 58Q66 60 74 54Z" />
            <path data-part="glint" class="f-face" d="M33 49l5 1-3 4z" />
            <path data-part="glint-r" class="f-face" d="M67 49l-5 1 3 4z" />
          </g>
        </g>
        <path data-part="eye-happy" class="s-ink" fill="none" stroke-width="4.5" stroke-linecap="round" d="M58 54Q66 45 75 53" />
        <g data-part="eye-x" class="s-ink" fill="none" stroke-width="4.5" stroke-linecap="square"><path d="M28 46l14 12M42 46L28 58" /><path d="M58 46l14 12M72 46L58 58" /></g>
        <g data-part="eye-closed" class="s-ink" fill="none" stroke-width="4" stroke-linecap="round"><path d="M27 53h16" /><path d="M57 53h16" /></g>
        <path class="f-red" d="M46 66h8l-4 5z" />
        <path data-part="mouth" class="s-ink" fill="none" stroke-width="2" stroke-linecap="round" d="M50 71v4M50 75Q45 80 40 76M50 75Q55 80 60 76" />
        <path data-part="whiskers" class="s-ink" fill="none" stroke-width="1.7" stroke-linecap="round" d="M13 62l17 2M12 70l18-1M87 62L70 64M88 70L70 69" />
      </g>
      <g data-part="fx-err">
        <path data-part="shard-a" class="f-dim s-ink" stroke-width="2" stroke-linejoin="round" d="M62 8L80 34 78 42 54 33Z" />
        <path data-part="shard-b" class="f-dim s-ink" stroke-width="2" stroke-linejoin="round" d="M44 64L22 70Q30 88 50 94L50 80Z" />
        <path class="s-ink" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M62 8L54 33 60 48 44 64 50 80 38 95M60 48L80 56M44 64L24 60M54 33L40 40" />
      </g>
    </g>
    <g data-part="fx-wait">
      <g data-part="sign">
        <rect class="f-face s-ink" stroke-width="2.5" x="7" y="62" width="86" height="33" />
        <rect class="f-red" x="7" y="62" width="86" height="7" />
        <text data-part="sign-text" class="f-ink" x="50" y="80" text-anchor="middle" font-size="12" letter-spacing="0.6">TAKE YOUR</text>
        <text data-part="sign-text" class="f-red" x="50" y="92" text-anchor="middle" font-size="12" letter-spacing="0.6">TIME</text>
      </g>
    </g>
    <g data-part="fx-ok">
      <path data-part="burst" class="f-sel s-ink" stroke-width="2" stroke-linejoin="round" d="M82 0l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" />
      <path data-part="burst-s" class="f-face s-ink" stroke-width="1.5" stroke-linejoin="round" d="M12 14l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
    </g>
  {:else if figure === 'tarjeta'}
    <g data-part="stage">
      <polygon data-part="cut" class="f-red" points="2,70 60,4 98,4 98,40 38,98 2,98" />
      <g data-part="fx-run">
        <polygon data-part="cut-b" class="f-face" points="0,90 90,0 100,0 100,8 14,100 0,100" />
        <g data-part="speed" class="s-face" stroke-width="3" stroke-linecap="square" fill="none">
          <path d="M0 36h14" /><path d="M2 52h22" /><path d="M0 68h12" />
        </g>
      </g>
    </g>
    <g data-part="figure">
      <path data-part="shadow" class="f-ink" transform="translate(4 4)" d="M16 14L84 8 90 84 22 90Z" />
      <g data-part="card">
        <path data-part="face" class="f-face s-ink" stroke-width="2.5" stroke-linejoin="round" d="M16 14L84 8 90 84 22 90Z" />
        <path class="f-red" d="M16 14L84 8 85 21 17 27Z" />
        <path class="f-face" d="M50 11l2.4 5.4 5.6.6-4.2 3.8 1.3 5.6-5.1-3-5.1 3 1.3-5.6L42 17l5.6-.6z" />
        <g data-part="eyes">
          <path class="f-ink" d="M24 44Q37 36 50 44Q63 36 78 44L76 61Q64 68 54 59L46 59Q36 68 26 61Z" />
          <g data-part="lids">
            <path data-part="eye-open" class="f-face" d="M30 49L43 51 41 56 31 55Z" />
            <path data-part="eye-r" class="f-face" d="M71 49L58 51 60 56 70 55Z" />
            <rect data-part="pupil" class="f-red" x="35" y="50.5" width="4" height="4" />
            <rect data-part="eye-r" class="f-red" x="62" y="50.5" width="4" height="4" />
          </g>
        </g>
        <path data-part="eye-happy" class="s-face" fill="none" stroke-width="3.5" stroke-linecap="round" d="M57 54Q65 46 73 53" />
        <g data-part="eye-x" class="s-face" fill="none" stroke-width="3.5" stroke-linecap="square"><path d="M30 48l12 9M42 48L30 57" /><path d="M58 48l12 9M70 48L58 57" /></g>
        <g data-part="eye-closed" class="s-face" fill="none" stroke-width="3.5" stroke-linecap="round"><path d="M29 53h14" /><path d="M57 53h14" /></g>
        <path class="s-ink" fill="none" stroke-width="3" stroke-linecap="round" d="M30 73h40M36 80h28" />
        <path data-part="fold" class="f-dim s-ink" stroke-width="2" stroke-linejoin="round" d="M90 84L72 87 83 69Z" />
      </g>
      <g data-part="fx-err">
        <path data-part="shard-a" class="f-dim s-ink" stroke-width="2" stroke-linejoin="round" d="M84 8L90 84 22 90 62 52 56 34Z" />
        <path class="s-ink" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M84 8L56 34 62 52 22 90M56 34L38 38M62 52L80 58" />
      </g>
    </g>
    <g data-part="fx-wait">
      <g data-part="clock">
        <circle class="f-face s-ink" stroke-width="2.5" cx="80" cy="78" r="15" />
        <path class="s-ink" fill="none" stroke-width="2" stroke-linecap="round" d="M80 66v2M80 88v2M68 78h2M90 78h2" />
        <path data-part="hand" class="s-red" fill="none" stroke-width="2.5" stroke-linecap="round" d="M80 78V68" />
        <path class="s-ink" fill="none" stroke-width="2.5" stroke-linecap="round" d="M80 78l7 3" />
      </g>
    </g>
    <g data-part="fx-ok">
      <circle data-part="stamp" class="f-sel s-ink" stroke-width="2.5" cx="78" cy="76" r="17" />
      <path class="s-ink" fill="none" stroke-width="5" stroke-linecap="square" stroke-linejoin="miter" d="M69 76l6 6 11-13" />
      <path data-part="burst-s" class="f-face s-ink" stroke-width="1.5" stroke-linejoin="round" d="M14 20l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
    </g>
  {:else}
    <g data-part="stage">
      <polygon data-part="cut" class="f-red" points="2,84 96,66 98,80 4,100" />
      <g data-part="fx-run">
        <polygon data-part="cut-b" class="f-face" points="52,0 100,0 100,34" />
        <g data-part="speed" class="s-face" stroke-width="3" stroke-linecap="square" fill="none">
          <path d="M80 30h18" /><path d="M86 44h14" /><path d="M78 58h20" />
        </g>
      </g>
    </g>
    <g data-part="figure">
      <path class="s-face" fill="none" stroke-width="2.6" stroke-linecap="round" d="M46 78L45 90M45 90l-5 2M45 90l4 2M58 76L58 89M58 89l-5 2M58 89l4 2" />
      <path data-part="tail" class="f-ink s-face" stroke-width="2" stroke-linejoin="round" d="M68 66L93 84 84 89 62 78Z" />
      <path data-part="body" class="f-ink s-face" stroke-width="2.4" stroke-linejoin="round" d="M30 38Q20 62 40 78Q60 90 77 68Q86 54 74 42Q60 28 44 31Z" />
      <path data-part="belly" class="f-ink3" d="M40 56Q44 74 58 78Q50 66 48 54Z" />
      <path data-part="wing" class="f-ink2 s-face" stroke-width="2" stroke-linejoin="round" d="M50 44Q74 42 79 67Q58 77 42 62Q42 52 50 44Z" />
      <g data-part="head">
        <path data-part="beak" class="f-sel s-ink" stroke-width="2" stroke-linejoin="round" d="M22 30L5 38 22 43Z" />
        <circle class="f-ink s-face" stroke-width="2.4" cx="36" cy="35" r="16" />
        <path data-part="mask" class="f-red s-ink" stroke-width="1.6" stroke-linejoin="round" d="M20 29Q37 21 53 31L50 42Q37 36 22 43Z" />
        <g data-part="eyes">
          <g data-part="lids">
            <ellipse class="f-face" cx="33" cy="34.5" rx="5" ry="4.2" />
            <circle data-part="pupil" class="f-ink" cx="31.5" cy="35" r="2.2" />
          </g>
        </g>
        <path data-part="eye-happy" class="s-ink" fill="none" stroke-width="3" stroke-linecap="round" d="M27 36Q33 29 39 36" />
        <g data-part="eye-x" class="s-ink" fill="none" stroke-width="3" stroke-linecap="square"><path d="M28 31l9 8M37 31l-9 8" /></g>
        <path data-part="eye-closed" class="s-ink" fill="none" stroke-width="3" stroke-linecap="round" d="M27 35h12" />
      </g>
      <g data-part="fx-err">
        <path data-part="feather-a" class="f-ink2 s-face" stroke-width="1.6" stroke-linejoin="round" d="M64 30Q72 26 76 32Q70 36 62 36Z" />
        <path data-part="feather-b" class="f-ink2 s-face" stroke-width="1.6" stroke-linejoin="round" d="M56 52Q66 50 68 58Q60 62 54 58Z" />
        <path data-part="feather-c" class="f-ink2 s-face" stroke-width="1.6" stroke-linejoin="round" d="M20 62Q28 58 32 64Q26 70 18 68Z" />
      </g>
    </g>
    <g data-part="fx-wait">
      <g data-part="bubble">
        <path class="f-face s-ink" stroke-width="2.4" stroke-linejoin="round" d="M60 6H94V32H78L70 40 70 32H60Z" />
        <circle data-part="dot" class="f-ink" cx="68" cy="19" r="2.8" />
        <circle data-part="dot" class="f-ink" cx="77" cy="19" r="2.8" />
        <circle data-part="dot" class="f-ink" cx="86" cy="19" r="2.8" />
      </g>
    </g>
    <g data-part="fx-ok">
      <path data-part="burst" class="f-sel s-ink" stroke-width="2" stroke-linejoin="round" d="M82 4l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" />
      <path data-part="burst-s" class="f-face s-ink" stroke-width="1.5" stroke-linejoin="round" d="M14 18l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
    </g>
  {/if}

  {#if holding && pose}
    <g data-part="tool" transform="translate(70 2)">
      <path class="f-face s-ink" stroke-width="2.5" stroke-linejoin="round" d="M14 -4L30 12 14 28 -2 12Z" />
      <g class="f-ink-text" transform="translate(4.5 2.5) scale(0.95)"><PoseGlyph {pose} {run} /></g>
    </g>
  {/if}
</svg>
