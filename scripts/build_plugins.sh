#!/usr/bin/env bash
# Construye los dos ejemplos instalables; requiere el target wasm32-unknown-unknown.
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build -p agent-team-example-metrics -p agent-team-example-send-message \
  --target wasm32-unknown-unknown --release -j 2
cargo build -p agent-team-plugin-sdk --features pack --bin agent-team-plugin-pack -j 2
target/debug/agent-team-plugin-pack \
  target/wasm32-unknown-unknown/release/agent_team_example_metrics.wasm \
  plugins/examples/animated-metrics/plugin.wasm
target/debug/agent-team-plugin-pack \
  target/wasm32-unknown-unknown/release/agent_team_example_send_message.wasm \
  plugins/examples/send-message/plugin.wasm
