//! Relevo automático de sesión.
//!
//! Cuando el contexto de una sesión alcanza el umbral de su agente, el servicio avisa (con una gracia para
//! cancelar), pide al agente un traspaso, lo guarda en `<estado>/relevos/<sesión>.md` y lo entrega a una sesión
//! nueva del mismo agente, cwd, perfil y modelo. La sesión vieja queda enlazada con la nueva y, si
//! `[sessions] relay_close_old` lo permite, se hiberna (reversible) en cuanto está quieta.
//!
//! Si algo falla (plantilla ilegible, traspaso vacío o con error, sesión nueva que no arranca) la sesión vieja
//! queda intacta, el relevo automático se desactiva en ella y no hay reintentos en bucle.

use super::*;
use agent_team_core::insights::relay_decision;
use agent_team_protocol::{RelayInfo, RelayState};
use crate::config::SessionsCfg;
use crate::model::ChatItem;
use std::time::{Duration, Instant};

/// Plantilla incluida que pide el traspaso al agente.
const HANDOFF_TEMPLATE: &str = include_str!("../../res/relay-handoff.md");
/// Plantilla incluida del mensaje que recibe la sesión nueva (`{path}` y `{handoff}`).
const CONTINUE_TEMPLATE: &str = include_str!("../../res/relay-continue.md");
/// Lo que se ve en el chat de la sesión vieja mientras el agente redacta el traspaso.
const HANDOFF_SHOWN: &str = "↻ Traspaso de sesión: resumiendo el estado para continuar en una sesión nueva";
/// Aviso en la sesión vieja cuando no se puede dormir por falta de hilo del proveedor.
const KEPT_OPEN_NOTE: &str = "↻ La sesión anterior no tiene hilo del proveedor para reanudarla: queda abierta; ciérrala cuando quieras.";
/// Tamaño máximo de una plantilla propia.
const TEMPLATE_MAX_BYTES: u64 = 64 * 1024;
/// Subcarpeta del estado donde se guardan los traspasos.
const HANDOFF_DIR: &str = "relevos";

/// Fase del relevo de una sesión viva.
#[derive(Clone, Default)]
pub(super) enum RelayPhase {
    /// Vigilando el contexto.
    #[default]
    Idle,
    /// Umbral alcanzado: gracia hasta `deadline` (y su epoch en ms para el cliente).
    Armed { deadline: Instant, deadline_ms: u64 },
    /// Traspaso pedido; se espera el turno que lo redacta (`turns` = turnos que llevaba la sesión).
    Handoff { turns: u64, since: Instant },
    /// Sesión nueva creada; se le entrega `handoff` en cuanto esté lista.
    Booting { to: SessionId, handoff: String, since: Instant },
    /// El relevo falló: no se reintenta solo.
    Failed(String),
    /// El relevo se completó.
    Done,
}

/// Estado de relevo de una sesión: la fase, si el umbral ya se armó sin que el contexto bajara y si el
/// cierre de la sesión vieja quedó aplazado a que esté quieta.
#[derive(Default)]
pub(super) struct RelayRun {
    phase: RelayPhase,
    latched: bool,
    close_pending: bool,
}

/// Tiempos máximos del relevo y si se cierra la sesión vieja, tomados de `[sessions]` al lanzar la sesión.
#[derive(Clone, Copy)]
pub(super) struct Limits {
    handoff: Duration,
    boot: Duration,
    send_retry: Duration,
    close_old: bool,
}

impl Limits {
    /// Toma los límites del relevo de la configuración de sesiones; un tiempo de 0 s se eleva a 1 s para que
    /// el relevo no falle en el primer tick.
    pub(super) fn of(cfg: &SessionsCfg) -> Self {
        let secs = |value: u64| Duration::from_secs(value.max(1));
        Self {
            handoff: secs(cfg.relay_handoff_timeout_secs),
            boot: secs(cfg.relay_boot_timeout_secs),
            send_retry: secs(cfg.relay_send_retry_secs),
            close_old: cfg.relay_close_old,
        }
    }
}

impl Default for Limits {
    fn default() -> Self {
        Self::of(&SessionsCfg::default())
    }
}

/// Enlaces persistidos de una sesión con sus relevos.
pub(super) struct Links {
    from: Option<SessionId>,
    to: Option<SessionId>,
    chain: u32,
    previous_at: u64,
}

