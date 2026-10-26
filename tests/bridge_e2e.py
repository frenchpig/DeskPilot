#!/usr/bin/env python3
"""Prueba el puente `bridge` contra un servicio real aislado en un directorio temporal.

Uso: tests/bridge_e2e.py RUTA_AL_BINARIO

Cubre: hello, 100 llamadas intercaladas (<=16 en vuelo), put_file de 10 MiB, wslpath,
rechazo de stop/service/run, trama sobredimensionada, cortes a mitad y que el PID del
servicio no cambie. Nunca usa el servicio habitual: todo vive bajo AGENT_TEAM_SERVICE_DIR.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time

MAX_INFLIGHT = 16
CHUNK = 1024 * 1024


class Env:
    """Entorno aislado y control del servicio de prueba."""

    def __init__(self, binary, root):
        self.binary = binary
        self.root = root
        self.state = root / "state"
        self.service_dir = root / "service"
        self.env = dict(os.environ, HOME=str(root), XDG_CONFIG_HOME=str(root / "config"),
                        XDG_STATE_HOME=str(self.state), AGENT_TEAM_SERVICE_DIR=str(self.service_dir),
                        CLAUDE_CONFIG_DIR=str(root / "claude"))
        for name in ("AGENT_TEAM_TUI_SOCKET", "AGENT_TEAM_MANAGED_MISSION"):
            self.env.pop(name, None)
        assert str(self.service_dir).startswith(tempfile.gettempdir()), "el servicio de prueba debe ser temporal"

    def cli(self, *args):
        return subprocess.run([str(self.binary), *args], env=self.env, cwd=self.root,
                              capture_output=True, text=True, timeout=15, check=True)

    def status(self):
        return json.loads(self.cli("service", "status").stdout)

    def uploads(self):
        return self.state / "agent-team-claude" / "uploads"


class Bridge:
    """Proceso `bridge` con un hilo lector que entrega las tramas en una cola."""

    def __init__(self, env, close_stderr=False):
        self.process = subprocess.Popen([str(env.binary), "bridge"], env=env.env, cwd=env.root,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.frames = queue.Queue()
        self.stderr = b""
        self.stderr_done = threading.Event()
        threading.Thread(target=self._read, daemon=True).start()
        if close_stderr:
            self.process.stderr.close()
        else:
            threading.Thread(target=self._drain_stderr, daemon=True).start()
        self.hello = self.recv()
        assert self.hello["t"] == "hello", self.hello

    def _read(self):
        for line in self.process.stdout:
            self.frames.put(json.loads(line))
        self.frames.put(None)

    def _drain_stderr(self):
        self.stderr = self.process.stderr.read()
        self.stderr_done.set()

    def send_raw(self, data):
        self.process.stdin.write(data)
        self.process.stdin.flush()

    def send(self, ident, method, params=None):
        frame = {"t": "req", "id": ident, "method": method}
        if params is not None:
            frame["params"] = params
        self.send_raw(json.dumps(frame).encode() + b"\n")

    def recv(self, timeout=20):
        """Siguiente trama que no sea ping."""
        while True:
            frame = self.frames.get(timeout=timeout)
            if frame is None or frame["t"] != "ping":
                return frame

    def call(self, ident, method, params=None):
        self.send(ident, method, params)
        frame = self.recv()
        assert frame["id"] == ident, frame
        return frame

    def result(self, ident, method, params=None):
        frame = self.call(ident, method, params)
        assert frame["t"] == "reply", frame
        assert frame["body"]["version"] == 1 and "result" in frame["body"], frame
        return frame["body"]["result"]

    def close(self, timeout=10):
        self.process.stdin.close()
        code = self.process.wait(timeout=timeout)
        self.process.stdout.close()
        return code


def check_hello(bridge, pid):
    hello = bridge.hello
    assert hello["v"] == 1 and hello["max_inflight"] == MAX_INFLIGHT, hello
    assert hello["max_request"] == 2 * 1024 * 1024 and hello["max_reply"] == 64 * 1024 * 1024, hello
    assert hello["max_reply_frame"] > hello["max_reply"], hello
    assert "shared_sessions_v1" in hello["features"] and hello["started"] is False, hello
    assert set(hello["local"]) == {"bridge_put_file", "bridge_wslpath"}, hello
    assert bridge.result(1, "status")["pid"] == pid


def check_interleaved(bridge, pid):
    """100 llamadas con a lo sumo 16 en vuelo; cada respuesta corresponde a su id."""
    methods = ["status", "team_list", "mission_list", "sessions_list"]
    sent, done = 0, {}
    while len(done) < 100:
        while sent < 100 and sent - len(done) < MAX_INFLIGHT:
            bridge.send(1000 + sent, methods[sent % len(methods)])
            sent += 1
        frame = bridge.recv()
        assert frame["t"] == "reply" and frame["id"] not in done, frame
        done[frame["id"]] = frame
    assert sorted(done) == list(range(1000, 1100))
    for ident, frame in done.items():
        assert frame["body"]["version"] == 1 and "result" in frame["body"], frame
        if methods[(ident - 1000) % len(methods)] == "status":
            assert frame["body"]["result"]["pid"] == pid


def check_busy(env, pid):
    """Con 16 esperas largas aparcadas en el servicio, la 17 se rechaza al instante."""
    bridge = Bridge(env)
    for ident in range(2000, 2000 + MAX_INFLIGHT):
        bridge.send(ident, "mission_watch", {"revision": 10**9})
    bridge.send(2100, "status")
    frame = bridge.recv(timeout=5)
    assert frame["t"] == "transport_error" and frame["code"] == "busy" and frame["id"] == 2100, frame
    started = time.monotonic()
    assert bridge.close() == 0
    assert time.monotonic() - started < 6, "EOF debe terminar tras el plazo de gracia"
    assert env.status()["pid"] == pid


def put_file(bridge, env, size, pid):
    """Sube `size` bytes en trozos, intercalando llamadas normales, y verifica el contenido."""
    data = os.urandom(size)
    upload = None
    for seq, offset in enumerate(range(0, size, CHUNK)):
        part = data[offset:offset + CHUNK]
        params = {"seq": seq, "data": base64.b64encode(part).decode(), "last": offset + CHUNK >= size}
        params.update({"upload_id": upload} if upload else {"name": "../Foto grande.png"})
        result = bridge.result(3000 + seq, "bridge_put_file", params)
        upload = result["upload_id"]
        assert bridge.result(4000 + seq, "status")["pid"] == pid
    path = Path(result["path"])
    assert result["size"] == size and path.name == "Foto_grande.png", result
    assert path.parent == env.uploads() / upload, path
    assert hashlib.sha256(path.read_bytes()).digest() == hashlib.sha256(data).digest()
    assert stat.S_IMODE(path.stat().st_mode) == 0o600 and stat.S_IMODE(path.parent.stat().st_mode) == 0o700
    assert stat.S_IMODE(env.uploads().stat().st_mode) == 0o700
    return path


def check_put_file_limits(bridge):
    first = bridge.result(5000, "bridge_put_file", {"name": "x.bin", "seq": 0, "data": "AAAA"})
    bad = bridge.call(5001, "bridge_put_file", {"upload_id": first["upload_id"], "seq": 7, "data": "AAAA"})
    assert "seq" in bad["body"]["error"], bad
    bad = bridge.call(5002, "bridge_put_file", {"upload_id": "../../etc", "seq": 0, "data": "AAAA"})
    assert "error" in bad["body"], bad
    big = bridge.result(5003, "bridge_put_file", {"name": "grande.bin", "seq": 0, "data": ""})["upload_id"]
    chunk = base64.b64encode(b"\0" * CHUNK).decode()
    for seq in range(1, 17):
        bridge.result(5100 + seq, "bridge_put_file", {"upload_id": big, "seq": seq, "data": chunk})
    over = bridge.call(5200, "bridge_put_file", {"upload_id": big, "seq": 17, "data": chunk})
    assert "16 MiB" in over["body"]["error"], over
    assert not (bridge.env_uploads / big).exists()


def check_wslpath(bridge):
    if not shutil.which("wslpath"):
        print("AVISO: wslpath no existe aquí; se omite la conversión real")
        return
    if not Path("/mnt/c").is_dir():
        print("AVISO: no hay /mnt/c; se omite la conversión real")
        return
    assert bridge.result(6000, "bridge_wslpath", {"path": "C:\\Users"})["path"] == "/mnt/c/Users"
    assert bridge.result(6003, "bridge_wslpath", {"path": "/mnt/c/Users", "to": "windows"})["path"] == "C:\\Users"
    assert "error" in bridge.call(6001, "bridge_wslpath", {"path": "-w"})["body"]
    assert "error" in bridge.call(6002, "bridge_wslpath", {})["body"]


def check_rejections(bridge, env, pid):
    for ident, method in enumerate(["stop", "service", "run"], start=7000):
        frame = bridge.call(ident, method)
        assert frame["t"] == "transport_error" and frame["code"] == "method_rejected", frame
    frame = bridge.call(7010, "m" * 129)
    assert frame["code"] == "invalid_method", frame
    bridge.send_raw(b"no es json\n")
    frame = bridge.recv()
    assert frame["t"] == "transport_error" and frame["code"] == "bad_frame" and frame["id"] is None, frame
    # Trama de 3 MiB: se descarta entera y el flujo sigue alineado.
    bridge.send_raw(json.dumps({"t": "req", "id": 7020, "method": "x", "params": "a" * (3 * 1024 * 1024)}).encode() + b"\n")
    assert bridge.recv()["code"] == "too_large"
    assert bridge.result(7021, "status")["pid"] == pid
    assert env.status()["pid"] == pid


def check_closed_stderr(env, pid):
    """Un cliente que cierra stderr (EPIPE al registrar) no tumba el puente."""
    bridge = Bridge(env, close_stderr=True)
    for ident, method in enumerate(["stop", "run", "service"], start=8000):
        frame = bridge.call(ident, method)
        assert frame["t"] == "transport_error" and frame["code"] == "method_rejected", frame
    assert bridge.result(8010, "status")["pid"] == pid
    assert bridge.close() == 0
    assert env.status()["pid"] == pid


def check_cuts(env, pid):
    """Cortes a mitad de subida y a mitad de trama: el servicio sigue intacto."""
    midway = Bridge(env)
    first = midway.result(1, "bridge_put_file", {"name": "a.bin", "seq": 0, "data": base64.b64encode(b"x" * CHUNK).decode()})
    midway.send_raw(b'{"t":"req","id":2,"method":"status","para')
    assert midway.close() == 0, "EOF con una trama a medias debe terminar sin error"
    assert (env.uploads() / first["upload_id"]).exists(), "la subida a medias queda hasta su TTL"
    assert env.status()["pid"] == pid

    killed = Bridge(env)
    killed.send(1, "mission_watch", {"revision": 10**9, "timeout": 1})
    killed.process.send_signal(signal.SIGKILL)
    killed.process.wait(timeout=5)
    assert env.status()["pid"] == pid

    eof = Bridge(env)
    eof.send(1, "mission_watch", {"revision": 10**9, "timeout": 1})
    assert eof.close() == 0
    assert env.status()["pid"] == pid
    assert midway.stderr_done.wait(5) and b"eHh4" not in midway.stderr, "los logs no deben contener datos"


def check_restart_only_when_down(env):
    """Con el servicio parado, el puente lo arranca (started=true); con él en marcha, no."""
    env.cli("service", "stop")
    deadline = time.monotonic() + 5
    while (env.service_dir / "service.sock").exists() and time.monotonic() < deadline:
        time.sleep(0.05)
    bridge = Bridge(env)
    assert bridge.hello["started"] is True, bridge.hello
    new_pid = bridge.result(1, "status")["pid"]
    assert new_pid == env.status()["pid"]
    assert bridge.close() == 0
    again = Bridge(env)
    assert again.hello["started"] is False and again.result(1, "status")["pid"] == new_pid
    assert again.close() == 0
    return new_pid


def run(binary):
    with tempfile.TemporaryDirectory(prefix="bridge-e2e-") as temporary:
        env = Env(binary, Path(temporary))
        env.cli("service", "start")
        try:
            pid = env.status()["pid"]
            bridge = Bridge(env)
            bridge.env_uploads = env.uploads()
            check_hello(bridge, pid)
            check_interleaved(bridge, pid)
            check_busy(env, pid)
            put_file(bridge, env, 10 * 1024 * 1024, pid)
            check_put_file_limits(bridge)
            check_wslpath(bridge)
            check_rejections(bridge, env, pid)
            assert bridge.close() == 0
            assert env.status()["pid"] == pid, "el puente cambió el PID del servicio"
            check_closed_stderr(env, pid)
            check_cuts(env, pid)
            assert env.status()["pid"] == pid
            check_restart_only_when_down(env)
            print("PASS: hello, 100 llamadas intercaladas, tope de 16, put_file 10 MiB, límites, wslpath, "
                  "rechazos, cortes y PID del servicio sin cambio")
        finally:
            if (env.service_dir / "service.sock").exists():
                env.cli("service", "stop")


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve(strict=True))
