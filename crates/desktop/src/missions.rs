//! Cliente de misiones: las reglas y las transacciones permanecen en el servicio.
use crate::{DesktopWindow, MissionRow};
use agent_team_client::Client;
use serde_json::{Value, json};
use std::{cell::{Cell, RefCell}, rc::Rc, sync::mpsc, time::Duration};

enum Work { Select(String), Refresh, Command(String, Value) }
struct Update { selected: String, list: Value, detail: Value, teams: Value, error: Option<String>, start_done: bool }

/// Enlaza acciones humanas con la versión mostrada del plan, sin reintentos automáticos.
pub fn bind(window: &DesktopWindow) -> Result<slint::Timer, String> {
    let client = Client::new(crate::socket()?);
    let (send, receive) = mpsc::channel();
    let (output, updates) = mpsc::channel();
    std::thread::spawn(move || run(client, receive, output));
    let current = Rc::new(RefCell::new(Value::Null));
    let selection = Rc::new(RefCell::new(String::new()));
    let starting = Rc::new(Cell::new(false));
    let teams = Rc::new(RefCell::new(Value::Null));
    let team = Rc::new(RefCell::new(json!({"members":[]})));
    let answers = Rc::new(RefCell::new(serde_json::Map::<String, Value>::new()));
    {
        let answers = answers.clone();
        window.on_mission_question(move |key, value| { answers.borrow_mut().insert(key.to_string(), json!(value.as_str())); });
    }
    let weak = window.as_weak();
    let state = current.clone();
    let selected = selection.clone();
    let catalog = teams.clone();
    let draft_answers = answers.clone();
    let start_pending = starting.clone();
    window.on_mission_action(move |action, value| {
        let Some(ui) = weak.upgrade() else { return };
        if action.starts_with("team-") {
            match action.as_str() {
                "team-load" => {
                    if catalog.borrow().is_null() {
                        let _ = send.send(Work::Refresh);
                        ui.set_error("Cargando equipos; vuelve a pulsar Editar equipo cuando termine la actualización.".into());
                        return;
                    }
                    let found = catalog.borrow().as_array().and_then(|teams| teams.iter().find(|t| t["id"] == ui.get_mission_team().as_str()).cloned());
                    let value = found.unwrap_or_else(|| json!({"id":ui.get_mission_team().as_str(),"name":"","members":[]}));
                    ui.set_team_name(text(&value, "name").into());
                    *team.borrow_mut() = value;
                }
                "team-member" | "team-remove" => {
                    let mut draft = team.borrow_mut();
                    let members = draft["members"].as_array_mut().expect("miembros inicializados");
                    members.retain(|member| member["id"] != ui.get_member_id().as_str());
                    if action == "team-member" {
                        members.push(json!({"id":ui.get_member_id().as_str(),"label":ui.get_member_name().as_str(),
                            "path":ui.get_member_path().as_str(),"agent":{"backend":ui.get_member_provider().as_str(),"model":ui.get_member_model().as_str()}}));
                    }
                }
                "team-save" => {
                    let mut draft = team.borrow_mut();
                    draft["id"] = json!(ui.get_mission_team().as_str());
                    draft["name"] = json!(ui.get_team_name().as_str());
                    if send.send(Work::Command("team_put".into(), json!({"team":*draft}))).is_err() {
                        ui.set_error("El cliente de misiones se desconectó".into());
                    }
                }
                _ => {}
            }
            ui.set_team_detail(team.borrow()["members"].as_array().into_iter().flatten().map(|member| format!("{} · {}\n{} · {} · {}",
                text(member, "id"), text(member, "label"), text(member, "path"), text(&member["agent"], "backend"),
                text(&member["agent"], "model"))).collect::<Vec<_>>().join("\n\n").into());
            return;
        }
        let mission = state.borrow();
        let id = selected.borrow().clone();
        let mut params = json!({"mission_id":id,"text":ui.get_mission_text().as_str()});
        let work = match action.as_str() {
            "select" => { *selected.borrow_mut() = value.to_string(); Work::Select(value.to_string()) }
            "refresh" => Work::Refresh,
            "start" => {
                if start_pending.replace(true) { return; }
                ui.set_mission_starting(true);
                let request = format!("desktop-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos());
                Work::Command("mission_start".into(), json!({"request_id":request,"team_id":ui.get_mission_team().as_str(),
                    "coordinator":{"backend":ui.get_mission_provider().as_str(),"model":ui.get_mission_model().as_str()},
                    "objective":ui.get_mission_text().as_str()}))
            }
            "approve" => {
                params["version"] = mission["mission"]["version"].clone();
                params["fingerprint"] = mission["mission"]["fingerprint"].clone();
                Work::Command("mission_approve".into(), params)
            }
            "answer" | "deny" => {
                let Some(pending) = mission["pending"].as_array().and_then(|items| items.first()) else { return };
                params["task_id"] = pending["task_id"].clone();
                params["request_id"] = pending["request_id"].clone();
                params["allow"] = json!(action == "answer");
                params["reason"] = params["text"].clone();
                params["answer"] = json!({"answers":*draft_answers.borrow()});
                Work::Command("mission_answer".into(), params)
            }
            "pause" | "resume" | "cancel" | "message" => Work::Command(format!("mission-{action}").replace('-', "_"), params),
            "retry" | "resolve" => {
                if !ui.get_mission_reconciled() { ui.set_error("Revisa primero los efectos y artefactos de la tarea".into()); return; }
                params["task_id"] = json!(ui.get_mission_task().as_str());
                params["reconciled"] = json!(true);
                params["confirm"] = params["task_id"].clone();
                params["outcome"] = json!(value.as_str());
                params["summary"] = params["text"].clone();
                if action == "retry" {
                    params["fresh"] = json!(ui.get_retry_fresh());
                    if ui.get_retry_provider() != "conservar" {
                        params["agent"] = json!({"backend":ui.get_retry_provider().as_str(),"model":ui.get_retry_model().as_str()});
                    }
                }
                Work::Command(format!("mission_{action}"), params)
            }
            _ => return,
        };
        if send.send(work).is_err() {
            start_pending.set(false);
            ui.set_mission_starting(false);
            ui.set_error("El cliente de misiones se desconectó".into());
        }
    });
    let timer = slint::Timer::default();
    let weak = window.as_weak();
    let mut pending_id = String::new();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        while let Ok(update) = updates.try_recv() {
            if update.start_done { starting.set(false); ui.set_mission_starting(false); }
            if let Some(error) = update.error { ui.set_error(error.into()); }
            if !update.teams.is_null() { *teams.borrow_mut() = update.teams; }
            if update.list.is_null() { continue; }
            ui.set_missions(update.list.as_array().into_iter().flatten().map(|m| MissionRow {
                id: text(m, "id").into(), label: format!("{} · {}\n{}", text(m, "team"), text(m, "stage"), text(m, "objective")).into(),
            }).collect());
            if !update.start_done && !selection.borrow().is_empty() && *selection.borrow() != update.selected { continue; }
            *selection.borrow_mut() = update.selected;
            if update.detail.is_null() && !selection.borrow().is_empty() { continue; }
            let mission = &update.detail["mission"];
            let active = !mission.is_null() && mission["stage"] != "done" && mission["canceled"] != true;
            ui.set_mission_active(active);
            ui.set_mission_paused(mission["paused"] == true);
            ui.set_mission_approval(active && mission["stage"] == "approval");
            let pending = update.detail["pending"].as_array().and_then(|items| items.first()).cloned().unwrap_or(Value::Null);
            let key = format!("{}:{}", selection.borrow(), text(&pending, "request_id"));
            if pending_id != key {
                pending_id = key;
                answers.borrow_mut().clear();
                ui.set_mission_is_question(pending["question"] == true);
                ui.set_mission_pending(if pending.is_null() { String::new() } else {
                    format!("{} · {}\n{}", text(&pending, "task_id"), text(&pending, "tool"),
                        if pending["question"] == true { "Responde las preguntas para continuar".into() } else { serde_json::to_string_pretty(&pending["input"]).unwrap_or_default() })
                }.into());
                let rows = pending["input"]["questions"].as_array().into_iter().flatten().map(|question| crate::QuestionRow {
                    id: question["id"].as_str().filter(|s| !s.is_empty()).unwrap_or_else(|| text(question, "question")).into(),
                    prompt: text(question, "question").into(),
                    secret: question["isSecret"] == true || question["secret"] == true,
                    multi: question["multiSelect"] == true,
                    options: slint::ModelRc::new(slint::VecModel::from(question["options"].as_array().into_iter().flatten()
                        .map(|option| slint::SharedString::from(text(option, "label"))).collect::<Vec<_>>())),
                }).collect::<Vec<_>>();
                ui.set_mission_questions(slint::ModelRc::new(slint::VecModel::from(rows)));
            }
            ui.set_mission_detail(describe(&update.detail).into());
            ui.set_mission_tasks(task_rows(mission));
            *current.borrow_mut() = update.detail;
        }
    });
    Ok(timer)
}

