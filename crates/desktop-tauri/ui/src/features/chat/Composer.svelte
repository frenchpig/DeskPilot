<script lang="ts">
  import PaperPlaneRight from 'phosphor-svelte/lib/PaperPlaneRight';
  import Paperclip from 'phosphor-svelte/lib/Paperclip';
  import Stop from 'phosphor-svelte/lib/Stop';
  import { themeById } from '../../lib/theme/registry.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';

  interface Props { busy: boolean; onsend: (text: string) => void; oninterrupt: () => void }
  let { busy, onsend, oninterrupt }: Props = $props();

  const MAX_ROWS_PX = 180;
  let text = $state('');
  let area = $state<HTMLTextAreaElement>();
  const voice = $derived(themeById(prefs.skin).voice);

  function grow(): void {
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, MAX_ROWS_PX)}px`;
  }

  function submit(): void {
    if (!text.trim()) return;
    onsend(text);
    text = '';
    queueMicrotask(grow);
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  }
</script>

<form class="composer" onsubmit={(e) => { e.preventDefault(); submit(); }}>
  <label class="sr-only" for="composer-input">Mensaje para el agente</label>
  <div class="composer__box">
    <span class="composer__prompt" aria-hidden="true">{voice.prompt}</span>
    <textarea
      id="composer-input"
      class="composer__input"
      rows="1"
      placeholder="Escribe una orden o pregunta"
      bind:value={text}
      bind:this={area}
      oninput={grow}
      {onkeydown}
    ></textarea>
  </div>
  <div class="composer__bar">
    <button class="btn btn--icon" type="button" aria-label="Adjuntar archivo" title="Adjuntar archivo"><Paperclip size={16} aria-hidden="true" /></button>
    <span class="composer__hint"><span class="kbd">Enter</span> envía <span class="kbd">Shift</span>+<span class="kbd">Enter</span> salto de línea</span>
    {#if busy}
      <button class="btn" type="button" onclick={oninterrupt}><Stop size={14} weight="fill" aria-hidden="true" />Interrumpir</button>
    {/if}
    <button class="btn btn--primary" type="submit" disabled={!text.trim()}><PaperPlaneRight size={14} weight="fill" aria-hidden="true" />Enviar</button>
  </div>
</form>

<style>
  @layer components {
    .composer { flex: none; padding: var(--space-3) var(--space-4) var(--space-4); border-top: 1px solid var(--line); display: grid; gap: var(--space-2); }
    .composer__box { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); background: var(--field-bg); border: var(--field-border); border-radius: var(--pane-radius); }
    .composer__box:focus-within { outline: 2px solid var(--focus); outline-offset: 1px; }
    .composer__prompt { flex: none; color: var(--accent-text); font-family: var(--font-mono); font-size: var(--fs-2); line-height: 1.6; white-space: pre; }
    .composer__input { flex: 1; min-width: 0; padding: 0; background: transparent; border: 0; outline: none; line-height: 1.6; max-height: 180px; }
    .composer__input::placeholder { color: var(--fg-subtle); opacity: 1; }
    .composer__bar { display: flex; align-items: center; gap: var(--space-2); }
    .composer__hint { flex: 1; font-size: var(--fs-1); color: var(--fg-muted); display: inline-flex; gap: 4px; align-items: center; flex-wrap: wrap; }
  }
</style>
