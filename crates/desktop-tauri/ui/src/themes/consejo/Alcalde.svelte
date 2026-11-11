<svelte:options namespace="svg" />

<script lang="ts">
  import type { MascotState } from '../../features/shell/mascot.ts';

  /**
   * Alcalde de busto con banda, dentro de una ficha circular con el perfil de la ciudad. El sombrero, la cara y los
   * accesorios cambian por estado: chistera en reposo, casco de obra al trabajar, interrogación al esperar, confeti al
   * terminar y manos a la cara con llamas al fallar; detenida es el reposo con ojos cerrados (`mascot.css` la apaga).
   * Fragmento SVG sin estado: lo monta `Mascot.svelte`.
   */
  let { mood }: { mood: MascotState } = $props();

  const hardHat = $derived(mood === 'running');
  const eyesShut = $derived(mood === 'ok' || mood === 'killed');
  const look = $derived(mood === 'running' ? [-1.2, 0.8] : mood === 'waiting' ? [1.5, -0.6] : [0, 0]);
  const CONFETTI = [
    { x: 24, c: '#f2b705' }, { x: 33, c: '#d8352e' }, { x: 42, c: '#3ee06a' }, { x: 51, c: '#2f5fd0' },
    { x: 60, c: '#f2b705' }, { x: 69, c: '#d8352e' }, { x: 77, c: '#3ee06a' }, { x: 29, c: '#2f5fd0' },
  ];
</script>

<defs>
  <clipPath id="cn-seal"><circle cx="50" cy="50" r="46" /></clipPath>
</defs>

<ellipse data-part="shadow" cx="50" cy="97" rx="30" ry="2.6" fill="#000" />
<circle cx="50" cy="50" r="47" fill="#cfe3f2" />

