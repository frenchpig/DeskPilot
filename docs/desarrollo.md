---
title: Desarrollo
description: Build, pruebas y vista previa
order: 30
updated: 2026-10-20
---

# Desarrollo

## Build

```bash
cargo build --release   # ./target/release/agent-team-claude
```

El perfil release usa LTO, una unidad de código y binario sin símbolos. No hay dependencias de Markdown externas: el render es propio (`src/markdown.rs`).

## Pruebas

```bash
cargo test --workspace --all-targets
cargo clippy --workspace --all-targets -- -D warnings
ATC_SIZE=120x40 cargo test vista_previa -- --ignored --nocapture   # vista previa en texto de la pantalla
```

Las pruebas viven en módulos `#[cfg(test)]` dentro de `src/` y `crates/`.
`agent-team-core` contiene estado y parsers sin dependencias gráficas;
`agent-team-protocol` define el contrato de clientes. `tests/fixtures` contiene
salidas reales de `claude -p` y JSON de workflows (mismo formato, sin contenido).
El [avance de escritorio](desktop-parity.md) registra la paridad y sus pendientes.

## Convenciones

- Atajos nuevos: variante en `keys::Cmd`, entrada en la tabla de `Keymap::from_cfg`, campo con valor por defecto en `KeysCfg` y línea en `config.example.toml`. Un test impide usar atajos de Zellij.
- Ventanas nuevas: variante de `Modal` en `src/app.rs`, teclas y vista en `src/app/modals.rs`; los visores de Markdown reutilizan `ui::plans::draw`.
- Documentación: estructura de la skill `normalizar-docs`; validar con `python3 ~/.claude/skills/normalizar-docs/scripts/check_docs.py .`.
