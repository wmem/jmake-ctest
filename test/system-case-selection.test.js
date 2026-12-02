import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';

const repo=path.resolve(import.meta.dirname,'..');
const cli=process.env.JMAKE_CLI??path.resolve(process.env.JMAKE_ROOT??path.join(repo,'../jmake'),'bin/jmake.mjs');
const evidence=process.env.JMAKE_SYSTEM_CASE_EVIDENCE;
let area,archive;
async function exec(command,args,cwd){
 const result=spawnSync(command,args,{cwd,encoding:'utf8',maxBuffer:16*1024*1024});
 if(evidence){await fs.mkdir(evidence,{recursive:true});await fs.appendFile(path.join(evidence,'commands.jsonl'),JSON.stringify({command,args,cwd,code:result.status,stdout:result.stdout,stderr:result.stderr})+'\n');}
 return result;
}
before(async()=>{
 area=await fs.mkdtemp(path.join(os.tmpdir(),'ctest-system-selection-'));
 const packed=await exec('npm',['pack','--ignore-scripts','--json','--pack-destination',area],repo);
 assert.equal(packed.status,0,packed.stderr);archive=path.join(area,JSON.parse(packed.stdout)[0].filename);
});
after(async()=>{if(area)await fs.rm(area,{recursive:true,force:true});});
async function fixture(t,name,body){
 const directory=path.join(area,name);await fs.mkdir(directory);await fs.writeFile(path.join(directory,'package.json'),'{"type":"module"}\n');
 await fs.writeFile(path.join(directory,'jmake.js'),`import fs from 'node:fs/promises';export const install={modules:{'@wmem/jmake-ctest':${JSON.stringify(archive)}}};export const ctest={jobs:f=>[${body}]};export default()=>{};\n`);
 const run=async(args,code)=>{const r=await exec(process.execPath,[cli,'-P',directory,...args],directory);assert.equal(r.status,code,r.stdout+r.stderr);return r;};
 await run(['install','--json'],0);
 const manifest=JSON.parse(await fs.readFile(path.join(directory,'.jmake/modules/node_modules/@wmem/jmake-ctest/package.json'),'utf8'));
 assert.equal(manifest.version,JSON.parse(await fs.readFile(path.join(repo,'versions.json'),'utf8')).release);
 return {directory,run};
}

test('installed CLI maps approved System --case to4 and keeps no-case unsupported overrides2 before any Step',async t=>{
 const f=await fixture(t,'system',`f.testJob({id:'plain',scope: 'regression',policy:{resultMode:'steps'},workflow:[f.defineStep({kind:'marker',phase:'run',execute:async()=>{await fs.appendFile(new URL('./marker',import.meta.url),'X');}})]})`);
 const r=await f.run(['ctest','plain','--case','not-supported','--json'],4);
 assert.match(r.stderr,/selection_error: 所选 Job 没有标准 C Test Run Step/);
 const suite=await f.run(['ctest','plain','--suite','not-supported','--json'],2);
 assert.match(suite.stderr,/selection_error: 所选 Job 没有标准 C Test Run Step/);
 const timeout=await f.run(['ctest','plain','--case-timeout','1000','--json'],2);
 assert.match(timeout.stderr,/selection_error: 所选 Job 没有标准 C Test Run Step/);
 await assert.rejects(fs.access(path.join(f.directory,'marker')));
 await assert.rejects(fs.access(path.join(f.directory,'build')));
 const normal=await f.run(['ctest','plain','--json'],0);assert.equal(JSON.parse(normal.stdout).status,'SUCCESS');
 assert.equal(await fs.readFile(path.join(f.directory,'marker'),'utf8'),'X');
 await f.run(['ctest','--tags','nothing-selected','--json'],4);
 assert.equal(await fs.readFile(path.join(f.directory,'marker'),'utf8'),'X');
});

test('installed CLI retains actual Native CTP empty Case4, assertion FAIL1 and true build ERROR2',async t=>{
 const f=await fixture(t,'native',`f.native({id:'native',tests:['tests.c'],suites:['smoke']})`);
 await fs.copyFile(path.join(repo,'test/fixtures/native/smoke_test.c'),path.join(f.directory,'tests.c'));
 const passing=await f.run(['ctest','native','--case','passes','--json'],0);
 const pass=JSON.parse(await fs.readFile(JSON.parse(passing.stdout).resultPath,'utf8'));
 assert.equal(pass.jobs[0].groups.flatMap(g=>g.cases)[0].status,'PASS');
 const empty=await f.run(['ctest','native','--case','nothing-matches','--json'],4);
 const run=JSON.parse(await fs.readFile(JSON.parse(empty.stdout).resultPath,'utf8'));
 assert.equal(run.jobs[0].groups.length,0);assert.match(JSON.stringify(run),/selection_error/);
 assert(run.jobs[0].artifacts.some(a=>a.kind==='build-receipt'));
 const fail=await f.run(['ctest','native','--case','fails','--json'],1);assert.equal(JSON.parse(fail.stdout).status,'FAIL');
 await fs.appendFile(path.join(f.directory,'tests.c'),'\n#error actual_build_error\n');
 const error=await f.run(['ctest','native','--case','nothing-matches','--json'],2);
 assert.equal(JSON.parse(error.stdout).status,'ERROR');
});
