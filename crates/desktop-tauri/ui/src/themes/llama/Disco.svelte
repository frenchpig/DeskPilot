<script lang="ts">
  import Marks from './Marks.svelte';

  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. Las partes (`data-part`) las mueve `mascot.css`. */
</script>

<svelte:options namespace="svg" />

<!-- Disco: un CD con cara. La cara no gira; solo el plástico (`disc`) que hay detrás de ella. -->
<ellipse data-part="shadow" cx="32" cy="61.4" rx="19" ry="2" fill="var(--m-ink)" opacity="0.28" />
<g data-part="notes" fill="none" stroke="var(--m-lcd-fg)" stroke-width="1.3" stroke-linecap="round">
  <g data-part="note-1" transform="translate(56 12)">
    <path d="M0 0V-7L4.6 -8.2V-1.4" />
    <ellipse cx="-1.4" cy="0.2" rx="1.9" ry="1.4" fill="var(--m-lcd-fg)" stroke="none" />
    <ellipse cx="3.2" cy="-1.2" rx="1.9" ry="1.4" fill="var(--m-lcd-fg)" stroke="none" />
  </g>
  <g data-part="note-2" transform="translate(50 6)">
    <path d="M0 0V-6" />
    <ellipse cx="-1.4" cy="0.2" rx="1.9" ry="1.4" fill="var(--m-lcd-fg)" stroke="none" />
  </g>
</g>
<g data-part="figure">
  <g data-part="disc">
    <circle cx="32" cy="32" r="27" fill="var(--m-disc)" stroke="var(--m-ink)" stroke-width="1.2" />
    <g data-part="grooves" fill="none" stroke="var(--m-ink)" stroke-width="0.6" opacity="0.28">
      <circle cx="32" cy="32" r="23" />
      <circle cx="32" cy="32" r="18.5" />
      <circle cx="32" cy="32" r="14" />
    </g>
    <path data-part="sheen-1" d="M32 32L45 9.5A26 26 0 0 1 54.5 19Z" fill="var(--m-sheen-a)" opacity="0.62" />
    <path data-part="sheen-2" d="M32 32L19 54.5A26 26 0 0 1 9.5 45Z" fill="var(--m-sheen-b)" opacity="0.62" />
    <path data-part="sheen-3" d="M32 32L9.5 19A26 26 0 0 1 19 9.5Z" fill="var(--m-paper)" opacity="0.3" />
    <path data-part="sheen-4" d="M32 32L54.5 45A26 26 0 0 1 45 54.5Z" fill="var(--m-paper)" opacity="0.3" />
  </g>
  <circle data-part="hub" cx="32" cy="32" r="7.6" fill="var(--m-hub)" stroke="var(--m-ink)" stroke-width="0.9" />
  <circle data-part="hole" cx="32" cy="32" r="2.7" fill="var(--m-lcd-bg)" stroke="var(--m-ink)" stroke-width="0.6" />
  <g data-part="eye-l">
    <circle cx="18.6" cy="29.6" r="4.2" fill="var(--m-paper)" stroke="var(--m-ink)" stroke-width="0.9" />
    <circle data-part="pupil" cx="19.2" cy="30.2" r="1.9" fill="var(--m-ink)" />
    <ellipse data-part="lid" cx="18.6" cy="29.6" rx="4.5" ry="4.5" fill="var(--m-disc)" />
    <path data-part="eye-closed" d="M14.6 29.4Q18.6 33.4 22.6 29.4" stroke="var(--m-ink)" stroke-width="1.3" stroke-linecap="round" fill="none" />
    <path data-part="eye-happy" d="M14.6 31.4Q18.6 26.4 22.6 31.4" stroke="var(--m-ink)" stroke-width="1.3" stroke-linecap="round" fill="none" />
    <path data-part="eye-x" d="M15.4 26.4L21.8 32.8M21.8 26.4L15.4 32.8" stroke="var(--m-ink)" stroke-width="1.4" stroke-linecap="round" fill="none" />
  </g>
  <g data-part="eye-r">
    <circle cx="45.4" cy="29.6" r="4.2" fill="var(--m-paper)" stroke="var(--m-ink)" stroke-width="0.9" />
    <circle data-part="pupil" cx="46" cy="30.2" r="1.9" fill="var(--m-ink)" />
    <ellipse data-part="lid" cx="45.4" cy="29.6" rx="4.5" ry="4.5" fill="var(--m-disc)" />
    <path data-part="eye-closed" d="M41.4 29.4Q45.4 33.4 49.4 29.4" stroke="var(--m-ink)" stroke-width="1.3" stroke-linecap="round" fill="none" />
    <path data-part="eye-happy" d="M41.4 31.4Q45.4 26.4 49.4 31.4" stroke="var(--m-ink)" stroke-width="1.3" stroke-linecap="round" fill="none" />
    <path data-part="eye-x" d="M42.2 26.4L48.6 32.8M48.6 26.4L42.2 32.8" stroke="var(--m-ink)" stroke-width="1.4" stroke-linecap="round" fill="none" />
  </g>
  <g stroke="var(--m-ink)" stroke-width="1.5" stroke-linecap="round" fill="none">
    <path data-part="mouth-flat" d="M26 45.6H38" />
    <path data-part="mouth-smile" d="M25.6 43.6Q32 50 38.4 43.6" />
    <path data-part="mouth-frown" d="M25.6 48Q32 41.6 38.4 48" />
    <ellipse data-part="mouth-o" cx="32" cy="45.4" rx="3" ry="2.4" fill="var(--m-ink)" />
  </g>
  <path data-part="crack" d="M37 6.5L33.2 17L39.4 22.4L34.2 31L40.6 37L35.8 46L41.4 58" stroke="var(--m-ink)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="none" />
  <path data-part="star" transform="translate(54 53)" d="M0 -5L1.3 -1.3L5 0L1.3 1.3L0 5L-1.3 1.3L-5 0L-1.3 -1.3Z" fill="var(--m-lcd-fg)" />
</g>
<Marks />
