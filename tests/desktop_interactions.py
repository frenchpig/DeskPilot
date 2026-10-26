#!/usr/bin/env python3
"""Ejercita callbacks y teclado de la ventana real contra el servicio aislado."""
import argparse
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib
from sessions_e2e import Service


def set_value(name, value):
    return {"type": "set", "property": name, "value": value}


def invoke(name, *args):
    return {"type": "invoke", "callback": name, "args": list(args)}


def wait(name, value):
    return {"type": "wait", "property": name, "value": value}


def nonempty(name):
    return {"type": "wait_nonempty", "property": name}


def tiny_png(path):
    def chunk(kind, content):
        return struct.pack(">I", len(content)) + kind + content + struct.pack(">I", zlib.crc32(kind + content))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(b"\x00\x00\x00\x00")) + chunk(b"IEND", b""))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    args = parser.parse_args()
    binaries = args.bin_dir.resolve()
    with tempfile.TemporaryDirectory(prefix="agent-team-ui-actions-") as temporary:
        root = Path(temporary)
        service = Service(binaries / "agent-team-claude", root)
        service.profile.write_text(service.profile.read_text().replace(
            "[claude]\n", "[claude]\ncontext_window=0\n", 1))
        (root / "require-permission").touch()
        service.cli("start")
        try:
            ids = [service.command("create", {"agent": agent, "cwd": str(root),
                   "config": str(service.profile), "resume": None})["ok"]["session"]
                   for agent in ("claude", "codex")]
            image = root / "tiny.png"
            tiny_png(image)
            exported = root / "conversation.md"
            appearance = root / "appearance.json"
            steps = [
                wait("has-session", True), invoke("select-session", ids[0]),
                wait("selected-session", ids[0]), wait("can-send", True),
                wait("context-ratio", -1),
                set_value("draft", "Borrador ñ"), invoke("select-session", ids[1]),
                wait("selected-session", ids[1]), set_value("draft", "Segundo borrador"),
                invoke("select-session", ids[0]), wait("selected-session", ids[0]),
                wait("draft", "Borrador ñ"), set_value("draft", ""),
                {"type": "key", "text": "ñ"}, wait("draft", "ñ"),
                set_value("draft", "Hola desde la interfaz"),
                invoke("attach-path", str(image)), nonempty("attachment-names"),
                invoke("send-message", "Hola desde la interfaz"),
                wait("draft", ""), wait("attachment-names", ""), wait("busy", False),
                invoke("input-history", -1), nonempty("draft"),
                invoke("input-history", 1), wait("draft", ""),
                set_value("draft", "Implementa y ejecuta pruebas pertinentes."),
                invoke("send-message", "Implementa y ejecuta pruebas pertinentes."),
                wait("has-permission", True), wait("draft", ""),
                set_value("draft", "Mensaje en cola"), invoke("send-message", "Mensaje en cola"),
                nonempty("queue-text"), invoke("session-action", "pause-queue", ""),
                wait("queue-paused", True), set_value("permission-reason", "Prueba de denegación"),
                invoke("answer-permission", False), wait("has-permission", False),
                nonempty("queue-text"), invoke("session-action", "resume-queue", ""),
                wait("queue-text", ""), wait("busy", False),
                invoke("export-history", str(exported)),
                wait("error", f"Conversación exportada a {exported}"), set_value("error", ""),
                invoke("choose-theme", "papel"), wait("background-input", "#faf6ee"),
                set_value("appearance-path", str(appearance)), invoke("appearance-action", "export"),
                invoke("choose-theme", "contraste"), wait("background-input", "#000000"),
                invoke("appearance-action", "import"), wait("background-input", "#faf6ee"),
                invoke("appearance-action", "save"), wait("error", ""),
                set_value("profile-path", str(service.profile)), invoke("settings-action", "load"),
                nonempty("settings"), invoke("integration-action", "verify"),
                wait("integration-busy", False), nonempty("integration-report"),
                invoke("select-session", ids[1]), wait("selected-session", ids[1]),
                wait("draft", "Segundo borrador"), invoke("send-message", "Segundo borrador"),
                wait("draft", ""), wait("busy", False),
                invoke("send-message", "/clear"), wait("busy", False),
                invoke("session-action", "hide", ""),
                invoke("restore-sessions"), wait("error", ""),
            ]
            script = root / "steps.json"
            script.write_text(json.dumps(steps))
            result = subprocess.run([str(binaries / "agent-team-desktop"), "--software", "--safe-mode",
                                     "--config", str(service.profile), "--test-ui", str(script)],
                                    env=service.env, cwd=root, capture_output=True, text=True, timeout=90)
            if result.returncode:
                raise AssertionError(result.stderr[-5000:])
            history = service.snapshot(ids[0])["history"]["entries"]
            assert sum(item["item"].get("User") == "Mensaje en cola" for item in history) == 1
            assert not (root / "result.txt").exists()
            assert "Hola desde la interfaz" in exported.read_text()
            assert json.loads(appearance.read_text())["theme"] == "papel"
            service.wait(lambda: not any("User" in entry["item"] for entry in service.snapshot(ids[1])["history"]["entries"]))
            print("PASS: GUI real, borradores por sesión, Unicode, adjunto, historial, permiso, cola, exportación, temas, configuración y limpiar")
        finally:
            service.cli("stop")


if __name__ == "__main__":
    main()
