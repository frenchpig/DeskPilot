//! Proyecciones legibles: la interfaz no muestra los contratos JSON del servicio.
use agent_team_protocol::SessionSnapshot;
use serde_json::Value;

/// Resume un panel conservando el orden del servicio y estados vacíos explícitos.
pub fn render(snapshot: &SessionSnapshot, panel: &str) -> String {
    let data = &snapshot.panels;
    let text = match panel {
        "Estado" => format!("{}\n{}\nModelo: {}\nTurnos: {}\nContexto: {} / {}\nCosto: ${:.4}\nCambios: +{} −{}\n\n{}",
            snapshot.summary.agent.label(), snapshot.summary.cwd, snapshot.model,
            number(data, "turns"), number(data, "context_tokens"), number(data, "context_window"),
            data["cost_usd"].as_f64().unwrap_or(0.0), number(data, "added"), number(data, "removed"), limits(&data["rate_limit"])),
        "Origen" => string(data, "origin").into(),
        "Preguntado" => string(data, "asked").into(),
        "Respuesta" => string(data, "said").into(),
        "Código" => data["code"].as_object().map(|_| format!("{}\n\n{}", string(&data["code"], "file"), string(&data["code"], "text"))).unwrap_or_default(),
        "Worktrees" => string(data, "worktrees").into(),
        "Flujos" => string(data, "flows").into(),
        "Documentación" => string(data, "documentation").into(),
        "Diff" => diff(&data["diff"]),
        "Archivos" => data["files"].as_object().map(|files| files.iter().map(|(path, count)| format!("{path} · {} cambios", count.as_u64().unwrap_or(0))).collect::<Vec<_>>().join("\n")).unwrap_or_default(),
        "Plan" => {
            let items = rows(&data["plan"], |row| format!("{}  {}", plan_status(string(row, "status")), string(row, "title")));
            [string(data, "plan_path"), &items, string(data, "plan_markdown")]
                .into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n\n")
        }
        "Agentes" => agents(&data["agents"]),
        "Swarm" => rows(&data["past_rounds"], agents),
        "Actividad" | "Registro" => rows(&data["log"], |row| format!("{}{}", if row["sub"] == true { "    " } else { "• " }, string(row, "label"))),
        "Resumen" => rows(&data["recap"], |row| format!("Turno {} · {} · {} herramientas · {:.1}s\n{}\n{}",
            number(row, "n"), if row["failed"] == true { "Falló" } else { "Completado" },
            number(row, "tools"), number(row, "ms") as f64 / 1000.0, string(row, "asked"), string(row, "said"))),
        "Fases" => rows(&data["phases"], |row| format!("{} {}\n{} herramientas · +{} −{}",
            plan_status(string(row, "status")), string(row, "title"), number(row, "tools"), number(row, "added"), number(row, "removed"))),
        _ => String::new(),
    };
    if text.trim().is_empty() { "Sin actividad todavía".into() } else { text }
}

/// Muestra únicamente cuotas observadas; la ausencia no se interpreta como consumo cero.
fn limits(value: &Value) -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();
    let windows = [("five_hour", "5 horas"), ("seven_day", "7 días")].into_iter().filter_map(|(key, label)| {
        let used = value[key]["utilization"].as_f64()?;
        let reset = value[key]["resets_at"].as_u64().unwrap_or_default();
        Some(format!("Límite {label}: {:.0}% · reinicio en {} min", used * 100.0, reset.saturating_sub(now) / 60))
    }).collect::<Vec<_>>();
    if windows.is_empty() { "Límites de cuenta: el proveedor no ha informado datos.".into() } else { windows.join("\n") }
}

fn agents(value: &Value) -> String {
    rows(value, |row| format!("{} · {}\n{}\n{} herramientas · {} tokens",
        string(row, "label"), row["done"].as_str().unwrap_or("En curso"), string(row, "summary"), number(row, "tools"), number(row, "tokens")))
}
fn diff(value: &Value) -> String {
    if value.is_null() { return String::new(); }
    format!("{}\n{}", string(value, "file"), rows(&value["lines"], |line| {
        if line.is_null() { return "…".into(); }
        format!("{}{}", match string(line, "op") { "Add" => "+ ", "Del" => "− ", _ => "  " }, string(line, "text"))
    }))
}
fn rows(value: &Value, format: impl Fn(&Value) -> String) -> String {
    value.as_array().map(|rows| rows.iter().map(format).collect::<Vec<_>>().join("\n\n")).unwrap_or_default()
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str { value[key].as_str().unwrap_or("") }
fn number(value: &Value, key: &str) -> u64 { value[key].as_u64().unwrap_or(0) }
fn plan_status(value: &str) -> &str {
    match value { "Pending" => "○", "InProgress" => "◉", "Completed" | "Done" => "✓", _ => value }
}