impl Links {
    /// Toma los enlaces de una sesión guardada.
    pub(super) fn of(record: &Saved) -> Self {
        Self {
            from: record.relayed_from.clone(),
            to: record.relayed_to.clone(),
            chain: record.relay_chain,
            previous_at: record.snapshot.summary.relay.as_ref().map_or(0, |relay| relay.at_tokens),
        }
    }
}

/// Estado de relevo que ve el cliente.
///
/// @param run fase en memoria de la sesión, si la hay.
/// @param links enlaces persistidos.
/// @param at_tokens umbral actual; `None` conserva el último publicado.
/// @returns `None` si la sesión ni usa relevo ni forma parte de una cadena.
pub(super) fn info(run: Option<&RelayRun>, links: Links, at_tokens: Option<u64>) -> Option<RelayInfo> {
    let at_tokens = at_tokens.unwrap_or(links.previous_at);
    let linked = links.from.is_some() || links.to.is_some();
    if at_tokens == 0 && !linked && run.is_none_or(|run| matches!(run.phase, RelayPhase::Idle)) {
        return None;
    }
    let phase = run.map(|run| &run.phase);
    let (state, deadline, reason) = match phase {
        Some(RelayPhase::Armed { deadline_ms, .. }) => (RelayState::Armed, Some(*deadline_ms), None),
        Some(RelayPhase::Handoff { .. } | RelayPhase::Booting { .. }) => (RelayState::Handoff, None, None),
        Some(RelayPhase::Failed(reason)) => (RelayState::Failed, None, Some(reason.clone())),
        Some(RelayPhase::Done) => (RelayState::Done, None, None),
        _ if links.to.is_some() => (RelayState::Done, None, None),
        _ => (RelayState::Idle, None, None),
    };
    Some(RelayInfo { state, at_tokens, deadline, chain: links.chain, from: links.from, to: links.to, reason })
}

/// Estado de relevo de una sesión recién leída de disco: las fases en curso no sobreviven al reinicio.
pub(super) fn info_after_restart(record: &Saved) -> Option<RelayInfo> {
    info(None, Links::of(record), None)
}

/// La sesión terminó su turno y nada la ocupa: sin subagentes, permisos ni preguntas pendientes ni cola.
fn is_quiet(live: &Live, queued: bool) -> bool {
    !Sessions::is_active(live) && live.state.queued.is_empty() && live.state.queued_asks.is_empty() && !queued
}

/// Texto del traspaso: lo que el asistente respondió tras el último mensaje de la persona.
///
/// @param chat conversación de la sesión.
/// @returns el texto, o el motivo si el turno falló, se interrumpió o no produjo texto.
fn handoff_from_chat(chat: &[ChatItem]) -> std::result::Result<String, String> {
    let start = chat.iter().rposition(|item| matches!(item, ChatItem::User(_))).map_or(0, |at| at + 1);
    let turn = &chat[start..];
    if let Some(ChatItem::Error(why)) = turn.iter().find(|item| matches!(item, ChatItem::Error(_))) {
        return Err(format!("el turno del traspaso falló: {why}"));
    }
    if turn.iter().any(|item| matches!(item, ChatItem::Note(note) if note.starts_with("turno interrumpido"))) {
        return Err("el turno del traspaso se interrumpió".into());
    }
    let text: Vec<&str> = turn.iter().filter_map(|item| match item { ChatItem::Assistant(text) => Some(text.trim()), _ => None }).filter(|text| !text.is_empty()).collect();
    if text.is_empty() {
        return Err("el agente no redactó el traspaso".into());
    }
    Ok(text.join("\n\n"))
}

/// Texto que pide el traspaso: la plantilla propia si se configuró o la incluida.
///
/// @param path archivo de plantilla; vacío = la incluida.
/// @returns el texto, o el motivo si el archivo no se puede leer o está vacío.
fn load_template(path: &str) -> std::result::Result<String, String> {
    use std::io::Read;
    if path.trim().is_empty() {
        return Ok(HANDOFF_TEMPLATE.to_string());
    }
    let mut text = String::new();
    std::fs::File::open(path).and_then(|file| file.take(TEMPLATE_MAX_BYTES).read_to_string(&mut text))
        .map_err(|error| format!("no se pudo leer la plantilla de traspaso {path}: {error}"))?;
    if text.trim().is_empty() {
        return Err(format!("la plantilla de traspaso {path} está vacía"));
    }
    Ok(text)
}

/// Mensaje que recibe la sesión nueva con el traspaso y la ruta donde quedó guardado.
fn continue_message(handoff: &str, path: &Path) -> String {
    CONTINUE_TEMPLATE.replace("{path}", &path.to_string_lossy()).replace("{handoff}", handoff)
}

