#!/usr/bin/env python3
"""Prueba servicio real, clientes concurrentes, recuperación y desacople de dos TUI."""
import concurrent.futures
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import select
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import termios
import time


class Service:
    def __init__(self, binary, root):
        self.binary = binary
        self.root = root
        self.sequence = 0
        self.env = dict(os.environ, HOME=str(root), XDG_CONFIG_HOME=str(root / "config"),
                        XDG_STATE_HOME=str(root / "state"), AGENT_TEAM_SERVICE_DIR=str(root / "service"),
                        CLAUDE_CONFIG_DIR=str(root / "claude"), TERM="xterm-256color")
        self.env.pop("AGENT_TEAM_TUI_SOCKET", None)
        self.env.pop("AGENT_TEAM_MANAGED_MISSION", None)
        fake = root / "agent"
        source = (Path(__file__).parent / "fixtures/mission-agent.py").read_text()
        fake.write_text('#!/usr/bin/python3\nfrom pathlib import Path\nimport os\n'
                        'with Path("starts.log").open("a") as f: f.write("start\\n")\n'
                        'with Path("providers.log").open("a") as f: f.write(str(os.getpid())+"\\n")\n' + source)
        fake.chmod(0o700)
        self.profile = root / "profile.toml"
        self.profile.write_text('[sync]\non_start="off"\n' + "".join(
            f"[{provider}]\nbin={json.dumps(str(fake))}\nmodel=\"test\"\n"
            for provider in ("claude", "codex", "cursor")))

    def cli(self, verb):
        return subprocess.run([str(self.binary), "service", verb], env=self.env, cwd=self.root,
                              capture_output=True, text=True, timeout=10, check=True)

    def call(self, method, params=None):
        with socket.socket(socket.AF_UNIX) as stream:
            stream.settimeout(5)
            stream.connect(str(self.root / "service/service.sock"))
            stream.sendall(json.dumps({"version": 1, "method": method, "params": params or {}}).encode() + b"\n")
            response = json.loads(stream.makefile("rb").readline(64 * 1024 * 1024))
        assert response["version"] == 1
        if "error" in response:
            raise AssertionError(response["error"])
        return response["result"]

    def command(self, kind, data, request_id=None):
        self.sequence += 1
        return self.call("session_command", {"version": 1, "request_id": request_id or f"e2e-{self.sequence}",
                                             "command": {"type": kind, "data": data}})

    def snapshot(self, ident):
        return self.call("sessions_snapshot", {"session": ident})["ok"]

    def wait(self, predicate):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if predicate():
                return
            time.sleep(0.03)
        raise AssertionError("timeout esperando estado de sesión")


def tui_pair(service, ident):
    """Dos ventanas de terminal se acoplan al mismo ID y pueden cerrarse sin finalizarlo."""
    state = service.root / "state/agent-team-claude"
    state.mkdir(parents=True, exist_ok=True)
    (state / "sessions.toml").write_text(
        f'active=0\n[[session]]\nname="Compartida"\nproject="Prueba"\n'
        f'cwd={json.dumps(str(service.root))}\nbackend="claude"\nsession_id="shared:{ident}"\n')
    clients = []
    try:
        for _ in range(2):
            master, slave = pty.openpty()
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
            process = subprocess.Popen([str(service.binary), "--config", str(service.profile), "--no-motion"],
                                       cwd=service.root, env=service.env, stdin=slave, stdout=slave,
                                       stderr=slave, start_new_session=True)
            os.close(slave)
            clients.append((process, master))
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            for process, master in clients:
                assert process.poll() is None, "la TUI terminó inesperadamente"
                if select.select([master], [], [], 0.02)[0]:
                    os.read(master, 65536)
        assert len(service.call("sessions_list")["ok"]) == 1, "acoplar creó agentes duplicados"
        for process, master in clients:
            os.write(master, b"\x1b[21~")
            assert process.wait(timeout=5) == 0
        assert service.snapshot(ident)["summary"]["status"] == "idle", "cerrar cliente finalizó el agente"
    finally:
        for process, master in clients:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=5)
            os.close(master)


