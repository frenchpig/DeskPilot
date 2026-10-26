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
import shutil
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

    def call(self, method, params=None, timeout=5):
        with socket.socket(socket.AF_UNIX) as stream:
            stream.settimeout(timeout)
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


def timed(service, method, params, results, key, timeout=30):
    """Ejecuta una llamada en un hilo y anota cuándo terminó."""
    started = time.monotonic()
    results[key] = {"started": started}
    results[key]["reply"] = service.call(method, params, timeout=timeout)
    results[key]["done"] = time.monotonic()


def long_watch_and_delta(service, ident):
    """Espera larga de sesiones con dos clientes, despertar rápido, clientes antiguos y snapshot incremental."""
    features = service.call("status")["features"]
    for feature in ("sessions_watch_wait_v1", "snapshot_delta_v1", "library_v1"):
        assert feature in features, feature
    service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
    cursor = service.call("sessions_watch")["ok"]["cursor"]
    # Cliente sin features: sin wait_ms responde al instante aunque no haya novedades.
    started = time.monotonic()
    quiet = service.call("sessions_watch", {"cursor": cursor})["ok"]
    assert time.monotonic() - started < 0.5 and quiet["events"] == [] and not quiet["resync"]
    assert "delta" not in service.snapshot(ident), "el snapshot completo no cambia sin parámetros nuevos"
    # Sin novedades, la espera vence en el plazo pedido y devuelve el mismo cursor.
    started = time.monotonic()
    expired = service.call("sessions_watch", {"cursor": cursor, "wait_ms": 400})["ok"]
    assert 0.35 <= time.monotonic() - started < 1.5 and expired["events"] == [] and expired["cursor"] == cursor
    # Dos clientes en espera larga mientras el servicio sigue atendiendo a un tercero.
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        waiters = [pool.submit(timed, service, "sessions_watch", {"cursor": cursor, "wait_ms": 20000}, results, name)
                   for name in ("a", "b")]
        time.sleep(0.4)
        assert not any(waiter.done() for waiter in waiters), "la espera debe quedar aparcada"
        probe = time.monotonic()
        service.call("status")
        assert time.monotonic() - probe < 0.5, "una espera aparcada bloquea al servicio"
        before_entries = service.snapshot(ident)["history"]["entries"]
        sent = time.monotonic()
        service.command("send", {"session": ident, "text": "Mensaje que despierta", "attachments": []})
        returned = time.monotonic()
        for waiter in waiters:
            waiter.result(timeout=10)
    for name in ("a", "b"):
        woke = results[name]["done"] - returned
        print(f"INFO: espera {name} despertó {max(woke, 0) * 1000:.0f} ms tras el comando "
              f"({(results[name]['done'] - sent) * 1000:.0f} ms desde el envío)")
        assert woke < 0.1, "la espera no despertó en cuanto el diario recibió el evento"
        assert results[name]["reply"]["ok"]["events"], "debe entregar los eventos nuevos"
    service.wait(lambda: any("Assistant" in item["item"] for item in service.snapshot(ident)["history"]["entries"][len(before_entries):]))
    service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
    # Snapshot incremental: viejo + delta == completo, y los paneles solo viajan si cambiaron.
    last = before_entries[-1]["sequence"]
    delta = service.call("sessions_snapshot", {"session": ident, "after_sequence": last})["ok"]
    full = service.snapshot(ident)
    assert delta["delta"] is True and delta["history"]["entries"], "debe haber entradas nuevas"
    assert all(entry["sequence"] > last for entry in delta["history"]["entries"])
    merged = {entry["sequence"]: entry for entry in before_entries + delta["history"]["entries"]}
    assert [merged[key] for key in sorted(merged)] == full["history"]["entries"]
    assert "panels" in delta and delta["panels_rev"]
    again = service.call("sessions_snapshot", {"session": ident, "after_sequence": full["history"]["entries"][-1]["sequence"],
                                               "panels_rev": delta["panels_rev"]})["ok"]
    assert again["history"]["entries"] == [] and "panels" not in again and again["streaming"] == full["streaming"]
    stale = service.call("sessions_snapshot", {"session": ident, "after_sequence": 10 ** 9})["ok"]
    assert stale["delta"] is False and stale["history"]["entries"] == full["history"]["entries"]
    # Por revisión: after_rev 0 entrega el historial y su revisión; después solo lo nuevo o modificado.
    start = service.call("sessions_snapshot", {"session": ident, "after_rev": 0})["ok"]
    assert start["delta"] is False and start["history"]["entries"] == full["history"]["entries"]
    quiet = service.call("sessions_snapshot", {"session": ident, "after_rev": start["history_rev"]})["ok"]
    assert quiet["delta"] is True and quiet["history"]["entries"] == [] and quiet["history_epoch"] == start["history_epoch"]
    service.command("send", {"session": ident, "text": "Otro mensaje", "attachments": []})
    service.wait(lambda: service.call("sessions_snapshot", {"session": ident, "after_rev": start["history_rev"]})["ok"]["history"]["entries"])
    service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
    news = service.call("sessions_snapshot", {"session": ident, "after_rev": start["history_rev"]})["ok"]
    assert news["delta"] is True and any("User" in entry["item"] for entry in news["history"]["entries"])
    assert news["history_rev"] > start["history_rev"]
    # Tope propio de esperas de sesiones: la siguiente recibe retry_after_ms, no una respuesta vacía.
    cursor = service.call("sessions_watch")["ok"]["cursor"]
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=32) as pool:
        waiters = [pool.submit(timed, service, "sessions_watch", {"cursor": cursor, "wait_ms": 2500}, results, index)
                   for index in range(32)]
        time.sleep(0.6)
        assert not any(waiter.done() for waiter in waiters)
        busy = service.call("sessions_watch", {"cursor": cursor, "wait_ms": 2500})
        assert busy["error"]["retry_after_ms"] > 0 and "events" not in busy, busy
        for waiter in waiters:
            waiter.result(timeout=10)
    assert all(result["reply"]["ok"]["events"] == [] for result in results.values())


