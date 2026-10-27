#!/usr/bin/python3
"""Prueba del servicio real con procesos de proveedores simulados y estado aislado."""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def run(binary):
    with tempfile.TemporaryDirectory(prefix="mission-e2e-") as temp:
        root = Path(temp)
        service = root / "service"
        cfg = root / "config" / "agent-team-claude"
        cfg.mkdir(parents=True)
        fake = root / "agent"
        shutil.copyfile(Path(__file__).parent / "fixtures" / "mission-agent.py", fake)
        fake.chmod(0o700)
        (cfg / "config.toml").write_text("\n".join(
            f'[{backend}]\nbin = "{fake}"\nmodel = "test"\n'
            for backend in ("claude", "codex", "cursor")))
        env = dict(os.environ, XDG_CONFIG_HOME=str(root / "config"),
                   XDG_STATE_HOME=str(root / "state"), AGENT_TEAM_SERVICE_DIR=str(service))
        env.pop("AGENT_TEAM_MANAGED_MISSION", None)

        def rpc(method, params=None, error=False):
            with socket.socket(socket.AF_UNIX) as client:
                client.settimeout(10)
                client.connect(str(service / "service.sock"))
                client.sendall((json.dumps({"version": 1, "method": method, "params": params or {}}) + "\n").encode())
                reply = json.loads(client.makefile().readline())
            if error:
                assert "error" in reply, reply
                return reply
            assert "error" not in reply, reply
            return reply["result"]

        def wait(mid, stage):
            deadline = time.monotonic() + 20
            while time.monotonic() < deadline:
                m = rpc("mission_get", {"mission_id": mid})["mission"]
                if m["stage"] == stage:
                    return m
                assert not m["paused"], m.get("report")
                failed = [t for t in m["tasks"] if t["status"]["state"] == "failed"]
                assert not failed, failed
                time.sleep(0.05)
            raise AssertionError(f"timeout {stage}: {m}")

        started = subprocess.run([binary, "service", "start"], env=env, capture_output=True, text=True)
        assert started.returncode == 0, (started.stderr, (service / "service.log").read_text() if (service / "service.log").exists() else "sin log")
        try:
            instance = rpc("status")["instance"]
            subprocess.run([binary, "service", "start"], env=env, check=True, capture_output=True)
            assert rpc("status")["instance"] == instance
            members = []
            for ident, backend in zip(("a", "b", "c"), ("claude", "codex", "cursor")):
                project = root / ident
                project.mkdir()
                members.append({"id": ident, "label": ident, "path": str(project),
                                "agent": {"backend": backend, "model": "test"}})
            rpc("team_put", {"team": {"id": "test", "name": "Test", "members": members}})
            for feature in ("task_blocker_v1", "panel_data_v2"):
                assert feature in rpc("status")["features"], feature
            created = rpc("session_command", {"version": 1, "request_id": "team-panel", "command": {
                "type": "create", "data": {"agent": "claude", "cwd": members[0]["path"], "config": None, "resume": None}}})
            session = created["ok"]["session"]

            def panels():
                return rpc("sessions_snapshot", {"session": session})["ok"]["panels"]

            def wait_panels(predicate):
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    if predicate(panels()):
                        return panels()
                    time.sleep(0.05)
                raise AssertionError(f"el panel no llegó al estado esperado: {panels().get('team')}")

            assert "team" not in panels(), "sin misión abierta no hay panel de equipo"
            for backend in ("claude", "codex", "cursor"):
                for m in members:
                    (Path(m["path"]) / "result.txt").unlink(missing_ok=True)
                params = {"request_id": backend, "team_id": "test",
                          "coordinator": {"backend": backend, "model": "test"}, "objective": "integrar"}
                mid = rpc("mission_start", params)["mission_id"]
                assert rpc("mission_start", params)["mission_id"] == mid
                planned = wait(mid, "approval")
                assert all(not (Path(m["path"]) / "result.txt").exists() for m in members)
                team = wait_panels(lambda p: p.get("team", {}).get("mission_id") == mid)["team"]
                assert (team["team_id"], team["team_name"]) == ("test", "Test"), team
                assert [m["id"] for m in team["members"]] == ["a", "b", "c"]
                assert team["members"][0]["session"] == session and team["members"][1]["session"] is None, team["members"]
                assert team["log"] and all(isinstance(e["at_ms"], int) and e["at_ms"] > 10 ** 12 and e["text"] and "age_ms" not in e for e in team["log"]), team["log"]
                approve ={"mission_id": mid, "version": planned["version"], "fingerprint": planned["fingerprint"]}
                rpc("mission_approve", dict(approve, version=999), error=True)
                assert rpc("mission_get", {"mission_id": mid})["mission"]["stage"] == "approval"
                rpc("mission_approve", approve)
                completed = wait(mid, "done")
                wait_panels(lambda p: "team" not in p)
                assert all((Path(m["path"]) / "result.txt").read_text() == "implementado y probado\n" for m in members)
                assert completed["report"]
                print(f"PASS coordinación {backend}: planificación → aprobación → tres proveedores → revisión")
            # Un turno sin texto queda detenido con su causa; solo una persona lo reintenta o lo cierra.
            for m in members:
                (Path(m["path"]) / "result.txt").unlink(missing_ok=True)
            (root / "a" / "empty").write_text("vacío")
            mid = rpc("mission_start", dict(params, request_id="empty"))["mission_id"]
            planned = wait(mid, "approval")
            rpc("mission_approve", {"mission_id": mid, "version": planned["version"], "fingerprint": planned["fingerprint"]})
            deadline = time.monotonic() + 20
            stuck = None
            while time.monotonic() < deadline and stuck is None:
                tasks = rpc("mission_get", {"mission_id": mid})["mission"]["tasks"]
                stuck = next((t for t in tasks if t["member_id"] == "a" and t["stage"] == "executing"
                              and t["status"]["state"] == "input-required"), None)
                time.sleep(0.05)
            assert stuck and stuck["block"]["kind"] == "empty_output", stuck
            assert "sin texto final" in stuck["error"], stuck
            board = rpc("mission_board", {"mission_id": mid})["mission"]["tasks"]
            blocked = next(t for t in board if t["member_id"] == "b" and t["stage"] == "executing")
            assert blocked["blocked_by"]["kind"] == "dependency" and blocked["blocked_by"]["task_id"] == stuck["id"], blocked
            assert next(t for t in board if t["id"] == stuck["id"])["blocked_by"] is None
            assert next(t for t in board if t["member_id"] == "c" and t["stage"] == "executing")["blocked_by"] is None
            retry = {"mission_id": mid, "task_id": stuck["id"], "reconciled": True, "text": "continúa"}
            rpc("mission_retry", dict(retry, origin="mcp"), error=True)
            rpc("mission_resolve", {"mission_id": mid, "task_id": stuck["id"], "outcome": "completed",
                                    "summary": "hecho", "confirm": "otra"}, error=True)
            rpc("mission_retry", retry)
            wait(mid, "done")
            (root / "a" / "empty").unlink()
            print("PASS turno vacío: causa registrada, reintento humano con indicaciones y cierre manual confirmado")
            # Reinicio conserva planes y los deja pausados sin ejecutar.
            mid = rpc("mission_start", dict(params, request_id="restart"))["mission_id"]
            planned = wait(mid, "approval")
            rpc("stop")
            time.sleep(0.2)
            subprocess.run([binary, "service", "start"], env=env, check=True, capture_output=True)
            restored = rpc("mission_get", {"mission_id": mid})["mission"]
            assert restored["paused"] and restored["fingerprint"] == planned["fingerprint"]
            assert restored["approval"] is None
            print("PASS singleton, idempotencia, versión obsoleta y recuperación sin ejecución")
        finally:
            try:
                rpc("stop")
            except (OSError, AssertionError):
                pass


if __name__ == "__main__":
    run(str(Path(sys.argv[1]).resolve()))
