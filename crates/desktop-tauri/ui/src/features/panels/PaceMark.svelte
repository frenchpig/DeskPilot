<script lang="ts">
  interface Props {
    /** Posición 0..1 sobre la barra. */
    at: number;
    /** `pace` marca lo que tocaría haber usado a ritmo parejo; `threshold` un umbral de aviso; `relay` el umbral del relevo de sesión. */
    kind: 'pace' | 'threshold' | 'relay';
    /** Texto para el puntero; la información accesible va en el detalle del medidor. */
    label?: string;
  }
  let { at, kind, label }: Props = $props();
</script>

<span class="mark" data-role="pace" data-kind={kind} data-mark={kind === 'relay' ? 'relay' : undefined} style:--at={Math.min(1, Math.max(0, at))} title={label} aria-hidden="true"></span>

<style>
  @layer components {
    .mark { position: absolute; top: 0; bottom: 0; left: calc(var(--at) * 100%); width: 0; pointer-events: auto; }
    .mark::before { content: ''; position: absolute; inset: 0 auto 0 -1px; }
    .mark[data-kind='threshold']::before { width: 0; border-left: 1px dashed var(--fg-subtle); }
    /* El relevo se ve distinto del aviso: línea continua del acento, que sobresale de la barra. */
    .mark[data-kind='relay']::before { top: -2px; bottom: -2px; width: 0; border-left: 2px solid var(--accent); }
    /* El ritmo sobresale de la barra y lleva un borde del color de fondo para leerse sobre lo lleno. */
    .mark[data-kind='pace']::before { top: -3px; bottom: -3px; width: 2px; background: var(--fg); box-shadow: 0 0 0 1px var(--pane-bg, var(--bg)); }
  }
</style>