/// Milisegundos desde el epoch.
fn epoch_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

impl Sessions {
    /// Avanza el relevo de todas las sesiones; se llama una vez por tick.
    ///
    /// @returns `true` si algo cambió y hay que persistir.
    pub(super) fn advance_relays(&mut self) -> Result<bool> {
        let ids: std::collections::BTreeSet<SessionId> = self.live.keys().chain(self.relays.keys()).cloned().collect();
        let mut changed = false;
        for id in ids {
            changed |= self.relay_step(&id)?;
        }
        Ok(changed)
    }

    /// Un paso del relevo de una sesión según su fase.
    fn relay_step(&mut self, id: &SessionId) -> Result<bool> {
        let phase = self.relays.get(id).map(|run| run.phase.clone()).unwrap_or_default();
        if let RelayPhase::Booting { to, handoff, since } = phase {
            return self.relay_boot(id, &to, &handoff, since);
        }
        if !self.live.contains_key(id) || self.draining {
            if matches!(phase, RelayPhase::Armed { .. } | RelayPhase::Handoff { .. }) && !self.draining {
                self.relays.remove(id);
            }
            return Ok(false);
        }
        match phase {
            RelayPhase::Idle => self.relay_watch(id),
            RelayPhase::Armed { deadline, .. } => self.relay_countdown(id, deadline),
            RelayPhase::Handoff { turns, since } => self.relay_collect(id, turns, since),
            RelayPhase::Done => self.relay_retry_close(id),
            RelayPhase::Booting { .. } | RelayPhase::Failed(_) => Ok(false),
        }
    }

    /// Hay un traspaso en marcha (redacción o entrega): ni se entregan ni se aceptan mensajes en la sesión
    /// vieja, porque el traspaso se lee como la respuesta al último mensaje de la persona.
    pub(super) fn relay_in_flight(&self, id: &SessionId) -> bool {
        matches!(self.relays.get(id).map(|run| &run.phase), Some(RelayPhase::Handoff { .. } | RelayPhase::Booting { .. }))
    }

    /// Reintenta el cierre de la sesión vieja que se aplazó por no estar quieta.
    ///
    /// @returns `true` si algo cambió y hay que persistir.
    fn relay_retry_close(&mut self, id: &SessionId) -> Result<bool> {
        if !self.relays.get(id).is_some_and(|run| run.close_pending) || !self.relay_close_old(id) {
            return Ok(false);
        }
        self.publish(id)?;
        Ok(true)
    }

    /// Cierra la sesión vieja de un relevo terminado: la hiberna (reversible) si está quieta y tiene hilo del
    /// proveedor; si no está quieta aplaza el cierre a que lo esté; si no tiene hilo la deja viva con una nota.
    ///
    /// @returns `true` si la sesión cambió (hibernada o con nota nueva) y hay que publicarla.
    fn relay_close_old(&mut self, id: &SessionId) -> bool {
        let quiet = self.relay_quiet(id) && !self.resuming.contains_key(id);
        let resumable = self.saved.get(id).is_some_and(|record| record.resume.is_some());
        self.relays.entry(id.clone()).or_default().close_pending = !quiet;
        if !quiet {
            return false;
        }
        if resumable {
            self.hibernate(id);
            return true;
        }
        let Some(live) = self.live.get_mut(id) else { return false };
        live.state.provider_note(KEPT_OPEN_NOTE.to_string());
        true
    }

    /// La persona volvió a usar la sesión vieja (mensaje o recuperación): se cancela el cierre aplazado para
    /// que no se hiberne en cuanto quede quieta. El aplazamiento no se persiste: tras reiniciar el servicio
    /// ninguna sesión sigue viva, así que no hay nada que reevaluar al arrancar.
    pub(super) fn relay_keep_open(&mut self, id: &SessionId) {
        if let Some(run) = self.relays.get_mut(id) {
            run.close_pending = false;
        }
    }

