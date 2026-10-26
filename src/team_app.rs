//! Equipos y RPC de pestañas (lógica de [`App`](crate::app::App)).

use serde_json::json;

use crate::app::{App, Modal};
use crate::insights::PlanStatus;
use crate::team::{self, TeamMemberLine, TeamPanelView, Teams, TEAM_LOG_MAX, new_mission_id, roster_markdown, session_key, wrap_team_message};
use crate::tui_rpc::{RpcRequest, RpcServer, SessionSnap};

impl App {
    /// Arranca el socket RPC si hay directorio de estado.
    pub(crate) fn start_rpc(&mut self) {
        if self.rpc.is_some() {
            return;
        }
        let Some(dir) = self.state_dir.as_deref() else { return };
        match RpcServer::bind(dir) {
            Ok(s) => self.rpc = Some(s),
            Err(e) => self.notice = Some(format!("RPC TUI no disponible: {e}")),
        }
    }

    /// Atiende peticiones MCP→TUI.
    pub(crate) fn poll_rpc(&mut self) {
        let pending = self.rpc.as_ref().map(RpcServer::drain).unwrap_or_default();
        for req in pending {
            self.handle_rpc(req);
        }
    }

    fn handle_rpc(&mut self, req: RpcRequest) {
        match req {
            RpcRequest::ListSessions { reply } => {
                let list = self.session_snaps();
                let _ = reply.send(json!({ "sessions": list }).to_string());
            }
            RpcRequest::SessionSnapshot { key, reply } => {
                let snap = self.session_snaps().into_iter().find(|s| s.key == key);
                let text = snap.map(|s| json!(s).to_string()).unwrap_or_else(|| json!({ "error": "pestaña desconocida" }).to_string());
                let _ = reply.send(text);
            }
            RpcRequest::SendToSession { key, prompt, reply } => {
                let result = self.send_to_session_key(&key, &prompt);
                let _ = reply.send(result);
            }
        }
    }

    fn send_to_session_key(&mut self, key: &str, prompt: &str) -> String {
        let Some(i) = team::parse_session_key(key) else {
            return json!({ "error": "key inválida" }).to_string();
        };
        let Some(s) = self.sessions.get(i) else {
            return json!({ "error": "pestaña no existe" }).to_string();
        };
        if !self.cwd_allowed(&s.cwd) {
            return json!({ "error": "cwd no permitido" }).to_string();
        }
        let mission = extract_mission_id(prompt);
        if let Some(mid) = mission {
            let max = self.cfg.teams.max_delegate_per_turn;
            let mut counts = self.delegate_counts.lock().expect("delegate_counts");
            let n = counts.entry(mid.clone()).or_insert(0);
            if *n >= max {
                return json!({ "error": "límite de delegaciones por misión" }).to_string();
            }
            *n += 1;
        }
        let text = prompt.to_string();
        let label = self.sessions.get(i).map(|s| s.name.clone()).unwrap_or_default();
        if let Some(s) = self.sessions.get_mut(i) {
            s.ui.chat_scroll = 0;
            s.submit(&text);
            self.push_team_log(format!("→ {key} · {label}"));
            return json!({ "ok": true, "key": key }).to_string();
        }
        json!({ "error": "pestaña no existe" }).to_string()
    }

    fn cwd_allowed(&self, cwd: &str) -> bool {
        let roots = crate::mcp::allowed_roots_for_app(&self.projects);
        let path = std::path::Path::new(cwd);
        roots.iter().any(|r| path.starts_with(r))
    }

    fn session_snaps(&self) -> Vec<SessionSnap> {
        self.sessions
            .iter()
            .enumerate()
            .map(|(i, s)| {
                let plan_summary = (!s.state.plan.is_empty()).then(|| {
                    s.state
                        .plan
                        .iter()
                        .map(|p| {
                            let mark = match p.status {
                                PlanStatus::Pending => "[ ]",
                                PlanStatus::InProgress => "[~]",
                                PlanStatus::Completed => "[x]",
                            };
                            format!("{mark} {}", p.text)
                        })
                        .collect::<Vec<_>>()
                        .join(" · ")
                });
                let last_assistant = s.state.chat.iter().rev().find_map(|c| match c {
                    crate::model::ChatItem::Assistant(t) => Some(t.chars().take(400).collect::<String>()),
                    _ => None,
                });
                SessionSnap {
                    key: session_key(i),
                    label: s.name.clone(),
                    cwd: s.cwd.clone(),
                    backend: s.backend.as_str().to_string(),
                    busy: s.is_busy(),
                    mission_id: self.mission_for_tab.get(&i).cloned(),
                    plan_summary,
                    last_assistant,
                }
            })
            .collect()
    }

    /// Abre el modal de equipos.
    pub(crate) fn open_teams_modal(&mut self) {
        if self.teams_catalog.teams.is_empty() {
            self.notice = Some("no hay equipos en teams.toml (~/.local/state/agent-team-claude/)".into());
            return;
        }
        self.modal = Some(Modal::Teams { sel: 0 });
    }