def panel_data_and_models(service, ident):
    """Campos aditivos de los paneles, `items` de worktrees/flows y el catálogo de modelos."""
    features = service.call("status")["features"]
    for feature in ("panel_data_v2", "panel_items_v1", "models_v1"):
        assert feature in features, feature
    panels = service.snapshot(ident)["panels"]
    assert panels["recap"], "la sesión ya tuvo turnos"
    for turn in panels["recap"]:
        assert {"n", "asked", "said", "tools", "ms", "failed"} <= turn.keys(), "los campos anteriores siguen"
        assert all(isinstance(turn[key], (int, float)) for key in ("tokens_in", "tokens_out", "cost_usd")), turn
    for entry in panels["log"]:
        assert entry["at_ms"] > 10 ** 12 and "age_ms" not in entry and {"kind", "label", "sub"} <= entry.keys(), entry
    for agent in panels["agents"]:
        assert {"started_at_ms", "ended_at_ms", "last_tool", "elapsed_ms"} <= agent.keys(), agent
        assert "started_ms" not in agent and "ended_ms" not in agent, agent
    # Sin novedades la huella de los paneles es estable aunque pase el tiempo.
    first = service.call("sessions_snapshot", {"session": ident, "after_rev": 0})["ok"]["panels_rev"]
    time.sleep(0.3)
    assert service.call("sessions_snapshot", {"session": ident, "after_rev": 0})["ok"]["panels_rev"] == first
    assert "team" not in panels, "sin misión no hay panel de equipo"

    def panel(name):
        reply = {}

        def ready():
            nonlocal reply
            reply = service.call("sessions_panel", {"session": ident, "panel": name})["ok"]
            return reply["ready"]
        service.wait(ready)
        return reply

    for name in ("worktrees", "flows"):
        reply = panel(name)
        assert isinstance(reply["content"], str) and isinstance(reply["items"], list), reply
    assert "items" not in panel("documentation"), "los paneles de texto no cambian"
    listed = service.call("models_list", {"agent": "claude", "config": str(service.profile)})["ok"]
    assert listed["agent"] == "claude" and "test" in listed["models"] + listed["current"] and listed["models"] == sorted(set(listed["models"])), listed
    assert service.call("models_list", {"agent": "codex", "config": str(service.profile)})["ok"]["detected"] is False
    rejected = service.call("models_list", {"agent": "gemini"})
    assert rejected["error"]["code"] == "invalid_request" and "agent" in rejected["error"]["message"], rejected