    /// Pasa a la sesión nueva los mensajes que la persona dejó en cola en la vieja durante el traspaso: el
    /// trabajo sigue allí y la vieja se cierra o queda de archivo, así que su cola no debe quedarse varada.
    ///
    /// Los de la vieja van antes de los que la nueva ya tuviera (son más antiguos), pero después de los `lead`
    /// primeros (el traspaso, que debe llegar antes que cualquier mensaje). Solo pasan los que caben en el máximo
    /// de la cola: el resto se queda en la vieja, en orden, y se registra. Una entrega incierta conserva su marca
    /// (no se repite sola: hay que resolverla en la cola nueva) y se avisa en el chat.
    /// Si la sesión nueva no existe, la cola se conserva. El total de bytes retenido no cambia al moverla.
    ///
    /// @param lead cantidad de ítems al frente de la cola nueva que deben seguir primero.
    fn relay_move_queue(&mut self, id: &SessionId, to: &SessionId, lead: usize) {
        let Some(room) = self.saved.get(to).map(|new| crate::session_queue::MAX_ITEMS.saturating_sub(new.queue.items.len())) else { return };
        let Some(old) = self.saved.get_mut(id) else { return };
        let count = room.min(old.queue.items.len());
        let moved: Vec<_> = old.queue.items.drain(..count).collect();
        let (left, paused) = (old.queue.items.len(), old.queue.paused);
        if left > 0 {
            crate::lifecycle::log(Some(&id.0), "relay_queue_left", format_args!("to={} left={left}", to.0));
        }
        if moved.is_empty() {
            return;
        }
        let (count, uncertain) = (moved.len(), moved.iter().any(|item| item.uncertain));
        let Some(new) = self.saved.get_mut(to) else { return };
        let at = lead.min(new.queue.items.len());
        for item in moved.into_iter().rev() {
            new.queue.items.insert(at, item);
        }
        new.queue.paused |= paused;
        let warning = if uncertain { " Una tiene la entrega incierta: revísala en la cola antes de continuar." } else { "" };
        if let Some(live) = self.live.get_mut(to) {
            live.state.provider_note(format!("↻ {count} mensaje(s) en cola de la sesión anterior pasaron a esta cola.{warning}"));
        }
    }

    /// La sesión está viva, sin trabajo en curso y sin mensajes en cola.
    fn relay_quiet(&self, id: &SessionId) -> bool {
        match (self.live.get(id), self.saved.get(id)) {
            (Some(live), Some(record)) => is_quiet(live, !record.queue.items.is_empty()),
            _ => false,
        }
    }

    /// Al cerrar un turno, arma el relevo si el contexto alcanzó el umbral.
    fn relay_watch(&mut self, id: &SessionId) -> Result<bool> {
        let (Some(live), Some(record)) = (self.live.get(id), self.saved.get(id)) else { return Ok(false) };
        if live.relay_at == 0 || record.relayed_to.is_some() || !self.relay_quiet(id) {
            return Ok(false);
        }
        let (context, at, chain, max) = (live.state.context_tokens, live.relay_at, record.relay_chain, live.relay_max_chain);
        let run = self.relays.entry(id.clone()).or_default();
        let (fire, armed) = relay_decision(context, at, chain, max, run.latched);
        run.latched = armed;
        if fire {
            let cause = format!("Contexto en {} tokens", context);
            self.relay_arm(id, &cause)
        } else {
            Ok(false)
        }
    }

    /// Avisa del relevo y abre la gracia en la que se puede cancelar.
    ///
    /// @param cause motivo que abre el aviso («Contexto en N tokens», «Relevo pedido»).
    fn relay_arm(&mut self, id: &SessionId, cause: &str) -> Result<bool> {
        let Some(live) = self.live.get_mut(id) else { return Ok(false) };
        let grace = live.relay_grace;
        live.state.provider_note(format!(
            "↻ {cause}: la sesión se releva en {} s con un traspaso a una sesión nueva. Cancela el relevo si prefieres seguir aquí.",
            grace.as_secs(),
        ));
        let deadline_ms = epoch_ms().saturating_add(u64::try_from(grace.as_millis()).unwrap_or(u64::MAX));
        self.relays.entry(id.clone()).or_default().phase = RelayPhase::Armed { deadline: Instant::now() + grace, deadline_ms };
        self.refresh(id)?;
        Ok(true)
    }

    /// Durante la gracia: si la persona volvió a escribir se pospone; al vencer, empieza el traspaso.
    fn relay_countdown(&mut self, id: &SessionId, deadline: Instant) -> Result<bool> {
        if !self.relay_quiet(id) {
            return self.relay_reset(id, false, "↻ Relevo pospuesto: la sesión volvió a trabajar; se reevalúa al terminar el turno.");
        }
        if Instant::now() < deadline {
            return Ok(false);
        }
        self.relay_begin(id, deadline)
    }

