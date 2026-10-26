#!/usr/bin/env python3
"""Comprueba componentes WASM reales, capacidades y fallos del proceso auxiliar."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile


def call(binary, plugin, storage, requests, grants=()):
    payload = "".join(json.dumps(request) + "\n" for request in requests)
    result = subprocess.run([str(binary), str(plugin), str(storage), *grants],
                            input=payload, capture_output=True, text=True, timeout=30)
    responses = [json.loads(line) for line in result.stdout.splitlines()]
    return result.returncode, responses


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", type=Path, default=Path("target/debug/agent-team-plugin-host"))
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    metrics = root / "plugins/examples/animated-metrics"
    message = root / "plugins/examples/send-message"
    with tempfile.TemporaryDirectory(prefix="agent-team-plugins-") as temporary:
        storage = Path(temporary)
        status, responses = call(args.host.resolve(), metrics, storage / "metrics", [
            {"method": "initialize"},
            {"method": "event", "payload": {"type": "session", "context_tokens": 25, "context_window": 100}},
        ], ("read_session",))
        assert status == 0, responses
        assert responses[-1]["view"]["progress"] == 0.25, responses
        status, responses = call(args.host.resolve(), metrics, storage / "denied", [
            {"method": "event", "payload": {"type": "session", "secret": "not delivered"}},
        ])
        assert status != 0 and responses[-1]["disabled"], responses
        status, responses = call(args.host.resolve(), message, storage / "action", [
            {"method": "initialize"}, {"method": "action", "payload": {"action": "send"}},
        ], ("send_message",))
        assert status == 0 and len(responses[-1]["actions"]) == 1, responses
        assert responses[-1]["actions"][0]["type"] == "send_message", responses
        status, responses = call(args.host.resolve(), message, storage / "action-denied", [
            {"method": "action", "payload": {"action": "send"}},
        ])
        assert status != 0 and responses[-1]["disabled"], responses
        print("PASS: WASM real, métricas, acción autorizada y denegación sin capacidades")


if __name__ == "__main__":
    main()
