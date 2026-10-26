#!/usr/bin/env python3
"""Carga 10.000 entradas persistidas por páginas en una ventana real."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
from desktop_interactions import invoke, wait, set_value
from sessions_e2e import Service


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    parser.add_argument("--entries", type=int, default=10000)
    args = parser.parse_args()
    if args.entries < 200 or args.entries > 10000 or args.entries % 200:
        parser.error("--entries debe ser múltiplo de 200 entre 200 y 10000")
    binaries = args.bin_dir.resolve()
    with tempfile.TemporaryDirectory(prefix="agent-team-history-") as temporary:
        root = Path(temporary)
        service = Service(binaries / "agent-team-claude", root)
        service.cli("start")
        try:
            ident = service.command("create", {"agent": "claude", "cwd": str(root),
                                    "config": str(service.profile), "resume": None})["ok"]["session"]
            service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
            other = service.command("create", {"agent": "codex", "cwd": str(root),
                                    "config": str(service.profile), "resume": None})["ok"]["session"]
            service.wait(lambda: service.snapshot(other)["summary"]["status"] == "idle")
        finally:
            service.cli("stop")
        # El archivo solo se sustituye cuando su propietario está detenido.
        archive = root / "service" / f"history-{ident}.jsonl"
        assert archive.is_file(), archive
        with archive.open("w") as output:
            for number in range(1, args.entries + 1):
                output.write(json.dumps({"sequence": number, "item": {"Note": f"Mensaje {number}"}}) + "\n")
        service.cli("start")
        try:
            steps = [wait("has-session", True), invoke("select-session", ident),
                     wait("selected-session", ident), wait("messages", {"rows": 200})]
            for count in range(400, args.entries + 1, 200):
                steps.extend([invoke("older-messages"), wait("messages", {"rows": count})])
            exported = root / "history.md"
            steps.extend([wait("has-older", False),
                          set_value("follow-conversation", False), set_value("conversation-y", -100),
                          {"type": "remember", "property": "conversation-y"},
                          invoke("select-session", other), wait("selected-session", other),
                          invoke("select-session", ident), wait("selected-session", ident),
                          wait("messages", {"rows": args.entries}), wait("follow-conversation", False),
                          {"type": "wait_remembered", "property": "conversation-y"},
                          invoke("export-history", str(exported)),
                          wait("error", f"Conversación exportada a {exported}")])
            script = root / "steps.json"
            script.write_text(json.dumps(steps))
            result = subprocess.run([str(binaries / "agent-team-desktop"), "--software", "--safe-mode",
                                     "--config", str(service.profile), "--test-ui", str(script)],
                                    env=service.env, cwd=root, capture_output=True, text=True, timeout=120)
            if result.returncode:
                raise AssertionError(result.stderr[-5000:])
            text = exported.read_text()
            assert text.count("Mensaje ") == args.entries
            assert text.index("Mensaje 1\n") < text.index(f"Mensaje {args.entries}")
            print(f"PASS: ventana real, {args.entries // 200} páginas, {args.entries} entradas, posición por sesión y exportación ordenada")
        finally:
            service.cli("stop")


if __name__ == "__main__":
    main()
