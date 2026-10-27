<script lang="ts">
  /** Marcador de carga con la forma del contenido final. Solo anima `transform` (barrido) y se detiene sin movimiento. */
  interface Props {
    /** Filas de texto que imita. */
    lines?: number;
    /** Etiqueta accesible del estado de carga. */
    label?: string;
  }
  let { lines = 3, label = 'Cargando' }: Props = $props();
  const widths = [92, 78, 86, 64, 90, 70];
</script>

<div class="skeleton" role="status" aria-label={label}>
  {#each Array.from({ length: lines }, (_, i) => i) as i}
    <span class="skeleton__line" style:width="{widths[i % widths.length]}%"></span>
  {/each}
</div>

<style>
  @layer components {
    .skeleton { display: grid; gap: var(--space-2); padding: var(--space-3) 0; }
    .skeleton__line { position: relative; display: block; height: 0.9em; overflow: hidden; background: var(--surface-3); border-radius: var(--chip-radius); }
    .skeleton__line::after {
      content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, var(--hover-overlay), transparent);
      transform: translateX(-100%); animation: skeleton-sweep 1.4s ease-in-out infinite;
    }
    @keyframes skeleton-sweep { to { transform: translateX(100%); } }
  }
</style>
