"""Check the documentation, not the future product CLI."""
from pathlib import Path
import os
import re
import subprocess
import tempfile
from collections import Counter

docs = Path("docs")
counts = Counter()
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for page in sorted(docs.rglob("*")):
        if page.suffix not in (".md", ".mdoc"):
            continue
        counts["pages"] += 1
        body = page.read_text()
        for language, code in re.findall(r"^```(\w+)\n(.*?)^```", body, re.S | re.M):
            counts[language] += 1
            if language == "javascript":
                subprocess.run(["node", "--input-type=module", "--check"], input=code,text=True,check=True)
                if page == docs / "guide/tools.md":
                    (root / "jmake.mjs").write_text(code)
            elif language == "sh":
                subprocess.run(["sh", "-n"],input=code,text=True,check=True)
            elif language == "c":
                subprocess.run(["gcc","-x","c","-","-o",str(root/"hello")],input=code,text=True,check=True)
                assert subprocess.check_output([root/"hello"],text=True) == "hello\n"
        prose = re.sub(r"^```.*?^```", "", body, flags=re.M|re.S)
        for dest in re.findall(r"\]\(([^)]+)\)",prose):
            file = dest.split("#")[0]
            if file and ":" not in file:
                assert (page.parent/file).is_file(), (page,dest)
                counts["links"] += 1
    (root/".env").write_text("BOARD_PORT=/dev/fixture-only\nBOARD_BAUD=9600\n")
    snippet = """
    import assert from 'node:assert/strict';
    import * as p from './jmake.mjs';
    assert.deepEqual(Object.keys(p.install.modules),['jmake-console','jmake-ctest']);
    assert.deepEqual(p.console.settings(),{port:'/dev/fixture-only',baud:'9600'});
    process.env.BOARD_BAUD='115200';
    assert.equal(p.console.settings().baud,'115200');
    assert.deepEqual(p.ctest.jobs({native: value=>value}),[{id:'math',artifact:{target:'math-tests',role:'exe'}}]);
    """
    env = {k:v for k,v in os.environ.items() if k not in ("BOARD_PORT","BOARD_BAUD")}
    subprocess.run(["node","--input-type=module","-e",snippet],cwd=root,env=env,check=True)
print("PASS examples, cold project config and local links", dict(counts))
