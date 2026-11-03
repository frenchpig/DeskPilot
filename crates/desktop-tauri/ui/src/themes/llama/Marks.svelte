<script lang="ts">
  /**
   * Fragmento SVG sin estado con las tres marcas de estado en una ventana LCD (arriba a la izquierda de la figura):
   * PAUSE en puntos para la espera, un visto para el éxito y una cruz para el error. `mascot.css` enciende la que
   * toca según `data-state`; el resto queda en `opacity: 0`.
   */
</script>

<svelte:options namespace="svg" />

<g data-part="mark-waiting">
  <rect width="34.5" height="13.5" rx="1.2" fill="var(--m-lcd-bg)" />
  <path
    fill="var(--m-lcd-fg)"
    d="M3 3h1.5v1.5h-1.5zM4.5 3h1.5v1.5h-1.5zM6 3h1.5v1.5h-1.5zM3 4.5h1.5v1.5h-1.5zM6 4.5h1.5v1.5h-1.5zM3 6h1.5v1.5h-1.5zM4.5 6h1.5v1.5h-1.5zM6 6h1.5v1.5h-1.5zM3 7.5h1.5v1.5h-1.5zM3 9h1.5v1.5h-1.5zM9 3h1.5v1.5h-1.5zM10.5 3h1.5v1.5h-1.5zM12 3h1.5v1.5h-1.5zM9 4.5h1.5v1.5h-1.5zM12 4.5h1.5v1.5h-1.5zM9 6h1.5v1.5h-1.5zM10.5 6h1.5v1.5h-1.5zM12 6h1.5v1.5h-1.5zM9 7.5h1.5v1.5h-1.5zM12 7.5h1.5v1.5h-1.5zM9 9h1.5v1.5h-1.5zM12 9h1.5v1.5h-1.5zM15 3h1.5v1.5h-1.5zM18 3h1.5v1.5h-1.5zM15 4.5h1.5v1.5h-1.5zM18 4.5h1.5v1.5h-1.5zM15 6h1.5v1.5h-1.5zM18 6h1.5v1.5h-1.5zM15 7.5h1.5v1.5h-1.5zM18 7.5h1.5v1.5h-1.5zM15 9h1.5v1.5h-1.5zM16.5 9h1.5v1.5h-1.5zM18 9h1.5v1.5h-1.5zM21 3h1.5v1.5h-1.5zM22.5 3h1.5v1.5h-1.5zM24 3h1.5v1.5h-1.5zM21 4.5h1.5v1.5h-1.5zM21 6h1.5v1.5h-1.5zM22.5 6h1.5v1.5h-1.5zM24 6h1.5v1.5h-1.5zM24 7.5h1.5v1.5h-1.5zM21 9h1.5v1.5h-1.5zM22.5 9h1.5v1.5h-1.5zM24 9h1.5v1.5h-1.5zM27 3h1.5v1.5h-1.5zM28.5 3h1.5v1.5h-1.5zM30 3h1.5v1.5h-1.5zM27 4.5h1.5v1.5h-1.5zM27 6h1.5v1.5h-1.5zM28.5 6h1.5v1.5h-1.5zM30 6h1.5v1.5h-1.5zM27 7.5h1.5v1.5h-1.5zM27 9h1.5v1.5h-1.5zM28.5 9h1.5v1.5h-1.5zM30 9h1.5v1.5h-1.5z"
  />
</g>
<g data-part="mark-ok">
  <rect width="20" height="13.5" rx="1.2" fill="var(--m-lcd-bg)" />
  <path d="M4.5 7.2L8.4 10.6L15.6 3" stroke="var(--m-lcd-fg)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none" />
</g>
<g data-part="mark-error">
  <rect width="20" height="13.5" rx="1.2" fill="var(--m-lcd-bg)" />
  <path d="M5.5 3.5L14.5 10M14.5 3.5L5.5 10" stroke="var(--m-err)" stroke-width="2.2" stroke-linecap="round" fill="none" />
</g>
