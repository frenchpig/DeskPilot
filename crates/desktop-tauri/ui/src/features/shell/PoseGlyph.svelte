<svelte:options namespace="svg" />

<script lang="ts">
  import type { MascotPose } from './mascot.ts';

  /**
   * Utensilio de la pose según la herramienta en curso (lupa, lápiz, terminal, ramas, globo, puntos), dibujado en una
   * caja de 20x20 con el color del texto actual. Lo usan las mascotas de SVG; las ASCII traen su propio dibujo.
   * Se mueve solo con transform/opacity y solo si `run` es verdadero.
   */
  interface Props { pose: MascotPose; run: boolean }
  let { pose, run }: Props = $props();
</script>

{#if pose !== 'ready'}
  <g class="pg" data-pose={pose} data-run={run} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    {#if pose === 'search'}
      <g class="pg__a"><circle cx="8.5" cy="8.5" r="5" /><path d="M12.5 12.5 L17 17" /></g>
    {:else if pose === 'edit'}
      <g class="pg__a"><path d="M4 16 L5 12 L14 3 L17 6 L8 15 Z" /><path d="M12 5 L15 8" /></g>
    {:else if pose === 'shell'}
      <path d="M3 5 L9 10 L3 15" /><path class="pg__cursor" d="M11 16 H17" />
    {:else if pose === 'spawn'}
      <g class="pg__a"><circle cx="10" cy="4" r="2" /><circle cx="4" cy="16" r="2" /><circle cx="16" cy="16" r="2" /><path d="M10 6 V10 M10 10 L4.6 14.2 M10 10 L15.4 14.2" /></g>
    {:else if pose === 'web'}
      <g class="pg__a"><circle cx="10" cy="10" r="7" /><path d="M3 10 H17 M10 3 C6 7 6 13 10 17 C14 13 14 7 10 3" /></g>
    {:else}
      <g stroke="none" fill="currentColor"><circle class="pg__dot" cx="4" cy="10" r="1.8" /><circle class="pg__dot pg__dot--b" cx="10" cy="10" r="1.8" /><circle class="pg__dot pg__dot--c" cx="16" cy="10" r="1.8" /></g>
    {/if}
  </g>
{/if}

<style>
  @layer components {
    .pg * { transform-box: fill-box; transform-origin: center; }
    .pg[data-run='true'][data-pose='search'] .pg__a { animation: pg-sweep 1.6s ease-in-out infinite; }
    .pg[data-run='true'][data-pose='edit'] .pg__a { animation: pg-write 0.9s ease-in-out infinite; }
    .pg[data-run='true'][data-pose='spawn'] .pg__a { animation: pg-pulse 1.4s ease-in-out infinite; }
    .pg[data-run='true'][data-pose='web'] .pg__a { animation: pg-spin 4s linear infinite; }
    .pg[data-run='true'] .pg__cursor { animation: pg-blink 1s steps(1) infinite; }
    .pg[data-run='true'] .pg__dot { animation: pg-dot 1.2s ease-in-out infinite; }
    .pg[data-run='true'] .pg__dot--b { animation-delay: 0.2s; }
    .pg[data-run='true'] .pg__dot--c { animation-delay: 0.4s; }

    @keyframes pg-sweep { 0%, 100% { transform: translateX(-2px); } 50% { transform: translateX(2px); } }
    @keyframes pg-write { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg) translateY(1px); } }
    @keyframes pg-pulse { 50% { transform: scale(1.12); } }
    @keyframes pg-spin { to { transform: rotate(360deg); } }
    @keyframes pg-blink { 50% { opacity: 0; } }
    @keyframes pg-dot { 0%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
  }
</style>
