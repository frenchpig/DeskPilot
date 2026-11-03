<script lang="ts">
  import { mascotRun } from './mascot-run.svelte.ts';
  import type { FigureProps, MascotSize } from './mascot.ts';
  import { thinkingState } from './thinking-state.ts';
  import '../../themes/glass/thinking-orb.css';

  /**
   * La mascota de Neo Wiwo es el Thinking Orb de neo.wiwo.me (el del login de ops).
   * Las tres entradas del catálogo son el mismo orbe a distinta presencia.
   */
  let { kind = 'orb', mood, pose = null, size = 'md' }: FigureProps = $props();
  /** Solo el orbe de una operación en curso se anima: el histórico y el reposo quedan estáticos. */
  const run = $derived(mascotRun.running && mood === 'running');
  const thinking = $derived(thinkingState(mood, pose));
  const figure = $derived(kind === 'prism' || kind === 'lens' ? kind : 'orb');
  const ancho = $derived(ANCHO[figure][size]);
  const tamano = $derived(size === 'md' && figure === 'prism' ? 'grande' : size === 'xs' || figure === 'lens' ? 'chico' : 'medio');

  const SPARKS = [
    { '--sx': '70%', '--sy': '18%', '--spark-size': 'calc(6 * var(--orbe-u))', '--spark-color': 'rgba(248, 250, 215, .92)', '--spark-speed': '5600ms', '--spark-delay': '-900ms' },
    { '--sx': '25%', '--sy': '72%', '--spark-size': 'calc(4 * var(--orbe-u))', '--spark-color': 'rgba(66, 66, 255, .92)', '--spark-speed': '6800ms', '--spark-delay': '-2400ms' },
    { '--sx': '79%', '--sy': '68%', '--spark-size': 'calc(8 * var(--orbe-u))', '--spark-color': 'rgba(59, 255, 0, .9)', '--spark-speed': '6200ms', '--spark-delay': '-1800ms' },
    { '--sx': '34%', '--sy': '24%', '--spark-size': 'calc(3 * var(--orbe-u))', '--spark-color': 'rgba(248, 250, 215, .72)', '--spark-speed': '7400ms', '--spark-delay': '-3100ms' },
  ] as const;

  $effect(() => mascotRun.watch());
</script>

<span
  class="gm orbe-wiwo orbe-{tamano}"
  class:orbe-quieto={!run}
  aria-hidden="true"
  data-kind={figure}
  data-state={mood}
  data-thinking-state={thinking}
  data-run={run}
  data-size={size}
  data-pose={pose}
  style="--orbe-ancho: {ancho}"
>
  <span class="orbe-escenario">
    <span class="orb-state-field">
      <span class="orb-state-ring"></span>
      <span class="orb-state-ring alt"></span>
      <span class="orb-scan-line"></span>
      <span class="orb-output-trail one"></span>
      <span class="orb-output-trail two"></span>
      <span class="orb-output-trail three"></span>
      <span class="orb-success-burst"></span>
      <span class="orb-retry-notch"></span>
    </span>
    <span class="wiwo-thinking-orb">
      <span class="orb-pulse"></span>
      <span class="orb-pulse"></span>
      <span class="orb-pulse"></span>
      <span class="orb-liquid-veil"></span>
      <span class="orb-caustic"></span>
      <span class="orb-light-field"></span>
      <span class="orb-aurora orb-aurora-one"></span>
      <span class="orb-aurora orb-aurora-two"></span>
      <span class="orb-aurora orb-aurora-three"></span>
      <span class="orb-rim"></span>
      <span class="orb-core"></span>
      <span class="orb-glint"></span>
    </span>
    <span class="orb-particle orb-particle-uno"></span>
    <span class="orb-particle orb-particle-dos"></span>
    <span class="orb-particle orb-particle-tres"></span>
    {#each SPARKS as spark, i (i)}
      <span class="orb-spark" style={Object.entries(spark).map(([k, v]) => `${k}:${v}`).join(';')}></span>
    {/each}
  </span>
</span>

<style>
  @layer components {
    .gm {
      display: block;
      flex: none;
      overflow: visible;
      user-select: none;
    }
    /* En lienzo claro el campo de luz se lava: un poco más de saturación lo acerca al orbe del login. */
    .orbe-wiwo.gm { filter: saturate(1.22) contrast(1.08); }
  }
</style>

<script lang="ts" module>
  /** Presencia del orbe por figura y por hueco (pie, cabecera, chat). */
  const ANCHO: Readonly<Record<'orb' | 'prism' | 'lens', Record<MascotSize, string>>> = {
    lens: { md: '48px', sm: '32px', xs: '24px' },
    orb: { md: '64px', sm: '40px', xs: '28px' },
    prism: { md: '80px', sm: '52px', xs: '36px' },
  };
</script>
