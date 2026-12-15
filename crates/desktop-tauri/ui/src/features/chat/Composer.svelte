<script lang="ts">
  import Microphone from 'phosphor-svelte/lib/Microphone';
  import PaperPlaneRight from 'phosphor-svelte/lib/PaperPlaneRight';
  import Paperclip from 'phosphor-svelte/lib/Paperclip';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { onFlush } from '../../lib/persist/flush.ts';
  import { chat, connection, palette, rt, sessions, settings } from '../../lib/stores/index.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { itemKind } from '../../lib/types.ts';
  import { compactSession, sendMessage } from './actions.ts';
  import { attachFiles } from './attach-input.ts';
  import { attachments, EXTENSIONS } from './attachments.svelte.ts';
  import { composerFill } from './composer-fill.svelte.ts';
  import AttachmentStrip from './AttachmentStrip.svelte';
  import ShipIt from './ShipIt.svelte';
  import { applySuggestion, compactCommand, localCommand, suggest } from './completion.ts';
  import { extras } from './extras.svelte.ts';
  import { fileIndex } from './file-index.ts';
  import { drafts, histories } from './history.ts';
  import { COMPOSER_MIN_ROWS, composerSize } from './composer-size.ts';
  import { runLocalCommand } from './local-commands.ts';
  import { dictation } from './dictation/dictation.svelte.ts';
  import { insertSpoken as insertAt } from './dictation/wav.ts';

  interface Props {
    session: string;
    cwd: string;
    busy: boolean;
    acceptsWhileBusy: boolean;
    /** Hay una acción pendiente: el compositor se queda en una línea y una sola fila para dejar sitio a la tarjeta. */
    compact?: boolean;
  }
  let { session, cwd, busy, acceptsWhileBusy, compact = false }: Props = $props();

  const DRAFT_SAVE_MS = 400;
  const ACCEPT = [...EXTENSIONS.map((e) => `.${e}`), 'image/*', 'application/pdf'].join(',');

  const DICTATION_LABELS = {
    idle: 'Dictar mensaje',
    starting: 'Abriendo el micrófono…',
    installing: 'Descargando el motor de dictado…',
    recording: 'Terminar dictado',
    transcribing: 'Transcribiendo…',
  } as const;
  const dictationLabel = $derived(DICTATION_LABELS[dictation.state]);

  let text = $state('');
  let cursor = $state(0);
  let area = $state<HTMLTextAreaElement>();
  let picker = $state<HTMLInputElement>();
  let files = $state.raw<string[]>([]);
  /** Palabra cuya lista se descartó con Esc: no se reabre hasta que cambie. */
  let dismissed = $state('');
  let active = $state(0);
  let sending = $state(false);
  let shown = '';
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const voice = $derived(activeVoice());
  const info = $derived(extras.of(session));
  const popup = $derived(suggest(text, cursor, info.slashCommands, files));
  const listOpen = $derived(popup !== null && popup.word !== dismissed);
  const pending = $derived(attachments.list(session));
  /** Mensaje de la última orden rechazada, junto al campo donde se escribió. */
  let sendError = $state<string | null>(null);
  const offline = $derived(!connection.online);
  const canSend = $derived((text.trim() !== '' || attachments.ready(session).length > 0) && !sending && !attachments.uploading(session) && !offline);
  const verb = $derived(busy ? (acceptsWhileBusy ? 'encola' : 'encola (el agente está ocupado)') : 'envía');

  /** Al cambiar de sesión se guarda el borrador de la anterior y se recupera el de la nueva. */
  $effect(() => {
    const id = session;
    untrack(() => {
      if (shown && shown !== id) {
        clearTimeout(saveTimer);
        drafts.set(shown, text);
        dictation.cancel();
      }
      shown = id;
      text = drafts.get(id);
      cursor = text.length;
      files = [];
      dismissed = '';
      const history = histories.of(id);
      if (history.size === 0) history.seed(userMessages(id));
      void tick().then(grow);
      if (composerFill.take(id)) focusEnd();
    });
  });

  /** Una macro rellenó el borrador de la sesión visible: se relee y el campo recibe el foco, sin enviar nada. */
  $effect(() => {
    void composerFill.seq;
    untrack(() => {
      if (!composerFill.take(session)) return;
      clearTimeout(saveTimer);
      text = drafts.get(session);
      cursor = text.length;
      focusEnd();
    });
  });

  /** Ajusta el alto, enfoca el campo y deja el cursor al final del texto. */
  function focusEnd(): void {
    void tick().then(() => {
      grow();
      area?.focus();
      area?.setSelectionRange(text.length, text.length);
    });
  }

  /** El `@` pide el índice de archivos del proyecto la primera vez que se escribe. */
  $effect(() => {
    const wantsFiles = popupWord().startsWith('@');
    if (wantsFiles && files.length === 0) untrack(() => void fileIndex.get(rt().ipc, session, cwd).then((list) => { files = list; }));
  });

  $effect(() => {
    if (popup) active = Math.min(active, popup.items.length - 1);
  });

  /** Antes de recargar la página se escribe el borrador que el antirrebote aún no guardó. */
  onMount(() => onFlush(() => {
    if (shown) drafts.set(shown, text);
  }));

  onDestroy(() => {
    clearTimeout(saveTimer);
    dictation.cancel();
    if (shown) drafts.set(shown, text);
  });

  function userMessages(id: string): string[] {
    return chat.slice(id).entries.flatMap((e) => (itemKind(e.item) === 'User' ? [(e.item as { User: string }).User] : []));
  }

  function popupWord(): string {
    const before = text.slice(0, cursor);
    const lineStart = before.lastIndexOf('\n') + 1;
    return before.slice(lineStart).split(/[ \t]/).pop() ?? '';
  }

  /** Ajusta el alto del campo a su contenido, entre 2 (1 si es compacto) y 6 líneas; pasado el tope hace scroll. */
  function grow(): void {
    if (!area) return;
    const style = getComputedStyle(area);
    const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.6;
    area.style.height = 'auto';
    const size = composerSize(area.scrollHeight, line, compact ? 1 : COMPOSER_MIN_ROWS);
    area.style.height = `${size.height}px`;
    area.style.overflowY = size.scrolls ? 'auto' : 'hidden';
  }

  /** Al entrar o salir del modo compacto el campo recalcula su alto mínimo. */
  $effect(() => {
    void compact;
    void tick().then(grow);
  });

  function sync(): void {
    cursor = area?.selectionStart ?? text.length;
  }

  function scheduleSave(): void {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => drafts.set(session, text), DRAFT_SAVE_MS);
  }

  function setText(next: string, caret = next.length): void {
    text = next;
    void tick().then(() => {
      area?.setSelectionRange(caret, caret);
      cursor = caret;
      grow();
    });
    scheduleSave();
  }

  function oninput(): void {
    sendError = null;
    histories.of(session).stop();
    sync();
    active = 0;
    grow();
    scheduleSave();
  }

  function accept(index = active): void {
    if (!popup) return;
    const item = popup.items[index];
    if (!item) return;
    const next = applySuggestion(text, popup, item);
    setText(next.text, next.cursor);
    dismissed = '';
  }

  function onFirstLine(): boolean {
    return !text.slice(0, area?.selectionStart ?? 0).includes('\n');
  }

  function onLastLine(): boolean {
    return !text.slice(area?.selectionEnd ?? text.length).includes('\n');
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing || e.keyCode === 229) return;
    if (listOpen && popup) {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % popup.items.length; return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + popup.items.length) % popup.items.length; return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); accept(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismissed = popup.word; return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      void submit();
    } else if (e.key === 'j' && e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      insertNewline();
    } else if (e.code === 'KeyH' && e.altKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      void dictate();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      recall(e);
    }
  }

  /** ↑/↓ recorren el historial de envíos: en un editor de una línea o ya navegando (como la TUI). */
  function recall(e: KeyboardEvent): void {
    const history = histories.of(session);
    const single = !text.includes('\n');
    if (e.key === 'ArrowUp' && onFirstLine() && (single || history.navigating)) {
      const previous = history.back(text);
      if (previous !== null) { e.preventDefault(); setText(previous); }
    } else if (e.key === 'ArrowDown' && onLastLine() && history.navigating) {
      const next = history.forward();
      if (next !== null) { e.preventDefault(); setText(next); }
    }
  }

  /** Enfoca el compositor e inicia o termina el dictado local: el texto transcrito entra en el cursor. */
  async function dictate(): Promise<void> {
    area?.focus();
    await dictation.toggle(insertSpoken);
  }

  function insertSpoken(spoken: string): void {
    const start = area?.selectionStart ?? text.length;
    const end = area?.selectionEnd ?? start;
    const next = insertAt(text, start, end, spoken);
    setText(next.text, next.caret);
    area?.focus();
  }

  function insertNewline(): void {
    const at = area?.selectionStart ?? text.length;
    const end = area?.selectionEnd ?? at;
    setText(`${text.slice(0, at)}\n${text.slice(end)}`, at + 1);
  }

  async function submit(): Promise<void> {
    const value = text;
    if (!canSend) return;
    const local = pending.length === 0 ? localCommand(value) : null;
    const compactAsk = pending.length === 0 && sessions.active?.capabilities.compact ? compactCommand(value) : null;
    if (compactAsk) {
      histories.of(session).push(value);
      setText('');
      drafts.set(session, '');
      void compactSession(compactAsk.instructions);
      return;
    }
    if (local) {
      histories.of(session).push(value);
      setText('');
      drafts.set(session, '');
      runLocalCommand(local.name, local.arg);
      return;
    }
    sending = true;
    sendError = null;
    const ok = await sendMessage(value);
    sending = false;
    if (!ok) {
      sendError = rt().actions.lastError ?? 'No se pudo enviar el mensaje. Tu texto se conserva.';
      return;
    }
    histories.of(session).push(value);
    drafts.set(session, '');
    if (text === value) setText('');
  }

  function onpaste(e: ClipboardEvent): void {
    const pasted = [...(e.clipboardData?.files ?? [])];
    if (pasted.length === 0) return;
    e.preventDefault();
    void attachFiles(pasted);
  }

  async function onPicked(): Promise<void> {
    const chosen = [...(picker?.files ?? [])];
    if (picker) picker.value = '';
    if (chosen.length > 0) await attachFiles(chosen);
    else palette.say('No se eligió ningún archivo.');
  }
