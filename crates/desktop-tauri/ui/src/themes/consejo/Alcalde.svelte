<svelte:options namespace="svg" />

<script lang="ts">
  import type { MascotState } from '../../features/shell/mascot.ts';

  /**
   * Escena del alcalde con banda: una por estado (reposo, obras, puerta del despacho, cinta inaugural, incendio). La detenida
   * reutiliza la de obras, parada y apagada desde `mascot.css`. Fragmento SVG sin estado: lo monta `Mascot.svelte`.
   */
  let { mood }: { mood: MascotState } = $props();

  const scene = $derived(mood === 'killed' ? 'running' : mood);
</script>

<g data-part="backdrop">
  <rect data-part="sky" width="100" height="100" fill="#a9d6f2" />
  <g data-part="skyline">
    <path d="M-4 52L4 56L4 74L-4 70z" fill="#a7b3c4" /><path d="M4 56L12 52L12 70L4 74z" fill="#8793a8" /><path d="M-4 52L4 48L12 52L4 56z" fill="#cfd8e3" />
    <path d="M10 58L16 61L16 73L10 70z" fill="#a7b3c4" /><path d="M16 61L22 58L22 70L16 73z" fill="#8793a8" /><path d="M10 58L16 55L22 58L16 61z" fill="#cfd8e3" />
    <path d="M24 50L31 53.5L31 75.5L24 72z" fill="#a7b3c4" /><path d="M31 53.5L38 50L38 72L31 75.5z" fill="#8793a8" /><path d="M24 50L31 46.5L38 50L31 53.5z" fill="#cfd8e3" />
    <path d="M72 46L80 50L80 76L72 72z" fill="#a7b3c4" /><path d="M80 50L88 46L88 72L80 76z" fill="#8793a8" /><path d="M72 46L80 42L88 46L80 50z" fill="#cfd8e3" />
    <path d="M88 54L95 57.5L95 73.5L88 70z" fill="#a7b3c4" /><path d="M95 57.5L102 54L102 70L95 73.5z" fill="#8793a8" /><path d="M88 54L95 50.5L102 54L95 57.5z" fill="#cfd8e3" />
  </g>
  <rect data-part="sky-alarm" width="100" height="100" fill="#ff6a1a" opacity="0" />
</g>