<g clip-path="url(#cn-seal)">
  <rect data-part="sky-alarm" width="100" height="100" fill="#ff6a1a" opacity="0" />
  <g data-part="skyline" fill="#a3b6c9" stroke="#7f93a8" stroke-width="1">
    <rect x="6" y="52" width="13" height="40" /><rect x="21" y="42" width="11" height="50" /><rect x="68" y="46" width="12" height="46" /><rect x="82" y="56" width="13" height="36" />
  </g>
  <rect y="86" width="100" height="14" fill="#8fc27f" />

  <g data-part="torso">
    <path d="M10 100C10 79 27 72 50 72S90 79 90 100Z" fill="#152e74" stroke="#0b1a45" stroke-width="1.6" />
    <path d="M41 72L50 88L59 72Z" fill="#f7f7f2" stroke="#1d1f27" stroke-width="1.2" stroke-linejoin="round" />
    <path d="M41 72L36 80L43 83L50 88ZM59 72L64 80L57 83L50 88Z" fill="#1d3f9a" stroke="#0b1a45" stroke-width="1.2" stroke-linejoin="round" />
    <path d="M48.4 77H51.6L53.2 93L50 97L46.8 93Z" fill="#d8352e" stroke="#7a1a16" stroke-width="1" stroke-linejoin="round" />
    <path d="M25 77L35 73L80 95L70 99Z" fill="#f2b705" stroke="#6b4e00" stroke-width="1.4" stroke-linejoin="round" />
    <circle cx="68" cy="90" r="4.6" fill="#d8352e" stroke="#7a1a16" stroke-width="1.2" />
    <circle cx="68" cy="90" r="1.8" fill="#f2b705" />
  </g>

  <g data-part="head">
    <rect x="44.5" y="62" width="11" height="12" fill="#d9a07c" />
    <circle cx="33.4" cy="47" r="3.6" fill="#f2bd98" stroke="#1d1f27" stroke-width="1.4" />
    <circle cx="66.6" cy="47" r="3.6" fill="#f2bd98" stroke="#1d1f27" stroke-width="1.4" />
    <ellipse cx="50" cy="46" rx="17" ry="19" fill="#f2bd98" stroke="#1d1f27" stroke-width="1.8" />
    <path d="M33.4 42C32.6 31 40 26.6 50 26.6S67.4 31 66.6 42C63.4 36.4 57.4 33.6 50 33.6S36.6 36.4 33.4 42Z" fill="#8a8f98" stroke="#1d1f27" stroke-width="1.2" stroke-linejoin="round" />
    <ellipse cx="50" cy="50.4" rx="2.6" ry="3.1" fill="#e2a07a" />

    <g data-part="brows" fill="none" stroke="#3b2a1a" stroke-width="2" stroke-linecap="round">
      {#if mood === 'error'}<path d="M39.5 38.6L47 36.4M53 36.4L60.5 38.6" />
      {:else if mood === 'waiting'}<path d="M39.5 37Q43.5 33.6 47.5 37M53 37.4L60.5 36.4" />
      {:else if mood === 'ok'}<path d="M39.5 38Q43.5 34 47.5 38M52.5 38Q56.5 34 60.5 38" />
      {:else}<path d="M39.5 38.4Q43.5 36.4 47.5 38.4M52.5 38.4Q56.5 36.4 60.5 38.4" />{/if}
    </g>
    <g data-part="eyes">
      {#each [43.5, 56.5] as x (x)}
        {#if eyesShut}
          <path d="M{x - 3.6} 44.4Q{x} {mood === 'ok' ? 40.6 : 47.4} {x + 3.6} 44.4" fill="none" stroke="#1d1f27" stroke-width="1.9" stroke-linecap="round" />
        {:else}
          <g data-part="eye">
            <ellipse cx={x} cy="44.2" rx={mood === 'error' ? 4 : 3.4} ry={mood === 'error' ? 4.4 : 3.7} fill="#fff" stroke="#1d1f27" stroke-width="1.2" />
            <circle cx={x + look[0]} cy={44.4 + look[1]} r={mood === 'error' ? 1.2 : 1.8} fill="#1d1f27" />
          </g>
        {/if}
      {/each}
    </g>

    <path d="M40 55.4C44 52.2 48 54.4 50 55.4C52 54.4 56 52.2 60 55.4C57 59.6 52 57.6 50 57.6C48 57.6 43 59.6 40 55.4Z" fill="#5a3a22" stroke="#33200f" stroke-width="0.9" stroke-linejoin="round" />
    <g data-part="mouth" stroke="#1d1f27" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      {#if mood === 'ok'}<path d="M43.5 60.4Q50 69 56.5 60.4Z" fill="#7a1f1f" />
      {:else if mood === 'error'}<path d="M44 65.4Q50 60.4 56 65.4" fill="none" />
      {:else if mood === 'waiting'}<path d="M46.4 62.6H53.6" fill="none" />
      {:else if mood === 'killed'}<path d="M45 62.6H55" fill="none" />
      {:else}<path d="M44.4 61.4Q50 65.8 55.6 61.4" fill="none" />{/if}
    </g>

    <g data-part="hat">
      {#if hardHat}
        <path d="M32.6 33C32.6 19.6 40.6 14.6 50 14.6S67.4 19.6 67.4 33Z" fill="#f2b705" stroke="#6b4e00" stroke-width="1.6" stroke-linejoin="round" />
        <rect x="29.6" y="31.6" width="40.8" height="4.4" rx="1.6" fill="#f2b705" stroke="#6b4e00" stroke-width="1.4" />
        <rect x="47" y="14.6" width="6" height="17" fill="#d99f00" />
        <circle cx="50" cy="24.6" r="2.6" fill="#fff6c4" stroke="#6b4e00" stroke-width="1" />
      {:else}
        <ellipse cx="50" cy="31.4" rx="20" ry="4.2" fill="#10215a" stroke="#0b1a45" stroke-width="1.4" />
        <rect x="36" y="11" width="28" height="20.4" fill="#152e74" stroke="#0b1a45" stroke-width="1.4" />
        <rect x="36" y="24.4" width="28" height="5" fill="#f2b705" stroke="#6b4e00" stroke-width="1" />
        <ellipse cx="50" cy="11" rx="14" ry="2.8" fill="#1d3f9a" stroke="#0b1a45" stroke-width="1.2" />
      {/if}
    </g>
  </g>

  {#if mood === 'waiting'}
    <g data-part="ask">
      <circle cx="76" cy="24" r="10" fill="#fff" stroke="#1d1f27" stroke-width="1.6" />
      <path d="M71.8 21.4C71.8 16.6 80.2 16.6 80.2 21.4C80.2 24.6 76 24.6 76 28.4" fill="none" stroke="#1d1f27" stroke-width="2" stroke-linecap="round" />
      <circle cx="76" cy="31.6" r="1.3" fill="#1d1f27" />
    </g>
  {/if}

  {#if mood === 'ok'}
    <g data-part="confetti">
      {#each CONFETTI as c, i (i)}<rect data-part="c{i + 1}" x={c.x} y="10" width="3.6" height="5.6" rx="0.8" fill={c.c} stroke="#1d1f27" stroke-width="0.6" />{/each}
    </g>
  {/if}

  {#if mood === 'error'}
    <g data-part="fire" transform="translate(-6 28) scale(0.7)">
      <g data-part="flame-main"><path d="M26 74c-9-3-12-12-5-21 2 5 5 6 6 4-1-7 2-12 6-18 0 7 4 10 6 15 3-3 3-6 2-9 7 6 8 16 1 23-4 4-10 6-16 6z" fill="#ff7a1a" stroke="#7a2a00" stroke-width="1.4" stroke-linejoin="round" /><path d="M27 72c-4-2-5-7-3-11 2 3 3 3 4 1 0-4 2-7 4-9 0 4 3 6 3 9 1-1 2-3 1-4 3 4 3 9-1 12-2 2-5 3-8 2z" fill="#ffd23a" /></g>
    </g>
    <g data-part="smoke" fill="#6e717a" stroke="#4b4f5a" stroke-width="1">
      <circle data-part="smoke-a" cx="22" cy="58" r="4.4" opacity="0.7" /><circle data-part="smoke-b" cx="27" cy="50" r="3.4" opacity="0.55" />
    </g>
    <path data-part="sweat" d="M70 36C67.6 40 67 42.4 69 44C71 42.6 71.8 40.2 70 36Z" fill="#7ec8f2" stroke="#1d1f27" stroke-width="1" stroke-linejoin="round" />
    <g data-part="hands" fill="#f2bd98" stroke="#1d1f27" stroke-width="1.4">
      <circle data-part="hand-l" cx="28.6" cy="58" r="5" /><circle data-part="hand-r" cx="71.4" cy="58" r="5" />
    </g>
  {/if}
</g>

<circle cx="50" cy="50" r="46" fill="none" stroke="#1d1f27" stroke-width="2.6" />