def run(binary):
    with tempfile.TemporaryDirectory(prefix="sessions-e2e-") as temporary:
        service = Service(binary, Path(temporary))
        service.cli("start")
        try:
            assert "shared_sessions_v1" in service.call("status")["features"]
            catalog = service.call("projects_get")
            project = {"path": str(service.root), "name": "Proyecto de prueba", "revision": catalog["revision"]}
            catalog = service.call("projects_add", project)
            assert catalog["projects"][0]["name"] == "Proyecto de prueba"
            try:
                service.call("projects_rename", dict(project, name="Vista obsoleta"))
            except AssertionError as error:
                assert "catálogo cambió" in str(error), error
            else:
                raise AssertionError("se aceptó una revisión obsoleta del catálogo")
            catalog = service.call("projects_rename", dict(project, name="Renombrado", revision=catalog["revision"]))
            assert catalog["projects"][0]["name"] == "Renombrado"
            catalog = service.call("projects_remove", dict(project, revision=catalog["revision"]))
            assert not catalog["projects"] and service.root.is_dir()
            previous = service.root / "claude/projects" / re.sub(r"[^a-zA-Z0-9]", "-", str(service.root))
            previous.mkdir(parents=True)
            (previous / "previous-session.jsonl").write_text(json.dumps({
                "type": "user", "message": {"role": "user", "content": "Conversación anterior"},
            }) + "\n")
            prior = {}
            def previous_ready():
                nonlocal prior
                prior = service.call("sessions_previous", {"cwd": str(service.root)})["ok"]
                return prior["ready"]
            service.wait(previous_ready)
            assert any(entry["id"] == "previous-session" and entry["provider"] == "claude" for entry in prior["entries"])
            create = {"agent": "claude", "cwd": str(service.root), "config": str(service.profile), "resume": None}
            first = service.command("create", create, "create-stable")
            assert service.command("create", create, "create-stable") == first
            ident = first["ok"]["session"]
            before = service.call("sessions_watch")["ok"]["cursor"]
            send = {"session": ident, "text": "Describe el plan", "attachments": []}
            sent = service.command("send", send, "send-stable")
            assert service.command("send", send, "send-stable") == sent
            service.wait(lambda: any("Assistant" in item["item"] for item in service.snapshot(ident)["history"]["entries"]))
            messages = service.snapshot(ident)["history"]["entries"]
            assert sum("User" in item["item"] for item in messages) == 1
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                views = list(pool.map(lambda _: service.snapshot(ident), range(24)))
            assert all(view["summary"]["id"] == ident for view in views)
            assert service.call("sessions_watch", {"cursor": before})["ok"]["events"]
            tui_pair(service, ident)
            assert (service.root / "starts.log").read_text().count("start") == 1
            (service.root / "require-permission").touch()
            service.command("send", {"session": ident, "text": "Implementa y ejecuta pruebas pertinentes.", "attachments": []})
            service.wait(lambda: bool(service.snapshot(ident)["interactions"]))
            interaction = service.snapshot(ident)["interactions"][0]
            queued = {"session": ident, "text": "Mensaje después del permiso", "attachments": []}
            service.command("send", queued, "queued-stable")
            service.command("send", queued, "queued-stable")
            service.command("pause_queue", {"session": ident})
            assert len(service.snapshot(ident)["panels"]["queue"]["items"]) == 1
            reply = {"session": ident, "interaction_id": interaction["id"], "expected_revision": interaction["revision"],
                     "reply": {"type": "deny", "data": {"reason": "prueba"}}}
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                replies = list(pool.map(lambda index: service.command("resolve", reply, f"reply-{index}"), range(2)))
            assert sum("ok" in result for result in replies) == 1
            assert sum(result.get("error", {}).get("code") == "conflict" for result in replies) == 1
            assert not (service.root / "result.txt").exists()
            service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
            assert len(service.snapshot(ident)["panels"]["queue"]["items"]) == 1
            service.command("resume_queue", {"session": ident})
            service.wait(lambda: not service.snapshot(ident)["panels"]["queue"]["items"])
            service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
            assert sum(entry["item"].get("User") == queued["text"]
                       for entry in service.snapshot(ident)["history"]["entries"]) == 1
            daemon = service.call("status")["pid"]
            provider = int((service.root / "providers.log").read_text().splitlines()[0])
            os.kill(daemon, signal.SIGKILL)
            def stopped(pid):
                try:
                    return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0] == "Z"
                except FileNotFoundError:
                    return True
            service.wait(lambda: stopped(daemon) and stopped(provider))
            service.cli("start")
            restored = service.snapshot(ident)
            assert restored["summary"]["status"] == "interrupted"
            assert not restored["interactions"]
            assert (service.root / "starts.log").read_text().count("start") == 1
            assert service.command("send", send, "send-stable") == sent, "se perdió la deduplicación durable"
            assert service.call("sessions_watch", {"cursor": before})["ok"]["resync"]
            service.command("restart", {"session": ident})
            service.wait(lambda: (service.root / "starts.log").read_text().count("start") == 2)
            print("PASS: dos TUI, clientes concurrentes, permisos, historial, deduplicación y recuperación explícita")
        finally:
            if (service.root / "service/service.sock").exists():
                service.cli("stop")


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve(strict=True))