    /// Vuelve a vigilar el contexto.
    ///
    /// @param latched `true` evita volver a armar hasta que el contexto baje (relevo cancelado).
    /// @param note aviso para el chat de la sesión.
    fn relay_reset(&mut self, id: &SessionId, latched: bool, note: &str) -> Result<bool> {
        let run = self.relays.entry(id.clone()).or_default();
        run.phase = RelayPhase::Idle;
        run.latched = latched;
        if let Some(live) = self.live.get_mut(id) {
            live.state.provider_note(note.to_string());
        }
        self.refresh(id)?;
        Ok(true)
    }

    /// Pide el traspaso al agente. Si el agente aún no acepta mensajes (Cursor tarda un instante en cerrar el
    /// proceso del turno) se reintenta en el siguiente tick hasta `SEND_RETRY` después de `due`.
    fn relay_begin(&mut self, id: &SessionId, due: Instant) -> Result<bool> {
        let Some(live) = self.live.get_mut(id) else { return Ok(false) };
        let prompt = match load_template(&live.relay_template) {
            Ok(prompt) => prompt,
            Err(reason) => return self.relay_fail(id, &reason),
        };
        if let Err(error) = live.host.send_user(&prompt, &[]) {
            return if due.elapsed() > live.relay_limits.send_retry { self.relay_fail(id, &format!("no se pudo pedir el traspaso: {error}")) } else { Ok(false) };
        }
        live.state.user_sent(HANDOFF_SHOWN);
        let phase = RelayPhase::Handoff { turns: live.state.turns, since: Instant::now() };
        self.relays.entry(id.clone()).or_default().phase = phase;
        self.refresh(id)?;
        Ok(true)
    }

    /// Espera el turno del traspaso; al terminar lo guarda y crea la sesión nueva.
    fn relay_collect(&mut self, id: &SessionId, turns: u64, since: Instant) -> Result<bool> {
        let Some(live) = self.live.get(id) else { return Ok(false) };
        if Sessions::is_active(live) || live.state.turns <= turns {
            return if since.elapsed() > live.relay_limits.handoff { self.relay_fail(id, "el traspaso tardó demasiado") } else { Ok(false) };
        }
        match handoff_from_chat(&live.state.chat) {
            Ok(text) => self.relay_spawn(id, &text),
            Err(reason) => self.relay_fail(id, &reason),
        }
    }

    /// Guarda el traspaso y arranca la sesión nueva con el mismo agente, cwd, perfil y modo actuales.
    fn relay_spawn(&mut self, id: &SessionId, text: &str) -> Result<bool> {
        let path = self.directory.join(HANDOFF_DIR).join(format!("{}.md", id.0));
        let saved = path.parent().map_or(Ok(()), |dir| std::fs::create_dir_all(dir).map_err(|error| error.to_string()))
            .and_then(|()| crate::store::write_atomic(&path, text).map_err(|error| error.to_string()));
        if let Err(error) = saved {
            return self.relay_fail(id, &format!("no se pudo guardar el traspaso: {error}"));
        }
        let to = match self.relay_create(id) {
            Ok(to) => to,
            Err(reason) => return self.relay_fail(id, &reason),
        };
        let handoff = continue_message(text, &path);
        self.relays.entry(id.clone()).or_default().phase = RelayPhase::Booting { to: to.clone(), handoff, since: Instant::now() };
        let Some(chain) = self.saved.get(id).map(|record| record.relay_chain + 1) else {
            return self.relay_fail(id, "la sesión se cerró mientras arrancaba la nueva");
        };
        self.relay_copy_label(id, &to);
        if let Some(record) = self.saved.get_mut(&to) {
            record.relayed_from = Some(id.clone());
            record.relay_chain = chain;
        }
        self.persist_now = true;
        self.refresh(&to)?;
        self.refresh(id)?;
        Ok(true)
    }

    /// Crea la sesión que releva a `id`, con el modelo y los modos que tiene ahora.
    ///
    /// @returns su identificador, o el motivo si no arrancó.
    fn relay_create(&mut self, id: &SessionId) -> std::result::Result<SessionId, String> {
        let (Some(live), Some(record)) = (self.live.get(id), self.saved.get(id)) else { return Err("la sesión ya no está activa".into()) };
        let summary = &record.snapshot.summary;
        let (agent, cwd, config) = (summary.agent, summary.cwd.clone(), record.config.clone());
        let mut options = record.options.clone().unwrap_or_default();
        let current = [
            (&mut options.model, &live.state.model),
            (&mut options.permission_mode, &live.state.permission_mode),
            (&mut options.collaboration_mode, &live.state.collaboration_mode),
        ];
        for (slot, value) in current.into_iter().filter(|(_, value)| !value.is_empty()) {
            slot.clone_from(value);
        }
        let reply = self.create(agent, cwd, config, None, Some(options)).map_err(|error| format!("la sesión nueva no arrancó: {}", error.message))?;
        serde_json::from_value(reply["session"].clone()).map_err(|error| format!("respuesta inválida al crear la sesión nueva: {error}"))
    }

