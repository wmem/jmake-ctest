// Local ESM descriptors and dispatch only; no npm, Ninja or Jmake runtime.
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';

const dir = mkdtempSync(path.join(tmpdir(),'jmake-cmd-'));
const url = file => pathToFileURL(path.join(dir,file)).href;
const write = (file,body)=>writeFileSync(path.join(dir,file),body);
try {
  write('eager.mjs',"import 'jmake-review-missing-package'; export const install={}");
  await assert.rejects(import(url('eager.mjs')),{code:'ERR_MODULE_NOT_FOUND'});
  write('project.mjs',"export const install={modules:{p:'local-fixture'}}; export const ctest={jobs(api){return [api.native('math')]}}; export default function(api){api.task('board'); api.hook(()=>{throw Error('unexpected hook')})}");
  const project = await import(url('project.mjs'));
  assert.equal(project.install.modules.p,'local-fixture'); // no default during install
  await assert.rejects(import(url('p/index.mjs')),{code:'ERR_MODULE_NOT_FOUND'});
  mkdirSync(path.join(dir,'p'));
  write('p/index.mjs',"export const jobs={native:id=>({id})};export const commands={ctest:{configKey:'ctest',run(ctx,config){return config.jobs(jobs)}}}");
  const plugin = await import(url('p/index.mjs'));
  const names = new Map();
  function register(name,owner) {
    if (names.has(name)) throw Error(names.get(name)+' conflicts with '+owner);
    names.set(name,owner);
  }
  for (const name of ['install','build','clean','help','version']) register(name,'core');
  for (const name of Object.keys(plugin.commands)) register(name,'plugin p');
  project.default({task:name=>register(name,'task'),hook:()=>{}});
  assert.throws(()=>register('ctest','task duplicate'),/plugin p/);
  assert.throws(()=>register('help','another plugin'),/core/);
  assert.throws(()=>register('ctest','plugin q'),/plugin p/);
  const c = plugin.commands.ctest;
  assert.deepEqual(c.run({},project[c.configKey]),[{id:'math'}]);
  assert.deepEqual({...parseEnv('PORT=fixture\nBAUD=9600'), ...{PORT:'env'}, ...{BAUD:'115200'}},{PORT:'env',BAUD:'115200'});
  console.log('PASS eager import failure, cold config, missing entry, one static object with lazy jobs, descriptor dispatch, 3 conflicts, Node .env overlay');
} finally {rmSync(dir,{recursive:true});}
