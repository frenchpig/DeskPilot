#!/usr/bin/env python3
"""Responde y cancela preguntas reales del adaptador Cursor desde la GUI."""
import argparse
from pathlib import Path
import tempfile
from desktop_interactions import invoke, wait, nonempty
from desktop_plugins import window
from sessions_e2e import Service


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    args = parser.parse_args()
    binaries = args.bin_dir.resolve()
    with tempfile.TemporaryDirectory(prefix="agent-team-ui-questions-") as temporary:
        root = Path(temporary)
        service = Service(binaries / "agent-team-claude", root)
        (root / "require-question").touch()
        service.cli("start")
        try:
            ids = [service.command("create", {"agent": "cursor", "cwd": str(root),
                   "config": str(service.profile), "resume": None})["ok"]["session"] for _ in range(2)]
            prompt = "Implementa y ejecuta pruebas pertinentes."
            window(binaries, service, [
                wait("has-session", True), invoke("select-session", ids[0]), wait("selected-session", ids[0]),
                wait("can-send", True), invoke("send-message", prompt), nonempty("question-id"),
                invoke("question-input", "choice", "borrador de la primera sesión"), wait("questions-complete", True),
                invoke("select-session", ids[1]), wait("selected-session", ids[1]), wait("can-send", True),
                invoke("send-message", prompt), nonempty("question-id"), wait("questions-complete", False),
                invoke("question-input", "choice", "respuesta-e2e"), wait("questions-complete", True),
                invoke("submit-questions", True), wait("question-id", ""), wait("busy", False),
                invoke("select-session", ids[0]), wait("selected-session", ids[0]), nonempty("question-id"),
                invoke("submit-questions", False), wait("question-id", ""), wait("busy", False),
            ], safe=True)
            for ident in ids:
                snapshot = service.snapshot(ident)
                assert not snapshot["interactions"]
                assert any("Assistant" in entry["item"] for entry in snapshot["history"]["entries"])
            print("PASS: GUI responde y cancela preguntas; las respuestas no se filtran entre sesiones")
        finally:
            service.cli("stop")


if __name__ == "__main__":
    main()