    /// Entrega el traspaso a la sesión nueva en cuanto acepta mensajes; si no lo hace a tiempo, el relevo falla.
    fn relay_boot(&mut self, id: &SessionId, to: &SessionId, handoff: &str, since: Instant) -> Result<bool> {
        if !self.live.contains_key(to) {
            return self.relay_fail(id, "la sesión nueva se cerró antes de recibir el traspaso");
        }
        let queued_before = self.saved.get(to).map_or(0, |record| record.queue.items.len());
        let sent = self.control(to, Command::Send { session: to.clone(), text: handoff.to_string(), attachments: Vec::new() });
        if sent.is_err() {
            let boot_timeout = self.live.get(id).map_or_else(|| Limits::default().boot, |live| live.relay_limits.boot);
            return if since.elapsed() > boot_timeout { self.relay_fail(id, "la sesión nueva no quedó lista para recibir el traspaso") } else { Ok(false) };
        }
        let lead = self.relay_handoff_first(to, queued_before);
        self.relay_finish(id, to, lead)
    }

    /// Si el traspaso quedó encolado al final de la cola de la sesión nueva (en vez de entregarse), lo pasa al
    /// frente para que llegue antes que los mensajes que ya había.
    ///
    /// @param queued_before largo de la cola nueva antes de enviar el traspaso.
    /// @returns cuántos ítems deben seguir al frente (1 si el traspaso está encolado, 0 si se entregó directo).
    fn relay_handoff_first(&mut self, to: &SessionId, queued_before: usize) -> usize {
        let Some(record) = self.saved.get_mut(to) else { return 0 };
        if record.queue.items.len() <= queued_before {
            return 0;
        }
        record.queue.items.rotate_right(1);
        1
    }

    /// Copia a la sesión nueva la etiqueta que tiene ahora la vieja (puede haberse renombrado durante el relevo).
    ///
    /// @returns la etiqueta, o `None` si la sesión vieja ya no está registrada.
    fn relay_copy_label(&mut self, id: &SessionId, to: &SessionId) -> Option<String> {
        let label = self.saved.get(id)?.snapshot.summary.label.clone();
        if let Some(record) = self.saved.get_mut(to) {
            record.snapshot.summary.label.clone_from(&label);
        }
        Some(label)
    }

    /// La sesión nueva recibió el traspaso: enlaza ambas, avisa en la vieja y la cierra si procede; el resumen
    /// se publica después del cierre para que los clientes vean `Done` y la vieja ya dormida.
    fn relay_finish(&mut self, id: &SessionId, to: &SessionId, lead: usize) -> Result<bool> {
        let Some(label) = self.relay_copy_label(id, to) else {
            return self.relay_fail(id, "la sesión vieja ya no está registrada");
        };
        if let Some(record) = self.saved.get_mut(id) {
            record.relayed_to = Some(to.clone());
        }
        let close_old = self.live.get(id).is_some_and(|live| live.relay_limits.close_old);
        self.relay_move_queue(id, to, lead);
        self.relays.entry(id.clone()).or_default().phase = RelayPhase::Done;
        if let Some(live) = self.live.get_mut(id) {
            live.state.provider_note(format!("↻ Sesión relevada: el trabajo continúa en la sesión nueva «{label}»."));
        }
        if close_old {
            self.relay_close_old(id);
        }
        crate::lifecycle::log(Some(&id.0), "relay_done", format_args!("to={}", to.0));
        self.persist_now = true;
        self.publish(id)?;
        self.publish(to)?;
        Ok(true)
    }

    /// El relevo falló: descarta la sesión nueva si ya existía, deja la vieja intacta y apaga su relevo.
    fn relay_fail(&mut self, id: &SessionId, reason: &str) -> Result<bool> {
        if let Some(RelayPhase::Booting { to, .. }) = self.relays.get(id).map(|run| run.phase.clone()) {
            self.live.remove(&to);
            self.relays.remove(&to);
            if let Err(error) = self.delete(&to) {
                crate::lifecycle::log(Some(&to.0), "relay_discard_failed", format_args!("{}", error.message));
            }
        }
        let run = self.relays.entry(id.clone()).or_default();
        run.phase = RelayPhase::Failed(reason.to_string());
        run.latched = true;
        if let Some(live) = self.live.get_mut(id) {
            live.state.chat.push(ChatItem::Error(format!("↻ Relevo fallido: {reason}. La sesión sigue intacta y no se releva sola.")));
        }
        crate::lifecycle::log(Some(&id.0), "relay_failed", format_args!("{reason}"));
        self.publish(id)?;
        Ok(true)
    }

