"""Only the legacy, device-free connector and scripted-transport suites."""
import os
import subprocess
import tempfile

with tempfile.TemporaryDirectory() as work:
    subprocess.run(["python3", "-B", "../../xmake/x-pyocd/tests/test_worker.py", "-q"],
                   env={**os.environ, "TMPDIR": work}, check=True)
subprocess.run(["node", "--test", "--test-concurrency=1", "--test-reporter=spec",
                "../../xmake/cautest/test/session.test.js"], check=True)