def library_methods(service):
    """Planes, documentación, uso, carpetas, GitHub y verificación de la instalación."""
    root = service.root
    (root / ".cursor/plans").mkdir(parents=True)
    (root / ".cursor/plans/uno.plan.md").write_text("# Plan uno\n- [ ] fase\n")
    (root / "docs").mkdir()
    (root / "README.md").write_text("# Proyecto\n")
    (root / "docs/guia.md").write_text("---\ntitle: Guía\n---\n# Cuerpo\n")
    outside = Path(tempfile.mkdtemp(prefix="library-outside-"))
    try:
        (outside / "secreto.md").write_text("# secreto\n")
        (root / "docs/fuga.md").symlink_to(outside / "secreto.md")
        (root / "docs/carpeta").symlink_to(outside)
        cwd = {"cwd": str(root)}
        plans = service.call("plans_list", cwd)["ok"]["plans"]
        assert any(plan["title"] == "Plan uno" for plan in plans)
        path = str(root / ".cursor/plans/uno.plan.md")
        assert "Plan uno" in service.call("plans_read", dict(cwd, path=path))["ok"]["markdown"]
        docs = service.call("docs_list", cwd)["ok"]["docs"]
        assert {"README.md", "docs/guia.md"} <= {doc["rel"] for doc in docs}
        assert "docs/fuga.md" not in {doc["rel"] for doc in docs}
        assert service.call("docs_read", dict(cwd, rel="docs/guia.md"))["ok"]["markdown"] == "# Cuerpo\n"
        for method, params in [
            ("docs_read", dict(cwd, rel="../afuera.md")), ("docs_read", dict(cwd, rel="docs/fuga.md")),
            ("docs_read", dict(cwd, rel="docs/carpeta/secreto.md")), ("docs_read", dict(cwd, rel="/etc/passwd")),
            ("plans_read", dict(cwd, path=str(outside / "secreto.md"))),
            ("plans_read", dict(cwd, path=str(root / ".cursor/plans/../../docs/guia.md"))),
            ("fs_dirs", {"path": str(root / "docs/..")}), ("github_repos", {"repository": "--upload-pack=x"}),
        ]:
            assert "error" in service.call(method, params), (method, params)
        dirs = service.call("fs_dirs", {"path": str(root)})["ok"]
        assert {"docs", ".cursor"} <= set(dirs["dirs"]) and dirs["path"] == str(root.resolve())
        usage = service.call("usage_get")["ok"]
        assert "claude" in usage and "claude_window" in usage
        repo = service.call("github_repos", {"repository": "owner/repo"})["ok"]["repository"]
        assert repo["url"] == "https://github.com/owner/repo.git" and repo["name"] == "repo"
        def installed():
            return sorted(str(path) for base in (root / "claude", root / ".codex", root / ".cursor")
                          for path in base.rglob("*") if "plans" not in path.parts)
        def verify(params):
            state = {}
            def done():
                state.update(service.call("startup_check", params)["ok"])
                return state["ready"]
            deadline = time.monotonic() + 40  # aplicar registra el MCP en Codex y Cursor: tarda segundos
            while not done():
                assert time.monotonic() < deadline, "la verificación no terminó"
                time.sleep(0.1)
            assert len(state["steps"]) == 5 and state["failed"] is None, state
            return state
        before = installed()
        dry = verify({})
        assert dry["dry_run"] is True and installed() == before, "startup_check sin apply no debe escribir"
        assert [note for note in dry["notes"] if note.startswith("pendiente:")], dry
        assert "error" in service.call("startup_check", {"apply": True, "dry_run": True})
        applied = verify({"apply": True})
        assert applied["dry_run"] is False and installed() != before, "apply:true debe instalar lo pendiente"
    finally:
        shutil.rmtree(outside, ignore_errors=True)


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
            long_watch_and_delta(service, ident)
            panel_data_and_models(service, ident)
            library_methods(service)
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
