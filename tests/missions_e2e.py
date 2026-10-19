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
            for backend in ("claude", "codex", "cursor"):
                for m in members:
                    (Path(m["path"]) / "result.txt").unlink(missing_ok=True)
                params = {"request_id": backend, "team_id": "test",
                          "coordinator": {"backend": backend, "model": "test"}, "objective": "integrar"}
                mid = rpc("mission_start", params)["mission_id"]
                assert rpc("mission_start", params)["mission_id"] == mid
                planned = wait(mid, "approval")
                assert all(not (Path(m["path"]) / "result.txt").exists() for m in members)
                approve = {"mission_id": mid, "version": planned["version"], "fingerprint": planned["fingerprint"]}
                rpc("mission_approve", dict(approve, version=999), error=True)
                assert rpc("mission_get", {"mission_id": mid})["mission"]["stage"] == "approval"
                rpc("mission_approve", approve)
                completed = wait(mid, "done")
                assert all((Path(m["path"]) / "result.txt").read_text() == "implementado y probado\n" for m in members)
                assert completed["report"]
                print(f"PASS coordinación {backend}: planificación → aprobación → tres proveedores → revisión")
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
