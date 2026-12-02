"""Two local PTY pairs and an actual SIGINT to the old Linux backend."""
import json
import os
import select
import signal
import subprocess
import sys
import tempfile
import termios
import time
from pathlib import Path

def read_through(fd, marker):
    data = b""
    end = time.monotonic() + 3
    while marker not in data and time.monotonic() < end:
        if select.select([fd], [], [], max(0, end - time.monotonic()))[0]:
            data += os.read(fd, 4096)
    assert marker in data, data

backend = Path("../../xmake/x-console/addon/modules/runtime/terminal.py").resolve()
ui, stdin = os.openpty()
board, port = os.openpty()
before = termios.tcgetattr(stdin)
serial = termios.tcgetattr(port)
serial[2] &= ~(termios.HUPCL | termios.CRTSCTS)
try:
    with tempfile.TemporaryDirectory() as tmp:
        cfg = Path(tmp, "cfg.json")
        cfg.write_text(json.dumps({"serial":{"port":os.ttyname(port),"baud_rate":115200,"board_control":{}}}))
        with subprocess.Popen([sys.executable, "-B", backend, "--config", cfg],
                              stdin=stdin, stdout=stdin, stderr=stdin) as child:
            try:
                read_through(ui, b"Ctrl+C")
                end = time.monotonic() + 3
                while time.monotonic() < end and termios.tcgetattr(stdin) == before:
                    time.sleep(0.01)
                assert termios.tcgetattr(stdin) != before
                packet = bytes([0, 255, 3, 10])
                os.write(board, packet)
                read_through(ui, packet)
                child.send_signal(signal.SIGINT)
                status = child.wait(timeout=3)
                assert status != 0
            finally:
                if child.poll() is None:
                    child.kill()
        assert termios.tcgetattr(stdin) == before
        assert termios.tcgetattr(port) == serial
        print("PASS PTY inbound 00 ff 03 0a, external SIGINT", status, "both termios restored")
finally:
    for fd in [ui, stdin, board, port]:
        os.close(fd)