/// Carriles ordenados por miembro y tiempo del intento, usando segundos reales del servicio.
fn task_rows(mission: &Value) -> Vec<crate::MissionTaskRow> {
    let mut tasks = mission["tasks"].as_array().cloned().unwrap_or_default();
    tasks.sort_by(|a, b| text(a, "member_id").cmp(text(b, "member_id")).then(text(a, "id").cmp(text(b, "id"))));
    let origin = tasks.iter().filter_map(|task| task["started_at"].as_u64()).min().unwrap_or_default();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();
    let end = tasks.iter().filter_map(|task| task["started_at"].as_u64().map(|_| task["finished_at"].as_u64().unwrap_or(now))).max().unwrap_or(origin);
    let range = end.saturating_sub(origin).max(1) as f32;
    tasks.iter().map(|task| {
        let started = task["started_at"].as_u64();
        let finished = task["finished_at"].as_u64().unwrap_or(now);
        let dependencies = task["dependencies"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(", ");
        let timing = started.map(|start| format!("{} s", finished.saturating_sub(start))).unwrap_or_else(|| "sin iniciar".into());
        crate::MissionTaskRow {
            id: text(task, "id").into(),
            label: format!("{} · {} · {}", text(task, "member_id"), text(task, "id"), text(&task["status"], "state")).into(),
            detail: format!("{} · Dependencias: {}\n{}", timing, if dependencies.is_empty() { "ninguna" } else { &dependencies }, text(task, "instruction")).into(),
            offset: started.map_or(0.0, |start| start.saturating_sub(origin) as f32 / range),
            span: started.map_or(0.0, |start| finished.saturating_sub(start) as f32 / range),
        }
    }).collect()
}

fn run(client: Client, input: mpsc::Receiver<Work>, output: mpsc::Sender<Update>) {
    let mut selected = String::new();
    let mut active = false;
    loop {
        let mut error = None;
        let mut start_done = false;
        match input.recv_timeout(Duration::from_secs(1)) {
            Ok(Work::Select(id)) => { selected = id; active = true; }
            Ok(Work::Refresh) => active = true,
            Ok(Work::Command(method, params)) => {
                active = true;
                start_done = method == "mission_start";
                match client.call(&method, params) {
                    Ok(value) if method == "mission_start" => selected = text(&value, "mission_id").into(),
                    Ok(_) => {}
                    Err(e) => error = Some(e.to_string()),
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) if !active => continue,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        let list = client.call("mission_list", json!({})).unwrap_or_else(|e| { error = Some(e.to_string()); Value::Null });
        let detail = if selected.is_empty() { Value::Null } else {
            client.call("mission_get", json!({"mission_id":selected})).unwrap_or_else(|e| { error = Some(e.to_string()); Value::Null })
        };
        let teams = client.call("team_list", json!({})).unwrap_or_else(|e| { error = Some(e.to_string()); Value::Null });
        if output.send(Update { selected: selected.clone(), list, detail, teams, error, start_done }).is_err() { break; }
    }
}

fn describe(value: &Value) -> String {
    let mission = &value["mission"];
    if mission.is_null() { return "Selecciona una misión o crea una con un equipo guardado.".into(); }
    let mut text = format!("{}\nEtapa: {} · versión {}\n\n{}\n\n{}", text(mission, "objective"), text(mission, "stage"),
        mission["version"].as_u64().unwrap_or(0), text(mission, "plan"), text(mission, "report"));
    for task in mission["tasks"].as_array().into_iter().flatten() {
        text.push_str(&format!("\n\n{} · {} · {}\n{}\nDependencias: {}",
            self::text(task, "id"), self::text(task, "member_id"),
            self::text(&task["status"], "state"), self::text(task, "instruction"),
            task["dependencies"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(", ")));
        if let Some(error) = task["error"].as_str() { text.push_str(&format!("\nError: {error}")); }
        for artifact in task["artifacts"].as_array().into_iter().flatten() {
            text.push_str(&format!("\n{}", self::text(artifact, "name")));
            for part in artifact["parts"].as_array().into_iter().flatten() {
                if let Some(content) = part["text"].as_str() { text.push('\n'); text.push_str(content); }
                if !part["data"].is_null() {
                    text.push('\n');
                    text.push_str(&serde_json::to_string_pretty(&part["data"]).unwrap_or_default());
                }
            }
        }
    }
    for pending in value["pending"].as_array().into_iter().flatten() {
        text.push_str(&format!("\n\nRespuesta pendiente · {} · {}", self::text(pending, "task_id"), self::text(pending, "tool")));
    }
    let events = mission["events"].as_array();
    if let Some(events) = events.filter(|events| !events.is_empty()) {
        text.push_str("\n\nActividad reciente");
        for event in &events[events.len().saturating_sub(50)..] {
            let detail = ["text", "label", "tool", "summary", "stage", "state"].into_iter()
                .filter_map(|key| event[key].as_str()).collect::<Vec<_>>().join(" · ");
            text.push_str(&format!("\n{} · {} · {} · {}", event["at"].as_u64().unwrap_or(0),
                self::text(event, "task_id"), self::text(event, "kind"), detail));
        }
    }
    text
}
fn text<'a>(value: &'a Value, key: &str) -> &'a str { value[key].as_str().unwrap_or("") }