    /// Solo para pruebas: guarda un traspaso ficticio y arranca la sesión nueva sin esperar al agente.
    #[cfg(all(test, unix))]
    pub(super) fn relay_spawn_for_test(&mut self, id: &SessionId) -> Result<bool> {
        self.relay_spawn(id, "## Objetivo\nprueba")
    }

    /// Solo para pruebas: deja aplazado el cierre de la sesión vieja, como si no hubiera estado quieta.
    #[cfg(all(test, unix))]
    pub(super) fn relay_defer_close_for_test(&mut self, id: &SessionId) {
        self.relays.entry(id.clone()).or_default().close_pending = true;
    }

    /// Solo para pruebas: el cierre de la sesión vieja sigue aplazado.
    #[cfg(all(test, unix))]
    pub(super) fn relay_close_pending(&self, id: &SessionId) -> bool {
        self.relays.get(id).is_some_and(|run| run.close_pending)
    }

    /// Publica el resumen de una sesión: por `refresh` si está viva, o recalculando su estado de relevo si no.
    fn publish(&mut self, id: &SessionId) -> Result<()> {
        if self.live.contains_key(id) {
            return self.refresh(id);
        }
        let Some(record) = self.saved.get_mut(id) else { return Ok(()) };
        record.snapshot.summary.relay = info(self.relays.get(id), Links::of(record), None);
        record.snapshot.panels["queue"] = record.queue.view();
        record.invalidate_panels_rev();
        record.snapshot.summary.revision += 1;
        self.journal.push(SessionEvent::Upsert(record.snapshot.summary.clone()));
        Ok(())
    }

    /// Relevo manual («relevar ahora»): con gracia configurada la abre para poder cancelar; si la gracia ya
    /// corre, o no está configurada, pide el traspaso de inmediato sin esperar al umbral ni al vencimiento.
    ///
    /// Si el agente aún no acepta mensajes, el traspaso se pide en los ticks siguientes.
    ///
    /// @throws si ya hay un relevo en curso, la sesión ya fue relevada, está trabajando o el servicio se reinicia.
    pub(super) fn relay_now(&mut self, id: &SessionId) -> Result<()> {
        if self.draining {
            return Err(conflict("el servicio se está reiniciando; reintenta en unos segundos"));
        }
        if self.saved.get(id).ok_or_else(not_found)?.relayed_to.is_some() {
            return Err(conflict("esta sesión ya fue relevada"));
        }
        if self.relay_in_flight(id) {
            return Err(conflict("ya hay un relevo en curso"));
        }
        if !self.live.contains_key(id) {
            return Err(conflict("sesión interrumpida; requiere recuperación explícita"));
        }
        if !self.relay_quiet(id) {
            return Err(conflict("espera a que termine el turno antes de relevar"));
        }
        let armed = matches!(self.relays.get(id).map(|run| &run.phase), Some(RelayPhase::Armed { .. }));
        let grace = self.live.get(id).map(|live| live.relay_grace).ok_or_else(not_found)?;
        if !armed && !grace.is_zero() {
            self.relay_arm(id, "Relevo pedido")?;
            return Ok(());
        }
        let now = Instant::now();
        self.relays.entry(id.clone()).or_default().phase = RelayPhase::Armed { deadline: now, deadline_ms: epoch_ms() };
        self.relay_begin(id, now)?;
        match self.relays.get(id).map(|run| &run.phase) {
            Some(RelayPhase::Failed(reason)) => Err(unavailable(reason)),
            _ => Ok(()),
        }
    }

