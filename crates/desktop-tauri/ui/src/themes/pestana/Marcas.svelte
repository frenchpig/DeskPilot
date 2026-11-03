<script lang="ts">
  /** Fragmento SVG sin estado: marcas de estado que comparten las tres figuras (espera, éxito, error). */
</script>

<svelte:options namespace="svg" />

<!-- Se muestran por `[data-state]` desde `mascot.css`; en reposo están a opacidad 0. -->
<g data-part="mark-waiting">
  <path d="M62 6H94V22H80L73 28V22H62Z" fill="var(--m-screen)" stroke="var(--m-ink)" />
  <g fill="var(--m-ink)">
    <circle data-part="dot-1" cx="69" cy="14" r="2" />
    <circle data-part="dot-2" cx="78" cy="14" r="2" />
    <circle data-part="dot-3" cx="87" cy="14" r="2" />
  </g>
</g>
<path data-part="mark-ok" d="M68 18L76 26L92 7" stroke="var(--m-green)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none" />
<g data-part="mark-error">
  <path d="M72 1H86L95 10V22L86 31H72L63 22V10Z" fill="var(--m-red)" stroke="var(--m-ink)" />
  <path d="M72 9L86 23M86 9L72 23" stroke="#fff" stroke-width="4.2" stroke-linecap="round" />
</g>