{#if scene === 'idle'}
  <!-- reposo: el alcalde mira pasar el tráfico desde la acera -->
  <g data-part="scene">
    <rect y="74" width="100" height="10" fill="#cdd1d6" />
    <rect y="84" width="100" height="16" fill="#4a4f58" />
    <path d="M0 74.7h100" stroke="#98a0aa" stroke-width="1.5" />
    <path d="M0 92h100" stroke="#e9dfa2" stroke-width="1.2" stroke-dasharray="7 5" />
    <g transform="translate(26 80)">
      <path d="M-8 -26l-5 8l5 3M8 -26l5 8l-5 3" stroke="#2f4f7f" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
      <rect x="-5" y="-9" width="4" height="9" fill="#2b2f3a" /><rect x="1" y="-9" width="4" height="9" fill="#2b2f3a" />
      <path d="M-8 -9v-19q0-4 4-4h8q4 0 4 4v19z" fill="#2f4f7f" />
      <path d="M-6 -31l12 20" stroke="#c8202a" stroke-width="4" /><path d="M-4.5 -31.5l12 20" stroke="#f2c14e" stroke-width="0.8" />
      <g data-part="head">
        <circle cx="0" cy="-38" r="7.5" fill="#f0c090" />
        <path d="M-5 -35q2.5-2 5 0q2.5-2 5 0" stroke="#4a2e1a" stroke-width="1.8" stroke-linecap="round" />
        <circle cx="-2.8" cy="-39.6" r="1" fill="#1d1f27" /><circle cx="2.8" cy="-39.6" r="1" fill="#1d1f27" />
        <rect x="-5.5" y="-52" width="11" height="8" rx="1" fill="#1d1f27" /><rect x="-5.5" y="-47.6" width="11" height="2" fill="#c8202a" /><rect x="-9" y="-45" width="18" height="2.4" rx="1.2" fill="#1d1f27" />
      </g>
    </g>
    <g transform="translate(46 92)"><g data-part="car-a">
      <rect y="-5" width="18" height="5" rx="1.5" fill="#d8352e" /><path d="M3 -5l2.5-4h7l2.5 4z" fill="#d8352e" />
      <path d="M5 -5.2l1.8-2.8h2.2v2.8zM10 -5.2v-2.8h2.2l1.6 2.8z" fill="#bfe3ff" />
      <circle cx="4" r="2" fill="#15161a" /><circle cx="14" r="2" fill="#15161a" />
    </g></g>
    <g transform="translate(78 99) scale(-1 1)"><g data-part="car-b">
      <rect y="-5" width="18" height="5" rx="1.5" fill="#2f78d0" /><path d="M3 -5l2.5-4h7l2.5 4z" fill="#2f78d0" />
      <path d="M5 -5.2l1.8-2.8h2.2v2.8zM10 -5.2v-2.8h2.2l1.6 2.8z" fill="#bfe3ff" />
      <circle cx="4" r="2" fill="#15161a" /><circle cx="14" r="2" fill="#15161a" />
    </g></g>
  </g>
{:else if scene === 'running'}
  <!-- obras: el alcalde maneja la excavadora -->
  <g data-part="scene">
    <rect y="84" width="100" height="16" fill="#b98f5f" />
    <path d="M0 84Q14 68 30 84z" fill="#a37a4b" />
    <g data-part="dust" fill="#e3dacb">
      <circle data-part="puff-a" cx="12" cy="77" r="2.6" /><circle data-part="puff-b" cx="7" cy="73" r="2" /><circle data-part="puff-c" cx="16" cy="71" r="1.8" />
    </g>
    <rect x="40" y="76" width="52" height="12" rx="6" fill="#2b2f3a" />
    <g data-part="wheels" stroke="#9aa1ad" stroke-width="1.2" stroke-linecap="round">
      <g data-part="wheel"><circle cx="49" cy="82" r="4.2" fill="#565c68" stroke="none" /><path d="M49 78.6v6.8M45.6 82h6.8" /></g>
      <g data-part="wheel"><circle cx="66" cy="82" r="4.2" fill="#565c68" stroke="none" /><path d="M66 78.6v6.8M62.6 82h6.8" /></g>
      <g data-part="wheel"><circle cx="83" cy="82" r="4.2" fill="#565c68" stroke="none" /><path d="M83 78.6v6.8M79.6 82h6.8" /></g>
    </g>
    <rect x="78" y="64" width="11" height="11" rx="2" fill="#d99a00" />
    <rect x="44" y="62" width="40" height="15" rx="2.5" fill="#f2b705" stroke="#6b4e00" />
    <path d="M60 62v-18q0-2 2-2h14q2 0 2 2v18z" fill="#f2b705" stroke="#6b4e00" />
    <rect x="63" y="45" width="13" height="12" rx="1.5" fill="#cfe9ff" />
    <g data-part="driver">
      <circle cx="69.5" cy="53.6" r="4.2" fill="#f0c090" />
      <path d="M67.2 55.4q2.3-1.6 4.6 0" stroke="#4a2e1a" stroke-width="1.2" stroke-linecap="round" />
      <rect x="66" y="46.6" width="7" height="4" rx="0.8" fill="#1d1f27" /><rect x="64.6" y="50" width="9.8" height="1.4" rx="0.7" fill="#1d1f27" /><rect x="66" y="49.2" width="7" height="0.9" fill="#c8202a" />
      <path d="M64.5 46.5l4 4" stroke="#fff" stroke-width="1" opacity="0.6" />
    </g>
    <g data-part="boom">
      <path d="M46 66L28 46" stroke="#6b4e00" stroke-width="7" stroke-linecap="round" /><path d="M46 66L28 46" stroke="#f2b705" stroke-width="5" stroke-linecap="round" />
      <g data-part="stick">
        <path d="M28 46L16 64" stroke="#6b4e00" stroke-width="6" stroke-linecap="round" /><path d="M28 46L16 64" stroke="#f2b705" stroke-width="4" stroke-linecap="round" />
        <g data-part="bucket"><path d="M16 64l-7 1l1 8l9 -1z" fill="#8b919b" stroke="#2b2f3a" stroke-linejoin="round" /><path d="M10 73l-0.5 2M13 72.6l-0.5 2M16 72.2l-0.5 2" stroke="#2b2f3a" stroke-linecap="round" /></g>
      </g>
    </g>
  </g>
{:else if scene === 'waiting'}
  <!-- espera: un asesor toca la puerta del despacho -->
  <g data-part="scene">
    <rect width="100" height="80" fill="#e6dcc3" />
    <rect y="80" width="100" height="20" fill="#8a5a36" />
    <path d="M0 88h100M0 95h100" stroke="#6e4527" stroke-width="1" />
    <rect x="52" y="16" width="40" height="64" fill="#5a381c" />
    <rect x="55" y="19" width="34" height="61" fill="#a8693a" />
    <rect x="59" y="23" width="26" height="12" fill="#f4e7a8" />
    <g data-part="peek">
      <circle cx="72" cy="35" r="4.6" fill="#f0c090" /><rect x="68.5" y="25.6" width="7" height="4.4" rx="0.8" fill="#1d1f27" /><rect x="67" y="29.4" width="10" height="1.4" rx="0.7" fill="#1d1f27" /><rect x="68.5" y="28.5" width="7" height="0.9" fill="#c8202a" />
    </g>
    <path d="M72 23v12M59 29h26" stroke="#a8693a" stroke-width="1.2" />
    <rect x="60" y="40" width="11" height="15" fill="#935a30" /><rect x="74" y="40" width="11" height="15" fill="#935a30" /><rect x="60" y="59" width="11" height="17" fill="#935a30" /><rect x="74" y="59" width="11" height="17" fill="#935a30" />
    <circle cx="57.4" cy="58" r="1.8" fill="#f2c14e" />
    <g data-part="knock-marks" stroke="#fff3c8" stroke-width="1.5" stroke-linecap="round"><path d="M55 42l3-3M57 50h4M55 58l3 3" data-part="knock-lines" /></g>
    <g transform="translate(22 80)">
      <rect x="-14" y="-16" width="9" height="8" rx="1" fill="#7a4b22" /><rect x="-11.5" y="-18" width="4" height="2" fill="#7a4b22" />
      <rect x="-5" y="-9" width="4" height="9" fill="#2b2f3a" /><rect x="1" y="-9" width="4" height="9" fill="#2b2f3a" />
      <path d="M-8 -9v-19q0-4 4-4h8q4 0 4 4v19z" fill="#5c6b86" />
      <path d="M-3 -32l3 7l3-7z" fill="#fff" /><path d="M-1 -30h2l1 8h-4z" fill="#c8202a" />
      <circle cx="0" cy="-38" r="7" fill="#e8b88a" />
      <path d="M-7.2 -39q0-7.5 7.2-7.5t7.2 7.5q-3-3.4-7.2-3.4t-7.2 3.4z" fill="#3a2a1c" />
      <circle cx="-2.8" cy="-38.4" r="2.2" stroke="#1d1f27" stroke-width="0.8" /><circle cx="2.8" cy="-38.4" r="2.2" stroke="#1d1f27" stroke-width="0.8" /><path d="M-0.6 -38.4h1.2" stroke="#1d1f27" stroke-width="0.8" />
      <path d="M-2.4 -33.4q2.4 1.4 4.8 0" stroke="#7a3a2a" stroke-width="1" stroke-linecap="round" />
      <g data-part="knock-arm">
        <path d="M7 -28L26 -30" stroke="#5c6b86" stroke-width="4.6" stroke-linecap="round" /><circle cx="28" cy="-30.2" r="3" fill="#e8b88a" />
      </g>
    </g>
  </g>
{:else if scene === 'ok'}
  <!-- terminada: el alcalde corta la cinta inaugural -->
  <g data-part="scene">
    <rect y="80" width="100" height="20" fill="#78b86a" />
    <rect y="80" width="100" height="5" fill="#d6d2c4" />
    <g transform="translate(62 86)">
      <path d="M-8 -28L-2 -26M8 -28L2 -26" stroke="#2f4f7f" stroke-width="4" stroke-linecap="round" />
      <rect x="-5" y="-9" width="4" height="9" fill="#2b2f3a" /><rect x="1" y="-9" width="4" height="9" fill="#2b2f3a" />
      <path d="M-8 -9v-19q0-4 4-4h8q4 0 4 4v19z" fill="#2f4f7f" />
      <path d="M-6 -31l12 20" stroke="#c8202a" stroke-width="4" /><path d="M-4.5 -31.5l12 20" stroke="#f2c14e" stroke-width="0.8" />
      <circle cx="0" cy="-38" r="7.5" fill="#f0c090" />
      <path d="M-5 -35q2.5-2 5 0q2.5-2 5 0" stroke="#4a2e1a" stroke-width="1.8" stroke-linecap="round" />
      <path d="M-4.6 -39.6q1.8-1.8 3.6 0M1 -39.6q1.8-1.8 3.6 0" stroke="#1d1f27" stroke-width="1" stroke-linecap="round" />
      <rect x="-5.5" y="-52" width="11" height="8" rx="1" fill="#1d1f27" /><rect x="-5.5" y="-47.6" width="11" height="2" fill="#c8202a" /><rect x="-9" y="-45" width="18" height="2.4" rx="1.2" fill="#1d1f27" />
    </g>
    <rect x="38" y="58" width="3" height="25" fill="#f4f4f6" stroke="#8c919b" stroke-width="0.6" /><circle cx="39.5" cy="57" r="2.5" fill="#f2c14e" />
    <rect x="85" y="58" width="3" height="25" fill="#f4f4f6" stroke="#8c919b" stroke-width="0.6" /><circle cx="86.5" cy="57" r="2.5" fill="#f2c14e" />
    <g data-part="ribbon-l"><path d="M39.5 66Q50 69 61.5 66" stroke="#e23a4a" stroke-width="3" /></g>
    <g data-part="ribbon-r"><path d="M62.5 66Q75 69 87.5 66" stroke="#e23a4a" stroke-width="3" /></g>
    <g data-part="blade-a"><path d="M62 60L62.8 70.5" stroke="#d3d8e0" stroke-width="1.6" stroke-linecap="round" /><path d="M62 60L60.4 57.6" stroke="#f2c14e" stroke-width="1.2" /><circle cx="59.6" cy="56.6" r="1.8" stroke="#f2c14e" stroke-width="1" /></g>
    <g data-part="blade-b"><path d="M62 60L61.2 70.5" stroke="#b9bfc9" stroke-width="1.6" stroke-linecap="round" /><path d="M62 60L63.6 57.6" stroke="#f2c14e" stroke-width="1.2" /><circle cx="64.4" cy="56.6" r="1.8" stroke="#f2c14e" stroke-width="1" /></g>
    <g data-part="confetti">
      <rect data-part="c1" x="20" y="24" width="3.4" height="2.2" fill="#e23a4a" transform="rotate(25 21 25)" />
      <rect data-part="c2" x="30" y="38" width="3.4" height="2.2" fill="#f2c14e" transform="rotate(-30 31 39)" />
      <rect data-part="c3" x="48" y="18" width="3.4" height="2.2" fill="#2f78d0" transform="rotate(50 49 19)" />
      <rect data-part="c4" x="70" y="26" width="3.4" height="2.2" fill="#3ea85a" transform="rotate(-15 71 27)" />
      <rect data-part="c5" x="82" y="38" width="3.4" height="2.2" fill="#d44bb0" transform="rotate(40 83 39)" />
      <rect data-part="c6" x="90" y="20" width="3.4" height="2.2" fill="#f2c14e" transform="rotate(-45 91 21)" />
      <rect data-part="c7" x="12" y="46" width="3.4" height="2.2" fill="#2f78d0" transform="rotate(10 13 47)" />
      <rect data-part="c8" x="56" y="38" width="3.4" height="2.2" fill="#e23a4a" transform="rotate(-60 57 39)" />
    </g>
  </g>
{:else}
  <!-- error: incendio en el edificio y el alcalde en pánico -->
  <g data-part="scene">
    <rect y="82" width="100" height="18" fill="#3b3d44" />
    <path d="M44 48L60 56L60 90L44 82z" fill="#4b4f5a" /><path d="M60 56L76 48L76 82L60 90z" fill="#6a3a3a" /><path d="M44 48L60 40L76 48L60 56z" fill="#6b6f7a" />
    <g data-part="windows" fill="#ffd23a"><path d="M46 60l4 2v4l-4-2zM53 63.5l4 2v4l-4-2zM53 73.5l4 2v4l-4-2z" /></g>
    <g data-part="windows-dark" fill="#262830"><path d="M46 70l4 2v4l-4-2zM63 63l4-2v4l-4 2zM69 66l4-2v4l-4 2zM63 73l4-2v4l-4 2z" /></g>
    <g data-part="smoke" fill="#6e717a">
      <circle data-part="smoke-a" cx="62" cy="27" r="5" opacity="0.75" /><circle data-part="smoke-b" cx="68" cy="18" r="4" opacity="0.6" /><circle data-part="smoke-c" cx="61" cy="10" r="3" opacity="0.45" />
    </g>
    <g data-part="fire">
      <g data-part="flame-main"><path d="M60 50c-7-2-9-9-4-15 1 3 3 4 4 3-1-5 1-9 4-13 0 5 3 7 4 11 2-2 2-4 1-6 5 4 6 11 1 16-3 3-7 4-10 4z" fill="#ff7a1a" /><path d="M60 49c-3-1-4-5-2-8 1 2 2 2 3 1 0-3 1-5 3-6 0 3 2 4 2 6 1-1 1-2 1-3 2 3 2 6-1 9-2 1-4 2-6 0z" fill="#ffd23a" /></g>
      <g data-part="flame-side"><path d="M50 70c-4-1-5-5-2-9 1 2 2 2 2 1 0-2 1-4 2-5 0 3 2 4 2 6 1-1 1-1 1-2 2 3 2 6-1 8-1 1-3 1-4 1z" fill="#ff7a1a" /></g>
      <g data-part="flame-side2"><path d="M68 72c-3-1-4-4-2-7 1 1 2 2 2 0 0-1 1-3 2-4 0 3 1 3 2 5 1-1 1-1 1-2 1 3 1 5-1 6-1 2-3 3-4 2z" fill="#ffa21a" /></g>
    </g>
    <g transform="translate(22 86)">
      <path d="M-8 -28L-14 -45M8 -28L14 -45" stroke="#2f4f7f" stroke-width="4" stroke-linecap="round" /><circle cx="-14.4" cy="-46" r="2.4" fill="#f0c090" /><circle cx="14.4" cy="-46" r="2.4" fill="#f0c090" />
      <rect x="-5" y="-9" width="4" height="9" fill="#2b2f3a" /><rect x="1" y="-9" width="4" height="9" fill="#2b2f3a" />
      <path d="M-8 -9v-19q0-4 4-4h8q4 0 4 4v19z" fill="#2f4f7f" />
      <path d="M-6 -31l12 20" stroke="#c8202a" stroke-width="4" /><path d="M-4.5 -31.5l12 20" stroke="#f2c14e" stroke-width="0.8" />
      <g data-part="panic-head">
        <circle cx="0" cy="-38" r="7.5" fill="#f0c090" />
        <path d="M-4 -47q4-3 8 0" stroke="#4a2e1a" stroke-width="1.6" stroke-linecap="round" />
        <circle cx="-3" cy="-39.5" r="2.2" fill="#fff" stroke="#1d1f27" stroke-width="0.7" /><circle cx="3" cy="-39.5" r="2.2" fill="#fff" stroke="#1d1f27" stroke-width="0.7" />
        <circle cx="-3" cy="-39.3" r="0.9" fill="#1d1f27" /><circle cx="3" cy="-39.3" r="0.9" fill="#1d1f27" />
        <ellipse cx="0" cy="-33.4" rx="2.2" ry="2.8" fill="#6a1f1f" />
        <path data-part="sweat" d="M-10 -43q-1.4 2.2 0 3.4q1.4-1.2 0-3.4zM10 -41q-1.4 2.2 0 3.4q1.4-1.2 0-3.4z" fill="#5db4ff" />
      </g>
    </g>
    <g data-part="hat"><g transform="translate(33 26) rotate(-28)"><rect x="-5.5" y="-8" width="11" height="8" rx="1" fill="#1d1f27" /><rect x="-5.5" y="-3.6" width="11" height="2" fill="#c8202a" /><rect x="-9" y="-1" width="18" height="2.4" rx="1.2" fill="#1d1f27" /></g></g>
    <g data-part="sign"><path d="M88 6l8 14H80z" fill="#f2b705" stroke="#1d1f27" stroke-width="1.2" stroke-linejoin="round" /><path d="M88 10.5v4.5" stroke="#1d1f27" stroke-width="1.6" stroke-linecap="round" /><circle cx="88" cy="17.6" r="1" fill="#1d1f27" /></g>
  </g>
{/if}