    /// Activa un equipo: abre pestañas faltantes.
    pub(crate) fn activate_team(&mut self, id: &str) -> Result<(), String> {
        let team = self.teams_catalog.find(id).cloned().ok_or_else(|| format!("equipo desconocido: {id}"))?;
        let team_name = team.name.clone();
        for m in &team.members {
            if !self.projects.projects.iter().any(|p| p.path == m.path) {
                let _ = self.projects.add(&m.path, Some(&m.label));
                if let Some(dir) = &self.state_dir {
                    let _ = self.projects.save(dir);
                }
            }
        }
        for m in &team.members {
            if self.sessions.iter().any(|s| s.cwd == m.path) {
                continue;
            }
            let project = self.projects.projects.iter().find(|p| p.path == m.path).map(|p| p.name.clone()).unwrap_or_else(|| m.label.clone());
            let n = self.sessions.iter().filter(|s| s.cwd == m.path).count() + 1;
            let name = format!("{} #{}", m.label, n);
            self.open_in(m.kind(), &project, &name, &m.path, None)?;
        }
        self.active_team_id = Some(id.to_string());
        self.notice = Some(format!("equipo activo: {}", team_name));
        Ok(())
    }

    /// Envía el texto a todas las pestañas del equipo activo.
    pub(crate) fn broadcast_team(&mut self, user_text: &str) {
        let Some(id) = self.active_team_id.clone() else {
            self.notice = Some("no hay equipo activo · Shift+F2 elige uno o /equipo <id>".into());
            return;
        };
        let Some(team) = self.teams_catalog.find(&id) else {
            self.active_team_id = None;
            return;
        };
        let mission = new_mission_id();
        self.delegate_counts.lock().expect("delegate_counts").insert(mission.clone(), 0);
        let keys: Vec<(usize, &str)> = self.sessions.iter().enumerate().map(|(i, s)| (i, s.cwd.as_str())).collect();
        let roster = roster_markdown(team, &keys);
        let mut sent = 0usize;
        for m in &team.members {
            let Some((i, _)) = self.sessions.iter().enumerate().find(|(_, s)| s.cwd == m.path) else { continue };
            let from = session_key(self.active);
            let body = wrap_team_message(&mission, &from, &roster, user_text);
            self.mission_for_tab.insert(i, mission.clone());
            if let Some(s) = self.sessions.get_mut(i) {
                s.ui.chat_scroll = 0;
                s.submit(&body);
                sent += 1;
            }
        }
        self.push_team_log(format!("broadcast · {mission} · {sent} pestañas"));
        self.notice = Some(format!("misión {mission} · {sent} pestañas"));
    }

    /// Registro A2A para la caja EQUIPO.
    pub(crate) fn push_team_log(&mut self, line: String) {
        self.team_log.push_front(line);
        while self.team_log.len() > TEAM_LOG_MAX {
            self.team_log.pop_back();
        }
    }

    /// Construye la vista del equipo activo para el panel y el árbol.
    pub(crate) fn refresh_team_view(&mut self) {
        self.team_cwds.clear();
        self.team_panel = None;
        let Some(id) = self.active_team_id.as_ref() else { return };
        let Some(team) = self.teams_catalog.find(id) else { return };
        for m in &team.members {
            self.team_cwds.insert(m.path.clone());
        }
        let mission_id = self.mission_for_tab.get(&self.active).cloned();
        let mut members = Vec::new();
        for m in &team.members {
            let slot = self.sessions.iter().enumerate().find(|(_, s)| s.cwd == m.path);
            let (tab_key, busy, phase) = match slot {
                Some((i, s)) => {
                    let phase = s.state.plan.iter().find(|p| p.status == crate::insights::PlanStatus::InProgress).map(|p| p.text.clone());
                    (session_key(i), s.is_busy(), phase)
                }
                None => ("(sin pestaña)".into(), false, None),
            };
            members.push(TeamMemberLine { label: m.label.clone(), tab_key, busy, phase });
        }
        let short_mission = mission_id.as_deref().map(|m| if m.len() > 12 { format!("{}…", &m[..12]) } else { m.to_string() });
        let header_hint = format!("EQ · {} · {}", team.name, short_mission.unwrap_or_else(|| "—".into()));
        let log: Vec<String> = self.team_log.iter().take(6).cloned().collect();
        self.team_panel = Some(TeamPanelView { team_id: team.id.clone(), team_name: team.name.clone(), mission_id, members, log, header_hint });
    }
}

pub(crate) fn extract_mission_id(prompt: &str) -> Option<String> {
    prompt
        .lines()
        .next()
        .and_then(|l| l.strip_prefix("<!-- agent-team"))
        .and_then(|rest| rest.split_whitespace().find_map(|p| p.strip_prefix("mission_id=").map(str::to_string)))
}

/// Carga equipos desde el directorio de estado.
pub fn load_teams(dir: &std::path::Path) -> Teams {
    Teams::load(dir).unwrap_or_default()
}
