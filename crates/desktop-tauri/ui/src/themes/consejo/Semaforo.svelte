<svelte:options namespace="svg" />

<script lang="ts">
  /**
   * Semáforo de tres luces. En verde trabaja o descansa, en ámbar espera el voto del pleno, en rojo avisa del error y apagado
   * queda detenido. Las luces encendidas, la marca de espera, las alarmas y las chispas se muestran u ocultan desde
   * `mascot.css` según `data-state`. Fragmento SVG sin estado: lo monta `Mascot.svelte`.
   */
</script>

<ellipse data-part="shadow" cx="50" cy="95" rx="26" ry="3.6" fill="#000" />

<g data-part="mast">
  <rect x="46" y="70" width="8" height="24" fill="#4b4f5a" stroke="#1d1f27" stroke-width="1.6" />
  <rect x="35" y="89" width="30" height="6" rx="1" fill="#6a6f7a" stroke="#1d1f27" stroke-width="1.6" />

  <g data-part="box">
    <rect x="29" y="3" width="42" height="70" rx="7" fill="#f2b705" stroke="#1d1f27" stroke-width="2.4" />
    <rect x="33.5" y="7.5" width="33" height="61" rx="4" fill="#2a2d36" />

    <path data-part="visor" d="M38 17Q50 6 62 17Z" fill="#f2b705" stroke="#1d1f27" stroke-width="1.4" stroke-linejoin="round" />
    <path data-part="visor" d="M38 35Q50 24 62 35Z" fill="#f2b705" stroke="#1d1f27" stroke-width="1.4" stroke-linejoin="round" />
    <path data-part="visor" d="M38 53Q50 42 62 53Z" fill="#f2b705" stroke="#1d1f27" stroke-width="1.4" stroke-linejoin="round" />

    <circle cx="50" cy="23" r="7.5" fill="#5a1c1c" />
    <circle cx="50" cy="41" r="7.5" fill="#5a4410" />
    <circle cx="50" cy="59" r="7.5" fill="#1c4a2a" />

    <g data-part="lit-red"><circle cx="50" cy="23" r="7.5" fill="#ff4a3a" /><circle cx="47.6" cy="20.6" r="2" fill="#fff" opacity="0.55" /></g>
    <g data-part="lit-amber"><circle cx="50" cy="41" r="7.5" fill="#ffc53a" /><circle cx="47.6" cy="38.6" r="2" fill="#fff" opacity="0.55" /></g>
    <g data-part="lit-green"><circle cx="50" cy="59" r="7.5" fill="#3ee06a" /><circle cx="47.6" cy="56.6" r="2" fill="#fff" opacity="0.55" /></g>
    <path data-part="check" d="M45.4 59.2l3.4 3.6 6-7.2" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    <path data-part="cross" d="M45.6 18.6l8.8 8.8M54.4 18.6l-8.8 8.8" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none" />
    <path data-part="crack" d="M32 26l5 6-4 5 5 7" stroke="#1d1f27" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
  </g>
</g>

<circle data-part="alarm" cx="50" cy="23" r="9" fill="none" stroke="#ff4a3a" stroke-width="2.2" />

<g data-part="mark-waiting">
  <path d="M71 14H92Q96 14 96 18V27Q96 31 92 31H83L76 37L77 31H75Q71 31 71 27Z" fill="#fff" stroke="#1d1f27" stroke-width="1.6" stroke-linejoin="round" />
  <circle data-part="dot-a" cx="78" cy="22.5" r="1.9" fill="#1d1f27" />
  <circle data-part="dot-b" cx="83.5" cy="22.5" r="1.9" fill="#1d1f27" />
  <circle data-part="dot-c" cx="89" cy="22.5" r="1.9" fill="#1d1f27" />
</g>

<g data-part="mark-error" fill="#6e717a">
  <circle data-part="smoke-a" cx="66" cy="6" r="4.4" opacity="0.7" />
  <circle data-part="smoke-b" cx="72" cy="-1" r="3.4" opacity="0.55" />
  <g data-part="sparks" stroke="#ffd23a" stroke-width="1.8" stroke-linecap="round">
    <path d="M24 28l-5-3M23 36l-6 1M25 20l-3-5" />
  </g>
</g>

<g data-part="glints" stroke="#1d1f27" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M18 18 19.6 21.4 23 23 19.6 24.6 18 28 16.4 24.6 13 23 16.4 21.4Z" fill="#ffd23a" />
  <path data-part="glint" d="M84 40 85.6 43.4 89 45 85.6 46.6 84 50 82.4 46.6 79 45 82.4 43.4Z" fill="#fff" />
  <path data-part="glint" d="M20 60 21.2 62.8 24 64 21.2 65.2 20 68 18.8 65.2 16 64 18.8 62.8Z" fill="#3ee06a" />
</g>