</script>

<form class="composer" data-role="composer" data-compact={compact} onsubmit={(e) => { e.preventDefault(); void submit(); }}>
  <AttachmentStrip {session} />
  <label class="sr-only" for="composer-input">Mensaje para el agente</label>
  <div class="composer__box">
    {#if listOpen && popup}
      <ul class="suggest pop" data-role="completion" id="composer-suggest" role="listbox" aria-label={popup.kind === 'command' ? 'Comandos' : 'Archivos'}>
        {#each popup.items as item, i (item.insert)}
          <!-- El teclado lo gestiona el compositor (flechas, Tab, Enter); la opción atiende al puntero. -->
          <li id="sug-{i}" class="suggest__row hv" role="option" tabindex="-1" aria-selected={i === active} data-active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => accept(i)} onkeydown={(e) => { if (e.key === 'Enter') accept(i); }} onpointermove={() => (active = i)}>
            <span class="suggest__label">{item.label}</span>
            {#if item.detail}<span class="suggest__detail">{item.detail}</span>{/if}
          </li>
        {/each}
      </ul>
      <p class="sr-only" role="status">{popup.items.length} sugerencias</p>
    {/if}
    <span class="composer__prompt" aria-hidden="true">{voice.prompt}</span>
    <textarea
      id="composer-input"
      class="composer__input"
      data-role="input"
      rows={compact ? 1 : COMPOSER_MIN_ROWS}
      placeholder="Escribe una orden · / comandos · @ archivos"
      aria-autocomplete="list"
      aria-controls={listOpen ? 'composer-suggest' : undefined}
      aria-activedescendant={listOpen ? `sug-${active}` : undefined}
      spellcheck="true"
      bind:value={text}
      bind:this={area}
      {oninput}
      {onkeydown}
      {onpaste}
      onkeyup={sync}
      onclick={sync}
      onfocus={sync}
    ></textarea>
  </div>
  <div class="composer__bar" data-role="toolbar">
    <input class="sr-only" type="file" multiple accept={ACCEPT} bind:this={picker} onchange={() => void onPicked()} tabindex="-1" aria-label="Elegir archivos para adjuntar" />
    <button class="btn btn--icon" type="button" aria-label="Adjuntar archivo" title="Adjuntar imagen o PDF ({settings.keymap.label('paste_image')} pega la del portapapeles)" onclick={() => picker?.click()}><Paperclip size={16} aria-hidden="true" /></button>
    <button class="btn btn--icon" type="button" aria-label={dictationLabel} aria-pressed={dictation.state === 'recording'} aria-busy={dictation.state === 'installing' || dictation.state === 'transcribing'} aria-keyshortcuts="Alt+H" title="{dictationLabel} (Alt+H)" disabled={dictation.state === 'installing' || dictation.state === 'transcribing'} onmousedown={(e) => e.preventDefault()} onclick={() => void dictate()}><Microphone size={16} weight={dictation.state === 'recording' ? 'fill' : 'regular'} aria-hidden="true" /></button>
    <span class="composer__hint" data-role="hint"><span class="kbd">Enter</span> {verb} <span class="kbd">Shift</span>+<span class="kbd">Enter</span> salto</span>
    <ShipIt {session} {busy} />
    <button class="btn btn--primary" type="submit" disabled={!canSend} aria-busy={sending} aria-describedby={offline ? 'composer-offline' : undefined}><PaperPlaneRight size={14} weight="fill" aria-hidden="true" />{sending ? 'Enviando…' : busy ? 'Encolar' : 'Enviar'}</button>
  </div>
  {#if offline}<p class="composer__note" id="composer-offline" data-tone="warn">Sin conexión con el servicio: el envío está desactivado hasta que vuelva. Tu texto se conserva.</p>{/if}
  {#if sendError}<p class="composer__note" data-tone="danger" role="alert">{sendError}</p>{/if}
</form>

<style>
  @layer components {
    .composer { flex: none; padding: var(--space-3) var(--space-4) var(--space-4); border-top: 1px solid var(--line); display: grid; gap: var(--space-2); }
    .composer__box { position: relative; display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); background: var(--field-bg); border: var(--field-border); border-radius: var(--pane-radius); }
    .composer__box:focus-within { outline: 2px solid var(--focus); outline-offset: 1px; }
    .composer__prompt { flex: none; color: var(--accent-text); font-family: var(--font-mono); font-size: var(--fs-2); line-height: 1.6; white-space: pre; }
    .composer__input { flex: 1; min-width: 0; padding: 0; background: transparent; border: 0; outline: none; line-height: 1.6; resize: none; }
    /* El texto de ayuda va en una sola línea (con elipsis si el campo es estrecho), también en la TUI monoespaciada. */
    .composer__input::placeholder { color: var(--fg-subtle); opacity: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .composer__bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    /* Con una acción pendiente: campo y acciones en una sola fila, sin la ayuda de teclas, para que la tarjeta tenga sitio. */
    .composer[data-compact='true'] { grid-template-columns: minmax(0, 1fr) auto; align-items: end; padding-block: var(--space-1); }
    .composer[data-compact='true'] > :global(*) { grid-column: 1 / -1; }
    .composer[data-compact='true'] > .composer__box { grid-column: 1; }
    .composer[data-compact='true'] > .composer__bar { grid-column: 2; flex-wrap: nowrap; }
    .composer[data-compact='true'] .composer__hint { display: none; }
    .composer__note { font-size: var(--fs-1); color: var(--fg-muted); }
    .composer__note[data-tone='warn'] { color: var(--warn); }
    .composer__note[data-tone='danger'] { color: var(--danger); }
    .composer__hint { flex: 1 1 14ch; min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); display: inline-flex; gap: 4px; align-items: center; flex-wrap: wrap; }
    .suggest { position: absolute; left: 0; right: 0; bottom: calc(100% + 4px); z-index: var(--z-popover); display: grid; padding: var(--space-1); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 -14px 40px -16px rgba(0, 0, 0, 0.55); max-height: 260px; overflow-y: auto; }
    .suggest__row { display: flex; justify-content: space-between; gap: var(--space-3); padding: 5px var(--space-3); cursor: pointer; font-size: var(--fs-2); border-radius: var(--btn-radius); }
    .suggest__row[data-active='true'] { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .suggest__label { font-family: var(--font-mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .suggest__detail { color: var(--fg-muted); font-size: var(--fs-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .suggest__row[data-active='true'] .suggest__detail { color: inherit; opacity: 0.85; }
  }
</style>
