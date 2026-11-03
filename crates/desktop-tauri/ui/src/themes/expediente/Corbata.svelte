<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Corbata: la del detective, con cara. Las partes (`data-part`) las mueve `mascot.css` según `data-state`. -->
<g data-part="figure">
  <g data-part="collar" stroke="var(--m-ink)" stroke-width="1.1" stroke-linejoin="round" fill="var(--m-paper)">
    <path data-part="neckband" d="M15 8 Q50 3 85 8 L85 14 Q50 9 15 14 Z" />
    <path data-part="collar-l" d="M15 11 L46 15 L40 32 Z" />
    <path data-part="collar-r" d="M85 11 L54 15 L60 32 Z" />
  </g>

  <g data-part="tie">
    <g data-part="blade-g">
      <path data-part="blade" d="M45.5 30 L54.5 30 L67 76 L50 91 L33 76 Z" fill="var(--m-tie)" stroke="var(--m-ink)" stroke-width="1" stroke-linejoin="round" />
      <path data-part="stripes" d="M36 70 L50 80 L64 70 M39 77 L50 85 L61 77" stroke="var(--m-ochre)" stroke-width="2.2" stroke-linecap="butt" stroke-linejoin="miter" fill="none" />
      <g data-part="eyes">
        <g data-part="eye-l">
          <ellipse cx="45" cy="54" rx="3" ry="2.5" fill="var(--m-paper)" />
          <circle data-part="pupil" cx="45.4" cy="54.2" r="1.3" fill="var(--m-ink)" />
          <ellipse data-part="lid" cx="45" cy="54" rx="3.3" ry="2.8" fill="var(--m-tie)" />
        </g>
        <g data-part="eye-r">
          <ellipse cx="55" cy="54" rx="3" ry="2.5" fill="var(--m-paper)" />
          <circle data-part="pupil" cx="55.4" cy="54.2" r="1.3" fill="var(--m-ink)" />
          <ellipse data-part="lid" cx="55" cy="54" rx="3.3" ry="2.8" fill="var(--m-tie)" />
        </g>
      </g>
      <path data-part="brows" d="M41 49.5 L48 51 M59 49.5 L52 51" stroke="var(--m-ink)" stroke-width="1.3" stroke-linecap="round" fill="none" />
      <path data-part="mouth-flat" d="M46.5 63.5 H53.5" stroke="var(--m-paper)" stroke-width="1.4" stroke-linecap="round" fill="none" />
      <path data-part="mouth-smile" d="M45.5 62.5 Q50 67 54.5 62.5" stroke="var(--m-paper)" stroke-width="1.4" stroke-linecap="round" fill="none" />
      <path data-part="mouth-frown" d="M45.5 65 Q50 60.5 54.5 65" stroke="var(--m-paper)" stroke-width="1.4" stroke-linecap="round" fill="none" />
      <g data-part="cigarette">
        <rect x="52" y="62.2" width="17" height="2.6" rx="1.1" fill="var(--m-paper)" />
        <rect x="52" y="62.2" width="4" height="2.6" rx="1" fill="var(--m-ochre)" />
        <circle data-part="ember" cx="69.4" cy="63.5" r="1.7" fill="var(--m-amber)" />
      </g>
    </g>
    <path data-part="knot" d="M42.5 17 Q50 13.5 57.5 17 L55.5 31 Q50 34 44.5 31 Z" fill="var(--m-tie)" stroke="var(--m-ink)" stroke-width="1" stroke-linejoin="round" />
    <path data-part="knot-fold" d="M46 19 Q50 22 54 19 M47 25 Q50 27.5 53 25" stroke="var(--m-ink)" stroke-width="1" stroke-linecap="round" opacity="0.55" fill="none" />
    <rect data-part="pin" x="43.5" y="40.5" width="13" height="2.2" rx="0.8" fill="var(--m-ochre)" stroke="var(--m-ink)" stroke-width="0.5" />
  </g>

  <g data-part="smoke" stroke="var(--m-paper)" stroke-width="1.6" stroke-linecap="round" fill="none">
    <path data-part="wisp-1" d="M69.5 59 q-4.5 -5 0 -9.5 q4.5 -4.5 0 -9.5" />
    <path data-part="wisp-2" d="M73.5 57 q4 -5 0 -9 q-4 -4 0 -8.5" />
    <path data-part="wisp-3" d="M66 56 q-3.5 -4.5 0 -8 q3.5 -3.5 0 -7.5" />
  </g>
</g>

<g data-part="dice">
  <g data-part="die-a">
    <g transform="rotate(14 70 82)">
      <rect x="62" y="74" width="17" height="17" rx="3.2" fill="var(--m-wine)" stroke="var(--m-ink)" stroke-width="1" />
      <circle cx="70.5" cy="82.5" r="2.1" fill="var(--m-paper)" />
    </g>
  </g>
  <g data-part="die-b">
    <g transform="rotate(-16 86 70)">
      <rect x="79" y="62" width="16" height="16" rx="3" fill="var(--m-wine)" stroke="var(--m-ink)" stroke-width="1" />
      <circle cx="87" cy="70" r="2" fill="var(--m-paper)" />
    </g>
  </g>
</g>
<g data-part="stamp">
  <g transform="rotate(-7 50 93)">
    <rect x="9" y="86.5" width="82" height="12" rx="1.5" fill="var(--m-night)" stroke="var(--m-red)" stroke-width="1.4" />
    <path d="M16 92.5 H84" stroke="var(--m-red)" stroke-width="3.4" stroke-dasharray="5 2.2" opacity="0.85" fill="none" />
  </g>
</g>

<path data-part="mark-ok" d="M80 22 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6 z M20 36 l1 2.8 2.8 1 -2.8 1 -1 2.8 -1 -2.8 -2.8 -1 2.8 -1 z" fill="var(--m-ochre)" />
