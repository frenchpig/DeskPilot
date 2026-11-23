<script lang="ts">
  /** Contador de permisos y preguntas pendientes de una sesión (pestaña y árbol). Colores y forma salen de tokens de la piel. */
  let { count }: { count: number } = $props();
</script>

{#if count > 0}
  <span class="badge num" data-role="dot" aria-label="{count} {count === 1 ? 'pendiente' : 'pendientes'}">{count}</span>
{/if}

<style>
  @layer components {
    .badge { flex: none; min-width: 1.6em; padding: 0 5px; font-size: var(--fs-1); line-height: 1.5; text-align: center; font-weight: 700; color: var(--pending-fg); background: var(--pending-bg); border-radius: var(--chip-radius); }
  }
</style>