    /// Cancela el relevo armado, o descarta el aviso de uno fallido: no vuelve a armarse hasta que el contexto baje.
    ///
    /// @throws si no hay un relevo en gracia ni fallido.
    pub(super) fn relay_cancel(&mut self, id: &SessionId) -> Result<()> {
        match self.relays.get(id).map(|run| &run.phase) {
            Some(RelayPhase::Armed { .. }) => {
                self.relay_reset(id, true, "↻ Relevo cancelado: la sesión sigue aquí.")?;
            }
            Some(RelayPhase::Failed(_)) => {
                let run = self.relays.entry(id.clone()).or_default();
                (run.phase, run.latched) = (RelayPhase::Idle, true);
                self.publish(id)?;
            }
            _ => return Err(conflict("no hay un relevo armado ni fallido que cancelar")),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(text: &str) -> ChatItem { ChatItem::User(text.into()) }
    fn assistant(text: &str) -> ChatItem { ChatItem::Assistant(text.into()) }

    #[test]
    fn el_traspaso_es_el_texto_posterior_al_ultimo_mensaje_de_la_persona() {
        let chat = [assistant("viejo"), user("pide"), assistant("## Objetivo"), assistant("## Pendientes")];
        assert_eq!(handoff_from_chat(&chat).unwrap(), "## Objetivo\n\n## Pendientes");
    }

    #[test]
    fn un_traspaso_vacio_con_error_o_interrumpido_se_rechaza() {
        assert!(handoff_from_chat(&[assistant("viejo"), user("pide")]).unwrap_err().contains("no redactó"));
        assert!(handoff_from_chat(&[user("pide"), assistant("  ")]).is_err());
        let failed = [user("pide"), assistant("parcial"), ChatItem::Error("el turno terminó con error: x".into())];
        assert!(handoff_from_chat(&failed).unwrap_err().contains("falló"));
        let cut = [user("pide"), assistant("parcial"), ChatItem::Note("turno interrumpido (interrumpido)".into())];
        assert!(handoff_from_chat(&cut).unwrap_err().contains("interrumpió"));
    }

    #[test]
    fn la_plantilla_incluida_se_usa_si_no_hay_propia_y_una_ilegible_falla() {
        assert!(load_template("").unwrap().contains("## Siguiente paso"));
        assert!(load_template("/no/existe/plantilla.md").unwrap_err().contains("no se pudo leer"));
        let dir = std::env::temp_dir().join(format!("relay-template-{}", crate::missions::id().unwrap()));
        std::fs::create_dir(&dir).unwrap();
        let own = dir.join("t.md");
        std::fs::write(&own, "resume y nada más").unwrap();
        assert_eq!(load_template(own.to_str().unwrap()).unwrap(), "resume y nada más");
        std::fs::write(&own, "  \n").unwrap();
        assert!(load_template(own.to_str().unwrap()).unwrap_err().contains("vacía"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn el_mensaje_de_continuacion_lleva_el_traspaso_y_la_ruta() {
        let text = continue_message("## Objetivo\nX", Path::new("/estado/relevos/a.md"));
        assert!(text.contains("## Objetivo\nX") && text.contains("/estado/relevos/a.md"));
        assert!(!text.contains("{handoff}") && !text.contains("{path}"));
    }

    #[test]
    fn el_estado_de_relevo_se_deriva_de_la_fase_y_los_enlaces() {
        let links = |from: Option<&str>, to: Option<&str>| Links { from: from.map(|s| SessionId(s.into())), to: to.map(|s| SessionId(s.into())), chain: 1, previous_at: 0 };
        assert_eq!(info(None, links(None, None), Some(0)), None, "Claude sin relevo ni cadena no publica nada");
        assert_eq!(info(None, links(None, None), Some(200_000)).unwrap().state, RelayState::Idle);
        let armed = RelayRun { phase: RelayPhase::Armed { deadline: Instant::now(), deadline_ms: 7 }, latched: true, ..RelayRun::default() };
        let shown = info(Some(&armed), links(None, None), Some(200_000)).unwrap();
        assert_eq!((shown.state, shown.deadline), (RelayState::Armed, Some(7)));
        let failed = RelayRun { phase: RelayPhase::Failed("x".into()), latched: true, ..RelayRun::default() };
        assert_eq!(info(Some(&failed), links(None, None), Some(1)).unwrap().reason.as_deref(), Some("x"));
        let done = info(None, links(Some("a"), Some("b")), None).unwrap();
        assert_eq!((done.state, done.chain), (RelayState::Done, 1));
        assert_eq!(info(None, links(Some("a"), None), None).unwrap().state, RelayState::Idle, "la sesión nueva sigue vigilando");
    }

    #[test]
    fn los_tiempos_del_relevo_valen_al_menos_un_segundo() {
        let cfg = SessionsCfg { relay_handoff_timeout_secs: 0, relay_boot_timeout_secs: 0, relay_send_retry_secs: 0, ..SessionsCfg::default() };
        let limits = Limits::of(&cfg);
        let one = Duration::from_secs(1);
        assert!(limits.handoff >= one && limits.boot >= one && limits.send_retry >= one);
    }
}
