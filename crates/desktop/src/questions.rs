//! Formularios locales: ningún borrador se comparte antes de enviar.
use crate::{DesktopWindow, QuestionRow};
use agent_team_protocol::{Command, InteractionKind, InteractionReply, SessionSnapshot};
use serde_json::{Map, Value};
use slint::{ModelRc, VecModel};
use std::{cell::RefCell, collections::{BTreeMap, BTreeSet}, rc::Rc};

#[derive(Default)]
struct Draft {
    interaction: String,
    free: BTreeMap<String, String>,
    selected: BTreeMap<String, BTreeSet<String>>,
}

impl Draft {
    fn answers(&self, questions: &[Value]) -> Map<String, Value> {
        questions.iter().map(|question| {
            let key = key(question);
            let mut values: Vec<_> = self.selected.get(&key).into_iter().flatten().cloned().collect();
            if let Some(text) = self.free.get(&key).filter(|s| !s.trim().is_empty()) { values.push(text.trim().into()); }
            (key, Value::String(values.join(", ")))
        }).collect()
    }
    fn reset_if_changed(&mut self, interaction: &str) {
        if self.interaction != interaction { *self = Self { interaction: interaction.into(), ..Self::default() }; }
    }
}

fn key(question: &Value) -> String {
    question["id"].as_str().filter(|s| !s.is_empty())
        .or_else(|| question["question"].as_str()).unwrap_or_default().into()
}

/// Instala handlers de formulario; `dispatch` envía una única resolución versionada.
pub fn bind(ui: &DesktopWindow, snapshot: Rc<RefCell<Option<SessionSnapshot>>>, dispatch: impl Fn(Command) + 'static) {
    let draft = Rc::new(RefCell::new(Draft::default()));
    {
        let draft = draft.clone();
        let state = snapshot.clone();
        let weak = ui.as_weak();
        ui.on_question_input(move |key, text| {
            let Some(ui) = weak.upgrade() else { return };
            let state = state.borrow();
            let Some(interaction) = state.as_ref().and_then(|s| s.interactions.iter().find(|i| i.kind == InteractionKind::Question)) else { return };
            let mut draft = draft.borrow_mut();
            draft.reset_if_changed(&format!("{}:{}", state.as_ref().expect("sesión").summary.id.0, interaction.id));
            draft.free.insert(key.to_string(), text.to_string());
            let questions = interaction.payload["questions"].as_array().cloned().unwrap_or_default();
            ui.set_questions_complete(draft.answers(&questions).values().all(|v| v.as_str().is_some_and(|s| !s.trim().is_empty())));
        });
    }
    {
        let draft = draft.clone();
        let state = snapshot.clone();
        let weak = ui.as_weak();
        ui.on_question_option(move |key, option, selected| {
            let Some(ui) = weak.upgrade() else { return };
            let state = state.borrow();
            let Some(interaction) = state.as_ref().and_then(|s| s.interactions.iter().find(|i| i.kind == InteractionKind::Question)) else { return };
            let mut draft = draft.borrow_mut();
            draft.reset_if_changed(&format!("{}:{}", state.as_ref().expect("sesión").summary.id.0, interaction.id));
            let values = draft.selected.entry(key.to_string()).or_default();
            if selected { values.insert(option.to_string()); } else { values.remove(option.as_str()); }
            let questions = interaction.payload["questions"].as_array().cloned().unwrap_or_default();
            ui.set_questions_complete(draft.answers(&questions).values().all(|v| v.as_str().is_some_and(|s| !s.trim().is_empty())));
        });
    }
    ui.on_submit_questions(move |send| {
        let state = snapshot.borrow();
        let Some(session) = state.as_ref() else { return };
        let Some(interaction) = session.interactions.iter().find(|i| i.kind == InteractionKind::Question) else { return };
        let mut draft = draft.borrow_mut();
        draft.reset_if_changed(&format!("{}:{}", session.summary.id.0, interaction.id));
        let questions = interaction.payload["questions"].as_array().cloned().unwrap_or_default();
        let reply = if send {
            let answers = draft.answers(&questions);
            if answers.values().any(|v| v.as_str().is_none_or(|s| s.trim().is_empty())) { return; }
            InteractionReply::Answers { answers: Value::Object(answers) }
        } else { InteractionReply::Deny { reason: "Pregunta cancelada".into() } };
        dispatch(Command::Resolve { session: session.summary.id.clone(), interaction_id: interaction.id.clone(), expected_revision: interaction.revision, reply });
    });
}

/// Cambia el formulario solo al cambiar su ID, para conservar edición, foco y selección.
pub fn render(ui: &DesktopWindow, session: &SessionSnapshot) {
    let interaction = session.interactions.iter().find(|i| i.kind == InteractionKind::Question);
    let id = interaction.map_or_else(String::new, |i| format!("{}:{}", session.summary.id.0, i.id));
    if ui.get_question_id().as_str() == id { return; }
    ui.set_question_id(id.into());
    ui.set_questions_complete(false);
    let rows = interaction.and_then(|i| i.payload["questions"].as_array()).into_iter().flatten().map(|q| QuestionRow {
        id: key(q).into(), prompt: q["question"].as_str().unwrap_or_default().into(),
        multi: q["multi"] == true, secret: q["secret"] == true,
        options: ModelRc::new(VecModel::from(q["options"].as_array().into_iter().flatten()
            .filter_map(|o| o["label"].as_str()).map(slint::SharedString::from).collect::<Vec<_>>())),
    }).collect::<Vec<_>>();
    ui.set_questions(ModelRc::new(VecModel::from(rows)));
}
