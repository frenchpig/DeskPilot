//! Relojes monotónicos transmitidos como edades, nunca como marcas entre procesos.
use serde::{Deserialize, Deserializer, Serializer};
use std::time::{Duration, Instant};

pub fn serialize<S: Serializer>(value: &Instant, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_u64(value.elapsed().as_millis().min(u64::MAX as u128) as u64)
}

pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Instant, D::Error> {
    let age = u64::deserialize(deserializer)?;
    Instant::now().checked_sub(Duration::from_millis(age))
        .ok_or_else(|| serde::de::Error::custom("edad monotónica fuera de rango"))
}

pub mod optional {
    use super::*;
    use serde::Serialize;
    pub fn serialize<S: Serializer>(value: &Option<Instant>, serializer: S) -> Result<S::Ok, S::Error> {
        value.map(|v| v.elapsed().as_millis().min(u64::MAX as u128) as u64).serialize(serializer)
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Instant>, D::Error> {
        Option::<u64>::deserialize(deserializer)?.map(|age| {
            Instant::now().checked_sub(Duration::from_millis(age))
                .ok_or_else(|| serde::de::Error::custom("edad monotónica fuera de rango"))
        }).transpose()
    }
}

#[cfg(test)]
mod tests {
    use crate::{event::Event, model::State};
    #[test]
    fn state_roundtrip_preserves_plan_and_relative_clocks() {
        let mut state = State::new("/tmp/project");
        state.user_sent("revisar");
        state.apply(Event::PlanDraft { markdown: "# Plan\n- probar".into(), name: "Plan".into() });
        let wire = serde_json::to_vec(&state).unwrap();
        let restored: State = serde_json::from_slice(&wire).unwrap();
        assert_eq!(restored.plan_markdown, state.plan_markdown);
        assert_eq!(restored.chat, state.chat);
        assert!(restored.turn_started.unwrap().elapsed().as_secs() < 5);
        assert!(restored.notice.is_none());
    }
}
