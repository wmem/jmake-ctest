#!/usr/bin/env python3
"""Replay the README Native task from sealed archives in a fresh consumer."""
from pathlib import Path
import json, os, platform, shutil, subprocess, tempfile, time

here = Path(__file__).resolve().parent
out = here / 'reader'
out.mkdir(exist_ok=True)
release = Path(os.environ.get('JMAKE_RELEASE', '/home/mem/work/project/common/tools/jmake/work/release/final')).resolve()
area = Path(tempfile.mkdtemp(prefix='jmake-ctest-docreader-'))
project, prefix, cache = area/'project', area/'tools', area/'npm-cache'
project.mkdir()
(area/'npm-user.conf').write_text('')
(area/'npm-global.conf').write_text('')
env = dict(os.environ)
env.pop('NODE_PATH', None)
env.update(JMAKE_RELEASE=str(release), JMAKE_CTEST_TGZ=str(release/'jmake-ctest-0.1.0.tgz'),
           NPM_CONFIG_CACHE=str(cache), NPM_CONFIG_USERCONFIG=str(area/'npm-user.conf'),
           NPM_CONFIG_GLOBALCONFIG=str(area/'npm-global.conf'))
env['PATH'] = str(prefix/'node_modules/.bin') + os.pathsep + env['PATH']
inputs = {
 'package.json': '{"type":"module"}\n',
 'jmake.js': "export const install = {modules: {'jmake-ctest': process.env.JMAKE_CTEST_TGZ}}\nexport const ctest = {jobs: f => [f.native({id: 'math', tests: ['math_test.c'], suites: ['math']})]}\nexport default () => {}\n",
 'math_test.c': '#include <cautest/cautest.h>\nCAUTEST_CASE(add) { CAUTEST_EXPECT_EQ_INT(4, 2 + 2); }\nCAUTEST_SUITE(math, CAUTEST_CASE_ENTRY(add));\n'
}
for name, text in inputs.items():
 (project/name).write_text(text)
 (out/'inputs').mkdir(exist_ok=True)
 (out/'inputs'/name).write_text(text)
records = []
def run(args, name, cwd=project):
 started = time.time()
 p = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True)
 (out/(name+'.stdout')).write_text(p.stdout)
 (out/(name+'.stderr')).write_text(p.stderr)
 records.append({'argv':args, 'cwd':str(cwd), 'exitCode':p.returncode,
                 'seconds':round(time.time()-started,3), 'stdout':name+'.stdout','stderr':name+'.stderr'})
 (out/'commands.json').write_text(json.dumps(records,indent=2)+'\n')
 print(name, p.returncode, flush=True)
 if p.returncode: raise SystemExit(p.returncode)
 return p.stdout

keys = ['PATH','JMAKE_RELEASE','JMAKE_CTEST_TGZ','NPM_CONFIG_CACHE','NPM_CONFIG_USERCONFIG','NPM_CONFIG_GLOBALCONFIG']
(out/'environment.json').write_text(json.dumps({'platform':platform.platform(),'consumer':str(area),
 'environment':{k:env[k] for k in keys}, 'NODE_PATH':'unset',
 'tools':{k:shutil.which(k,path=env['PATH']) for k in ['node','npm','gcc','ninja']},
 'scope':'fresh prefix/cache/project; only local sealed archives; no device or guest'},indent=2)+'\n')
for tool in ['node','npm','gcc','ninja']:
 run([tool,'--version'],'version-'+tool)
run(['npm','install','--prefix',str(prefix),'--cache',str(cache),'--no-audit','--no-fund',str(release/'jmake-0.1.0-dev.2.tgz')],'core-install',area)
run(['jmake','install'],'module-install')
run(['jmake','ctest','--list','--json'],'list')
run(['jmake','ctest','--plan','--json'],'plan')
assert not (project/'build').exists(), 'list/plan wrote build outputs'
result = json.loads(run(['jmake','ctest','math','--reporter','json','--reporter','junit','--reporter','html','--json'],'native'))
(out/'native-result.json').write_text(json.dumps(result,indent=2)+'\n')
assert result['status'] == 'SUCCESS'
summary = json.loads(Path(result['summaryPath']).read_text())
receipt_path = Path(result['resultDir'])/'math/receipt-nativeCompile-math.json'
receipt = json.loads(receipt_path.read_text())
job = json.loads((Path(result['resultDir'])/'jobs/math/job.json').read_text())
hello = next(d['hello'] for s in job['steps'] for d in s.get('diagnostics',[]) if 'hello' in d)
assert summary['counts']['cases']['pass'] == 1
assert all(receipt[k] == 'success' for k in ['requestStatus','files','lifecycle'])
assert receipt['protocolBuildId'] == hello['buildId']
assert not (project/'node_modules').exists()
# Retain report text, not compiled binaries or installed packages.
report = project/'build/.ctest/results'
for p in report.rglob('*'):
 if p.is_file() and p.suffix in ['.json','.jsonl','.html','.xml','.log','.txt']:
  dst=out/'results'/p.relative_to(report);dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dst)
(out/'README.md').write_text('# README reader task\n\nFresh consumer path and the selected environment are in environment.json. All actual argv/cwd/exit codes and stdout/stderr are retained. list and plan were followed by an assertion that no build directory existed. The run only compiles and executes the README Native CTP program. Reports are copied from the fresh consumer; installed package/cache/ELF files remain outside the repository. No old evidence or release artifact is modified.\n')
print('RESULTS',report,flush=True)
