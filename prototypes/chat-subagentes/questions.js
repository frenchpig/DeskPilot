/* Hoja de preguntas: una pregunta por paso, revisión final, minimizable a un chip en el dock. */
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const OTHER = '__other';
  const WIDE_MIN = 640;
  const root = () => document.getElementById('sheet-root');
  const dock = () => document.getElementById('dock');
  let st = null;
  const queue = [];
  let returnFocus = null;

  /** Anuncia un texto en la región viva educada. */
  const say = (text) => { const live = document.getElementById('live'); live.textContent = ''; requestAnimationFrame(() => { live.textContent = text; }); };

  /** Indica si la pregunta i tiene respuesta (opción elegida u «Otra» con texto). */
  function answered(i) {
    const a = st.answers[i];
    const picks = [...a.sel].filter((v) => v !== OTHER);
    return picks.length > 0 || (a.sel.has(OTHER) && a.other.trim() !== '');
  }

  /** Texto legible de la respuesta i, o null si falta. */
  function answerText(i) {
    if (!answered(i)) return null;
    const a = st.answers[i];
    const parts = [...a.sel].filter((v) => v !== OTHER);
    if (a.sel.has(OTHER) && a.other.trim()) parts.push(`«${a.other.trim()}»`);
    return parts.join(' · ');
  }

  const hasReview = () => st.qs.length > 1;
  const isReview = () => hasReview() && st.step === st.qs.length;
  const totalSteps = () => st.qs.length + (hasReview() ? 1 : 0);
  const anyAnswered = () => st.qs.some((_, i) => answered(i));

  /** Abre una interacción de preguntas o la encola si ya hay una activa. */
  function open(qs) {
    if (st) { queue.push(qs); renderHead(); say(`Nueva pregunta en cola. ${queue.length} en espera.`); return; }
    st = { qs, step: 0, answers: qs.map(() => ({ sel: new Set(), other: '' })), minimized: false, confirming: false };
    const composer = document.getElementById('composer-input');
    const typing = document.activeElement === composer && composer.value.trim() !== '';
    returnFocus = document.activeElement?.closest('.app') ? document.activeElement : null;
    if (typing) {
      st.minimized = true;
      render();
      say(`El agente pregunta: ${qs[0].question}. Pulsa el aviso sobre el compositor para responder.`);
      return;
    }
    render();
    focusFirst();
    say(`El agente pregunta${qs.length > 1 ? ` (${qs.length} preguntas)` : ''}: ${qs[0].question}`);
  }

  function close() {
    st = null;
    root().innerHTML = '';
    dock().innerHTML = '';
    const target = returnFocus && document.contains(returnFocus) ? returnFocus : document.getElementById('composer-input');
    target.focus();
    if (queue.length) setTimeout(() => open(queue.shift()), 350);
  }

  function render() {
    if (!st) return;
    if (st.minimized) { root().innerHTML = ''; renderChip(); return; }
    dock().innerHTML = '';
    const wide = root().parentElement.clientWidth >= WIDE_MIN;
    root().innerHTML = `
      <section class="qsheet ${wide ? 'qsheet--wide' : ''}" role="dialog" aria-modal="false" aria-labelledby="qs-title" aria-describedby="qs-desc">
        <header class="qsheet__head"></header>
        <div class="qsheet__body" id="qs-body"></div>
        <footer class="qsheet__foot"></footer>
      </section>`;
    renderHead();
    renderBody(wide);
    renderFoot();
    root().querySelector('.qsheet').addEventListener('keydown', onKey);
  }

  function renderHead() {
    const head = root().querySelector('.qsheet__head');
    if (!head) { if (st?.minimized) renderChip(); return; }
    const n = totalSteps();
    const label = isReview() ? 'Revisar' : `${st.step + 1} de ${st.qs.length}`;
    const steps = Array.from({ length: n }, (_, i) => {
      const name = i === st.qs.length ? 'Revisar respuestas' : `Pregunta ${i + 1}: ${st.qs[i].header}${answered(i) ? ' (respondida)' : ''}`;
      const state = i === st.step ? '' : (i < st.qs.length && answered(i) ? 'done' : '');
      return `<button type="button" data-goto="${i}" data-state="${state}" ${i === st.step ? 'aria-current="step"' : ''} aria-label="${esc(name)}" title="${esc(name)}"></button>`;
    }).join('');
    head.innerHTML = `
      <div class="qsheet__row">
        <span class="qsheet__who" id="qs-title">El agente pregunta</span>
        ${queue.length ? `<span class="chip" data-tone="accent">+${queue.length} en cola</span>` : ''}
        <span class="qsheet__count">${label}</span>
        <button type="button" class="btn btn--ghost qsheet__icon" data-act="min" aria-label="Minimizar (Esc)" title="Minimizar (Esc)">—</button>
      </div>
      ${n > 1 ? `<nav class="steps" aria-label="Progreso">${steps}</nav>` : ''}`;
  }

  function optionHtml(q, qi, opt, oi) {
    const type = q.multi ? 'checkbox' : 'radio';
    const value = opt === OTHER ? OTHER : opt.label;
    const checked = st.answers[qi].sel.has(value) ? 'checked' : '';
    const n = oi + 1;
    const keyAttr = n <= 9 ? `aria-keyshortcuts="${n}"` : '';
    if (opt === OTHER) {
      return `<label class="opt opt--other ${q.multi ? 'opt--multi' : ''}">
        <input type="${type}" name="q${qi}" value="${OTHER}" ${checked} ${keyAttr}>
        ${n <= 9 ? `<kbd aria-hidden="true">${n}</kbd>` : '<span></span>'}
        <span><span class="opt__label">Otra respuesta…</span></span>
        <span class="opt__mark" aria-hidden="true"></span></label>`;
    }
    return `<label class="opt ${q.multi ? 'opt--multi' : ''}">
      <input type="${type}" name="q${qi}" value="${esc(value)}" ${checked} ${keyAttr} aria-describedby="d${qi}-${oi}">
      ${n <= 9 ? `<kbd aria-hidden="true">${n}</kbd>` : '<span></span>'}
      <span><span class="opt__label">${esc(opt.label)}</span><span class="opt__desc" id="d${qi}-${oi}">${esc(opt.description)}</span></span>
      <span class="opt__mark" aria-hidden="true"></span></label>`;
  }

  function renderBody(wide) {
    const body = root().querySelector('#qs-body');
    if (isReview()) {
      body.innerHTML = `<p class="qtext" id="qs-desc">Revisa tus respuestas</p><p class="qsub">Puedes editar cualquiera antes de enviarlas al agente.</p>
        <ul class="review">${st.qs.map((q, i) => {
          const a = answerText(i);
          return `<li><span class="review__q">${esc(q.question)}</span><span class="review__a" ${a ? '' : 'data-empty'}>${a ? esc(a) : 'Sin responder'}</span>
            <button type="button" class="btn" data-goto="${i}" aria-label="Editar: ${esc(q.header)}">Editar</button></li>`;
        }).join('')}</ul>`;
      return;
    }
    const qi = st.step;
    const q = st.qs[qi];
    const a = st.answers[qi];
    const previews = q.options.some((o) => o.preview);
    const opts = [...q.options, OTHER].map((o, oi) => optionHtml(q, qi, o, oi)).join('');
    const current = q.options.find((o) => a.sel.has(o.label) && o.preview) || q.options.find((o) => o.preview);
    const inline = !wide && previews && current
      ? `<details class="inline-prev"><summary>Vista previa: ${esc(current.label)}</summary><div class="preview"><pre>${esc(current.preview)}</pre></div></details>` : '';
    body.innerHTML = `
      <div class="qsheet__grid">
        <div>
          <span class="qhdr">${esc(q.header)}</span>
          <p class="qtext" id="qs-desc">${esc(q.question)}</p>
          <p class="qsub">${q.multi ? 'Puedes elegir varias.' : 'Elige una.'} Pulsa ${Math.min(q.options.length + 1, 9) > 1 ? `1–${Math.min(q.options.length + 1, 9)}` : '1'} para elegir.</p>
          <fieldset class="opts"><legend class="sr-only">${esc(q.question)}</legend>${opts}</fieldset>
          <div class="other" ${a.sel.has(OTHER) ? '' : 'hidden'}>
            <label class="sr-only" for="other-${qi}">Otra respuesta para: ${esc(q.question)}</label>
            <textarea id="other-${qi}" placeholder="Escribe tu respuesta… (Ctrl+Enter para avanzar)">${esc(a.other)}</textarea>
          </div>
          ${inline}
        </div>
        ${wide && previews ? `<aside class="preview" aria-label="Vista previa"><div class="preview__cap" id="prev-cap">Vista previa · ${esc(current.label)}</div><pre id="prev-pre">${esc(current.preview)}</pre></aside>` : ''}
      </div>`;
    body.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => onPick(inp)));
    body.querySelectorAll('.opt').forEach((lab) => lab.addEventListener('pointerenter', () => showPreview(lab.querySelector('input').value)));
    const ta = body.querySelector('textarea');
    ta.addEventListener('input', () => { a.other = ta.value; renderFoot(); });
  }

  /** Muestra la vista previa de una opción en el panel derecho (solo en ancho). */
  function showPreview(value) {
    const q = st?.qs[st.step];
    const opt = q?.options.find((o) => o.label === value && o.preview);
    const pre = document.getElementById('prev-pre');
    if (!opt || !pre) return;
    pre.textContent = opt.preview;
    document.getElementById('prev-cap').textContent = `Vista previa · ${opt.label}`;
  }

  function onPick(inp) {
    const qi = st.step;
    const a = st.answers[qi];
    if (st.qs[qi].multi) { inp.checked ? a.sel.add(inp.value) : a.sel.delete(inp.value); }
    else { a.sel = new Set([inp.value]); }
    const other = root().querySelector('.other');
    other.hidden = !a.sel.has(OTHER);
    if (inp.value === OTHER && inp.checked) other.querySelector('textarea').focus();
    showPreview(inp.value);
    const narrowPrev = root().querySelector('.inline-prev');
    if (narrowPrev && inp.value !== OTHER && st.qs[qi].options.some((o) => o.label === inp.value && o.preview)) {
      const wasOpen = narrowPrev.open;
      renderBody(false);
      root().querySelector('.inline-prev').open = wasOpen;
      root().querySelector(`input[value="${CSS.escape(inp.value)}"]`)?.focus();
    }
    renderHead();
    renderFoot();
  }

  function renderFoot() {
    const foot = root().querySelector('.qsheet__foot');
    if (!foot) return;
    if (st.confirming) {
      const n = st.qs.filter((_, i) => answered(i)).length;
      foot.innerHTML = `<div class="confirm" role="alertdialog" aria-labelledby="cf-t"><p id="cf-t">¿Descartar la pregunta? Perderás ${n} respuesta${n === 1 ? '' : 's'} y el agente recibirá «cancelada».</p>
        <button type="button" class="btn" data-act="keep">Seguir respondiendo</button>
        <button type="button" class="btn btn--danger" data-act="discard-yes">Descartar</button></div>`;
      foot.querySelector('[data-act="keep"]').focus();
      return;
    }
    const review = isReview();
    const last = !hasReview() || review;
    const ok = review ? st.qs.every((_, i) => answered(i)) : answered(st.step);
    const missing = review ? st.qs.find((_, i) => !answered(i)) : null;
    const why = ok ? '' : review ? `Falta: ${missing.header}` : 'Elige una opción';
    foot.innerHTML = `
      <button type="button" class="btn btn--ghost" data-act="discard">Descartar</button>
      <span class="spacer"></span>
      <span class="qsheet__why" id="qs-why">${esc(why)}</span>
      ${st.step > 0 ? '<button type="button" class="btn" data-act="back">Atrás</button>' : ''}
      <button type="button" class="btn btn--primary" data-act="${last ? 'send' : 'next'}" ${ok ? '' : 'disabled aria-describedby="qs-why"'}>${last ? (review ? 'Enviar respuestas' : 'Enviar') : 'Siguiente'}</button>`;
  }

  function renderChip() {
    const q = st.qs[Math.min(st.step, st.qs.length - 1)];
    const prog = st.qs.length > 1 ? ` · ${Math.min(st.step + 1, st.qs.length)} de ${st.qs.length}` : '';
    dock().innerHTML = `<button type="button" class="qchip" data-act="restore" aria-label="Pregunta pendiente: ${esc(q.question)}. Responder">
      <span class="qchip__dot" aria-hidden="true"></span>
      <span class="qchip__t"><b>Pregunta pendiente</b> · ${esc(q.header)}${prog}${queue.length ? ` · +${queue.length} en cola` : ''}</span>
      <span class="qchip__go">Responder</span></button>`;
  }

  function focusFirst() {
    const sheet = root().querySelector('.qsheet');
    if (!sheet) return;
    const target = sheet.querySelector('#qs-body input:checked') || sheet.querySelector('#qs-body input, #qs-body .btn') || sheet.querySelector('[data-act="send"]');
    target?.focus();
  }

  function go(step) {
    st.step = Math.max(0, Math.min(step, totalSteps() - 1));
    render();
    focusFirst();
    say(isReview() ? 'Revisar respuestas' : `Pregunta ${st.step + 1} de ${st.qs.length}: ${st.qs[st.step].question}`);
  }

  function minimize() {
    st.minimized = true;
    render();
    dock().querySelector('.qchip').focus();
    say('Pregunta minimizada; sigue pendiente.');
  }

  function send() {
    const rows = st.qs.map((q, i) => `<dt>${esc(q.header)}</dt><dd>${esc(answerText(i))}</dd>`).join('');
    const li = document.createElement('li');
    li.className = 'msg msg--agent';
    li.innerHTML = `<div class="answered"><div class="answered__head"><b>✓</b> Respondiste ${st.qs.length > 1 ? `${st.qs.length} preguntas` : 'la pregunta'} · enviado al agente</div><dl>${rows}</dl></div>`;
    document.getElementById('msgs').append(li);
    li.scrollIntoView({ block: 'end', behavior: 'smooth' });
    say('Respuestas enviadas al agente.');
    close();
  }

  function discard() {
    if (anyAnswered() && !st.confirming) { st.confirming = true; renderFoot(); return; }
    const li = document.createElement('li');
    li.className = 'msg msg--agent';
    li.innerHTML = '<div class="tool"><span class="tool__k">Pregunta</span><span class="tool__a">descartada por el usuario</span></div>';
    document.getElementById('msgs').append(li);
    say('Pregunta descartada.');
    close();
  }

  /** Atajos con ámbito en la hoja: 1–9 fuera de campos de texto, Enter avanza, Esc minimiza, Alt+← atrás. */
  function onKey(e) {
    if (e.isComposing) return;
    const inText = e.target.matches('textarea, input[type="text"], input[type="password"]');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (st.confirming) { st.confirming = false; renderFoot(); return; }
      minimize();
      return;
    }
    if (e.altKey && e.key === 'ArrowLeft' && st.step > 0) { e.preventDefault(); go(st.step - 1); return; }
    if (!inText && /^[1-9]$/.test(e.key) && !isReview() && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const inputs = root().querySelectorAll('#qs-body input');
      const inp = inputs[Number(e.key) - 1];
      if (!inp) return;
      e.preventDefault();
      inp.checked = st.qs[st.step].multi ? !inp.checked : true;
      inp.focus();
      onPick(inp);
      return;
    }
    if (e.key === 'Enter' && (!inText || e.ctrlKey) && !e.target.matches('button')) {
      e.preventDefault();
      root().querySelector('[data-act="next"], [data-act="send"]')?.click();
    }
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act], [data-goto]');
    if (!el || !st) return;
    if (el.dataset.goto !== undefined) { st.confirming = false; go(Number(el.dataset.goto)); return; }
    const act = el.dataset.act;
    if (act === 'min') minimize();
    else if (act === 'restore') { st.minimized = false; render(); focusFirst(); }
    else if (act === 'next') go(st.step + 1);
    else if (act === 'back') go(st.step - 1);
    else if (act === 'send') send();
    else if (act === 'discard') discard();
    else if (act === 'discard-yes') { st.confirming = false; st.answers.forEach((a) => { a.sel.clear(); a.other = ''; }); discard(); }
    else if (act === 'keep') { st.confirming = false; renderFoot(); focusFirst(); }
  });

  window.QuestionSheet = { open, rerender: () => { if (st && !st.minimized) { render(); focusFirst(); } } };
})();
