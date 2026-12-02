import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectUmlPrerequisites, reportBlockedUml } from '../test/integration/uml-support.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const driverOnly = process.argv[2] === 'driver';
const prerequisites = await inspectUmlPrerequisites();
if (!prerequisites.ok) {
  reportBlockedUml(prerequisites, driverOnly ? 'npm run test:driver:uml' : 'npm run test:uml');
} else {
  const args = ['--test', '--test-concurrency=1'];
  if (driverOnly) args.push('--test-name-pattern=CT3 ');
  args.push('test/jmake-uml.test.js');
  // CLI 与公开 JS API 使用同一批源码和增量缓存；前一步失败即停止。
  const runs = [args];
  if (!driverOnly) runs.push(['test/integration/uml-smoke.mjs']);
  runs.push(['test/integration/uml-driver-smoke.mjs']);
  for (const argv of runs) {
    const child = spawn(process.execPath, argv, { cwd: root, env: process.env, stdio: 'inherit' });
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', code => resolve(code ?? 1));
    });
    if (code !== 0) { process.exitCode = code; break; }
  }
}
