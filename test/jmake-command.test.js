import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,mkdir,cp,copyFile,readFile,readdir,rm,writeFile,stat} from 'node:fs/promises';import path from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
const repo=fileURLToPath(new URL('../',import.meta.url)),core=process.env.JMAKE_ROOT??path.resolve(repo,'../jmake'),cli=path.join(core,'bin/jmake.mjs');let archive,area;const saved=process.env.JMAKE_CTEST_EVIDENCE;
async function exec(argv,env=process.env){const result=await new Promise((resolve,reject)=>{const c=spawn(argv[0],argv.slice(1),{cwd:repo,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';c.stdout.on('data',v=>stdout+=v);c.stderr.on('data',v=>stderr+=v);c.on('error',reject);c.on('close',(code,signal)=>resolve({code,signal,stdout,stderr}));});if(saved){await mkdir(saved,{recursive:true});await import('node:fs/promises').then(fs=>fs.appendFile(path.join(saved,'commands.jsonl'),JSON.stringify({argv,...result})+'\n'));}return result;}
before(async()=>{area=await mkdtemp(path.join(tmpdir(),'jmake-ctest-pack-'));const packed=await exec(['npm','pack','--ignore-scripts','--json','--pack-destination',area]);assert.equal(packed.code,0,packed.stderr);archive=path.join(area,JSON.parse(packed.stdout)[0].filename);});after(async()=>{if(area)await rm(area,{recursive:true,force:true});});
async function fixture(t,name){const p=await mkdtemp(path.join(tmpdir(),'jmake-ctest-'+name+'-'));t.after(()=>rm(p,{recursive:true,force:true}));await writeFile(p+'/package.json','{"type":"module"}\n');await copyFile(repo+'/test/fixtures/native/smoke_test.c',p+'/tests.c');return p;}
async function config(p,body,targets=''){await writeFile(p+'/jmake.js',`import fs from 'node:fs/promises';\nexport const install={modules:{'@wmem/jmake-ctest':${JSON.stringify(archive)}}};\nexport const ctest={jobs:f=>[${body}]};\nexport const beforeBuild=ctx=>fs.appendFile(ctx.paths.projectDir+'/hooks','before\\n');\nexport const afterBuild=ctx=>fs.appendFile(ctx.paths.projectDir+'/hooks','after\\n');\nexport default async api=>{${targets}};\n`);}
async function jmake(p,args,expected=0){const result=await exec([process.execPath,cli,'-P',p,...args]);assert.equal(result.code,expected,result.stdout+result.stderr);if(saved&&args[0]==='ctest'){try{const summary=JSON.parse(result.stdout);if(summary.resultDir)await cp(summary.resultDir,path.join(saved,'runs',summary.runId),{recursive:true});}catch(error){if(error.name!=='SyntaxError')throw error;}}return result;}
async function install(p){await jmake(p,['install','--json']);}
const list=async p=>readdir(p).catch(()=>[]);

test('提前准备的标准 C 编译真正重叠，独立请求失败不污染其他 Job',{timeout:30000},async t=>{
 const p=await fixture(t,'prepare-native'),wrapper=p+'/cc.mjs',log=p+'/compile.jsonl';
 await writeFile(wrapper,`import fs from 'node:fs';import {spawnSync} from 'node:child_process';const args=process.argv.slice(2),compiling=args.includes('-c'),id=args.find(a=>a.startsWith('-DCTEST_JOB_ID='))?.split('=')[1];if(compiling)fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({id,kind:'start'})+'\\n');setTimeout(()=>{const result=spawnSync('cc',args,{stdio:'inherit'});if(compiling)fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({id,kind:'end'})+'\\n');process.exit(result.status??1);},compiling?100:0);`);
 await writeFile(p+'/tests.c',(await readFile(p+'/tests.c','utf8'))+'\n#if defined(FAIL_SECOND)\n#error DELIBERATE_PREPARATION_FAILURE\n#endif\n');
 const compiler=process.execPath+' '+wrapper;
 const body=`...[0,1,2].map(i=>f.native({id:'native.'+i,prepareThrough:'build',tests:['tests.c'],suites:['smoke'],run:{case:['passes']},build:{compiler:${JSON.stringify(compiler)},cflags:['-DCTEST_JOB_ID='+i,...(process.env.FAIL_SECOND&&i===1?['-DFAIL_SECOND=1']:[])]}}))`;
 await config(p,body);await install(p);
 await writeFile(log,'');const successful=await jmake(p,['ctest','-p2','-j1','--json']);const result=JSON.parse(await readFile(JSON.parse(successful.stdout).resultPath,'utf8'));
 const active=new Set();let maximum=0;for(const row of (await readFile(log,'utf8')).trim().split('\n').map(JSON.parse)){if(row.kind==='start'){active.add(row.id);maximum=Math.max(maximum,active.size);}else active.delete(row.id);}
 assert.equal(maximum,2);assert(result.jobs.every(job=>job.status==='SUCCESS'));assert(result.jobs.every(job=>job.artifacts.some(a=>a.kind==='build-receipt'&&a.path)));
 const original=await readFile(p+'/jmake.js','utf8');await writeFile(p+'/jmake.js',original.replace("prepareThrough:'build'","prepareThrough:'prepare'"));
 const prepareOnly=await jmake(p,['ctest','native.0','-p2','-j1','--json']);const ordinary=JSON.parse(await readFile(JSON.parse(prepareOnly.stdout).resultPath,'utf8'));const receipt=ordinary.jobs[0].artifacts.find(a=>a.kind==='build-receipt');assert(!JSON.parse(await readFile(receipt.path,'utf8')).outputs.some(output=>output.path.includes('/.jmake/isolated/')));await writeFile(p+'/jmake.js',original);
 const failed=await exec([process.execPath,cli,'-P',p,'ctest','-p3','-j1','--json'],{...process.env,FAIL_SECOND:'1'});assert.equal(failed.code,2,failed.stdout+failed.stderr);const failure=JSON.parse(await readFile(JSON.parse(failed.stdout).resultPath,'utf8'));
 assert.deepEqual(failure.jobs.map(job=>job.status),['SUCCESS','ERROR','SUCCESS']);assert.equal(failure.jobs[1].groups.length,0);assert.match(JSON.stringify(failure.jobs[1].errors),/DELIBERATE_PREPARATION_FAILURE/);
});

test('安装后的 -p/--prepare-jobs 按优先级控制准备并发，Job 内与测试执行仍串行',{timeout:30000},async t=>{
 const p=await fixture(t,'prepare'),log=p+'/schedule.jsonl';
 const body=`...[0,1,2,3].map(i=>f.testJob({id:'job.'+i,prepareThrough:'build',policy:{resultMode:'steps'},workflow:[f.defineStep({kind:'compile',phase:'build',async execute(ctx){await fs.appendFile(${JSON.stringify(log)},JSON.stringify({kind:'start',id:i})+'\\n');await new Promise(resolve=>setTimeout(resolve,80));ctx.state.set('compiled',i);await fs.appendFile(${JSON.stringify(log)},JSON.stringify({kind:'end',id:i})+'\\n');}}),f.defineStep({kind:'test',phase:'run',async execute(ctx){if(ctx.state.get('compiled')!==i)throw Error('lost Job state');await fs.appendFile(${JSON.stringify(log)},JSON.stringify({kind:'run',id:i})+'\\n');}})]}))`;
 await config(p,body);await install(p);await writeFile(p+'/.env','JMAKE_CTEST_PREPARE_JOBS=2\n');
 const base={...process.env};delete base.JMAKE_CTEST_PREPARE_JOBS;
 for(const [args,env,count] of [[[],{},2],[[],{JMAKE_CTEST_PREPARE_JOBS:'1'},1],[['-p3'],{JMAKE_CTEST_PREPARE_JOBS:'invalid'},3],[['--prepare-jobs=2'],{},2],[['-p','2'],{},2]]){
  await writeFile(log,'');const result=await exec([process.execPath,cli,'-P',p,'ctest',...args,'--json'],{...base,...env});assert.equal(result.code,0,result.stdout+result.stderr);
  let active=0,maximum=0;const records=(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse);
  for(const record of records){if(record.kind==='start')maximum=Math.max(maximum,++active);else if(record.kind==='end')active--;}
  assert.equal(maximum,count);assert.deepEqual(records.filter(item=>item.kind==='run').map(item=>item.id),[0,1,2,3]);
 }
 for(const value of ['0','-1','1.5'])await jmake(p,['ctest','-p',value,'--json'],3);
 const plan=JSON.parse((await jmake(p,['ctest','--plan','--json'])).stdout);assert(plan.every(job=>job.prepareThrough==='build'));
});

test('安装后的默认环境表达式与 --env 一致，实际 run 只执行所选 Job',async t=>{
 const p=await fixture(t,'default-env'),log=p+'/selected';
 const body=[undefined,'a','b','c'].map(environment=>{const id=environment??'common';return `f.system({id:${JSON.stringify(id)},${environment===undefined?'':`environment:${JSON.stringify(environment)},`}steps:[{program:process.execPath,args:['-e',${JSON.stringify("require('fs').appendFileSync("+JSON.stringify(log)+","+JSON.stringify(id+'\n')+")")}]}]})`;}).join(',');
 await config(p,body);const initial=await readFile(p+'/jmake.js','utf8');await writeFile(p+'/jmake.js',initial.replace('ctest={jobs:',"ctest={selection:{defaultEnvironment:'a|b'},jobs:"));await install(p);
 for(const [args,wanted]of [[[],['common','a','b']],[['--env','c'],['common','c']]]) {
  await writeFile(log,'');const result=await jmake(p,['ctest',...args,'--json']);assert.equal(JSON.parse(result.stdout).status,'SUCCESS');assert.deepEqual((await readFile(log,'utf8')).trim().split('\n'),wanted);
 }
 await writeFile(p+'/jmake.js',initial.replace('ctest={jobs:',"ctest={selection:{defaultEnvironment:'*'},jobs:"));
 assert.deepEqual(JSON.parse((await jmake(p,['ctest','--list','--json'])).stdout).map(job=>job.id),['common','a','b','c']);
 await writeFile(p+'/jmake.js',initial.replace('ctest={jobs:',"ctest={selection:{defaultEnvironment:'a||b'},jobs:"));
 const invalid=await jmake(p,['ctest','--list','--env','a','--json'],3);assert.match(invalid.stderr,/selection.defaultEnvironment/);
});

test('CTest -j 和独立变量贯穿源码 Worker、静态 Target 及其外层 Ninja',{timeout:30000},async t=>{
 const p=await fixture(t,'jobs'),wrapper=p+'/cc.mjs',log=p+'/cc.log',trace=p+'/trace.jsonl';
 await writeFile(wrapper,`import fs from 'node:fs';import {spawnSync} from 'node:child_process';fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({args:process.argv.slice(2),flags:process.env.MAKEFLAGS})+'\\n');const result=spawnSync('cc',process.argv.slice(2),{stdio:'inherit'});process.exit(result.status??1);`);
 const compiler=process.execPath+' '+wrapper;
 await config(p,`f.native({id:'source',tests:['tests.c'],suites:['smoke'],run:{case:['passes']},build:{compiler:${JSON.stringify(compiler)}}}),f.native({id:'artifact',artifact:{target:'static-tests',role:'executable'},run:{case:['passes']}})`,`const {nativeTarget}=await api.use('@wmem/jmake-ctest');api.target('static-tests',nativeTarget({tests:['tests.c'],suites:['smoke'],build:{compiler:${JSON.stringify(compiler)},cflags:['-DSTATIC_TARGET=1']}}));`);await install(p);
 await writeFile(p+'/.env','JMAKE_JOBS=invalid\nJMAKE_CTEST_JOBS=3\n');
 const env={...process.env,JMAKE_TRACE_FILE:trace};delete env.JMAKE_CTEST_JOBS;delete env.JMAKE_JOBS;
 for(const [args,extra,expected]of [[[],{},3],[[],{JMAKE_CTEST_JOBS:'2'},2],[['-j4'],{JMAKE_CTEST_JOBS:'invalid'},4],[['--jobs=5'],{},5],[['-j','2'],{},2]]){
  await writeFile(log,'');await writeFile(trace,'');await writeFile(p+'/tests.c',(await readFile(p+'/tests.c','utf8'))+'\n');
  const result=await exec([process.execPath,cli,'-P',p,'ctest',...args,'--json'],{...env,...extra});assert.equal(result.code,0,result.stdout+result.stderr);assert.equal(JSON.parse(result.stdout).status,'SUCCESS');
  const calls=(await readFile(log,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse).filter(call=>call.args.includes('-c'));assert(calls.length>0);assert(calls.every(call=>new RegExp('(?:^| )-j'+expected+'(?: |$)').test(call.flags)));
  const shapes=(await readFile(trace,'utf8')).trim().split('\n').map(JSON.parse).flatMap(record=>record.metrics?.['graph.runGraph.lastShape']?[record.metrics['graph.runGraph.lastShape']]:[]);assert(shapes.length>0);assert(shapes.every(shape=>shape.jobs===expected));
 }
 for(const jobs of ['0','-1','1.5','9007199254740992'])await jmake(p,['ctest','-j',jobs,'--json'],3);
 const help=await jmake(p,['ctest','--help']);assert.match(help.stdout,/-j, --jobs/);
});

test('private installed plugin exposes delayed list/plan for all five job families without builds or resources',async t=>{
 const p=await fixture(t,'list');await config(p,`f.native({id:'native',artifact:{target:'missing',role:'exe'}}),f.kernel({id:'kernel',tests:['missing.c'],kernelEnvironment:f.umlKernelEnvironment({kernel:{sourceDir:'not-started'},busybox:{sourceDir:'not-started'}})}),f.driver({id:'driver',drivers:[{name:'driver',sourceDir:'missing',output:'driver.ko'}],guest:{tests:['missing.c']},kernelEnvironment:f.umlKernelEnvironment({kernel:{sourceDir:'not-started'},busybox:{sourceDir:'not-started'}})}),f.mcu({id:'mcu',firmware:{kind:'existing',file:'not-opened',buildId:'expected'}}),f.system({id:'system',steps:[{program:'touch',args:['must-not-run']}]})`);await install(p);
 const result=await jmake(p,['ctest','--list','--json']);assert.deepEqual(JSON.parse(result.stdout).map(job=>job.id),['native','kernel','driver','mcu','system']);await jmake(p,['ctest','--plan','--json']);assert(!(await list(p)).includes('build'));assert(!(await list(p)).includes('hooks'));assert(!(await list(p)).includes('must-not-run'));assert((await readFile(p+'/.jmake/modules/node_modules/@wmem/jmake-ctest/package.json','utf8')).includes('"@wmem/jmake-ctest"'));
});

test('source Native uses full transient hooks, CTP Case filtering, GCOV, no-op receipts, and JSON/JUnit/HTML',async t=>{
 const p=await fixture(t,'native');await config(p,`f.native({id:'native',tests:['tests.c'],suites:['smoke'],coverage:{}})`);await install(p);const first=await jmake(p,['ctest','native','--include','smoke/*','--exclude','smoke/fails','--reporter','json','--reporter','junit','--reporter','html','--json']);const summary=JSON.parse(first.stdout),run=JSON.parse(await readFile(summary.resultPath,'utf8'));assert.equal(run.status,'SUCCESS');assert.equal(run.jobs[0].groups.flatMap(g=>g.cases).length,1);assert.equal(run.jobs[0].groups[0].cases[0].status,'PASS');assert.equal((await readFile(p+'/hooks','utf8')).trim(),'before\nafter');assert(await stat(path.join(summary.resultDir,'junit.xml')));assert(await stat(path.join(summary.resultDir,'report.html')));assert(run.jobs[0].artifacts.some(a=>a.kind==='coverage'));
 const receiptArtifact=run.jobs[0].artifacts.find(a=>a.kind==='build-receipt'),receipt=JSON.parse(await readFile(receiptArtifact.path,'utf8'));assert.equal(receipt.requestStatus,'success');assert.equal(receipt.lifecycle,'success');const primary=receipt.outputs.find(o=>o.role==='primary').path,previous=String((await stat(primary,{bigint:true})).mtimeNs);
 const second=await jmake(p,['ctest','native','--include','smoke/passes','--json']);assert.doesNotMatch(second.stderr,/'-c'/);assert.equal(String((await stat(primary,{bigint:true})).mtimeNs),previous);const run2=JSON.parse(await readFile(JSON.parse(second.stdout).resultPath,'utf8')),receipt2=JSON.parse(await readFile(run2.jobs[0].artifacts.find(a=>a.kind==='build-receipt').path,'utf8'));assert.notEqual(receipt2.requestId,receipt.requestId);assert.equal((await readFile(p+'/hooks','utf8')).trim().split('\n').length,4);
 const failed=await jmake(p,['ctest','native','--case','fails','--json'],1);assert.equal(JSON.parse(failed.stdout).status,'FAIL');
});

test('current artifact after failure, missing role never execute a historical ELF',async t=>{
 const p=await fixture(t,'boundary');const targets=`api.target('old',{outputs:['build/old/target'],artifacts:{exe:'build/old/target'},metadata:{ctest:{protocolBuildId:'expected'}},rules:[{outputs:['build/old/target'],command:['sh','-ec','printf "#!/bin/sh\\necho ran > marker\\nexit 0\\n" > build/old/target; chmod +x build/old/target']}],after:()=>{throw Error('after deliberate failure')}});`;
 await config(p,`f.native({id:'old',artifact:{target:'old',role:'exe'}})`,targets);await install(p);const result=await jmake(p,['ctest','old','--json'],2);assert.equal(JSON.parse(result.stdout).status,'ERROR');assert(!(await list(p)).includes('marker'));const report=JSON.parse(await readFile(JSON.parse(result.stdout).resultPath,'utf8'));assert.match(JSON.stringify(report),/after deliberate failure/);assert.equal(report.jobs[0].steps[1].status,'SKIPPED');
 await config(p,`f.native({id:'old',artifact:{target:'old',role:'missing'}})`,targets.replace(",after:()=>{throw Error('after deliberate failure')}",''));await jmake(p,['ctest','old','--json'],2);assert(!(await list(p)).includes('marker'));
});

test('CT4 simulated MCU preserves real firmware CTP outcomes, timeout, reconnect and repaired rerun',{timeout:60000},async t=>{
 const p=await fixture(t,'mcu');await copyFile(repo+'/test/fixtures/mcu/firmware_cases.c',p+'/firmware.c');
 const body=`f.mcuCTestJob({id:'mcu.model',firmware:{kind:'host-simulated',output:'build/firmware',sources:['firmware.c']},board:{kind:'simulated',maxReadSize:2,maxWriteSize:3},run:{runTimeoutMs:1000}})`;
 await config(p,body);await install(p);
 for(const [name,code,status]of [['pass_case',0,'PASS'],['fail_case',1,'FAIL'],['skip_case',0,'SKIP'],['error_case',2,'ERROR'],['hang_case',2,undefined],['pass_case',0,'PASS']]){
  const result=await jmake(p,['ctest','mcu.model','--case',name,'--run-timeout',name==='hang_case'?'50':'1000','--json'],code),summary=JSON.parse(result.stdout),run=JSON.parse(await readFile(summary.resultPath,'utf8'));
  if(status)assert.equal(run.jobs[0].groups[0].cases[0].status,status);
  assert(run.jobs[0].resources.every(r=>r.state==='closed'));const receipt=run.jobs[0].artifacts.find(a=>a.kind==='build-receipt');assert(receipt);assert.equal(JSON.parse(await readFile(receipt.path,'utf8')).requestStatus,'success');
 }
 await config(p,body.replace('maxReadSize:2,maxWriteSize:3','disconnectOnce:20').replace('run:{runTimeoutMs','reconnects:1,recoverTimeouts:true,run:{runTimeoutMs'));const retry=await jmake(p,['ctest','--case','pass_case','--json']);assert.equal(JSON.parse(retry.stdout).status,'SUCCESS');
});

test('CT5 custom Workflow preserves process readiness, imported results, failure collection and reverse cleanup',async t=>{
 const p=await fixture(t,'system');await copyFile(repo+'/test/fixtures/steps/external-json.js',p+'/external.mjs');await writeFile(p+'/server.mjs',`import fs from 'node:fs';fs.writeFileSync('ready',String(process.pid));setInterval(()=>{},1000);`);
 const body=`f.testJob({id:'system.workflow',scope: 'regression',workflow:[f.processStart({name:'server',program:process.execPath,args:['server.mjs'],ready:{kind:'file',path:'ready'}}),f.defineStep({kind:'observe',phase:'provision',execute:ctx=>{ctx.defer(()=>fs.appendFile(${JSON.stringify(p+'/cleanup')},'first\\n'),'first');ctx.defer(()=>fs.appendFile(${JSON.stringify(p+'/cleanup')},'second\\n'),'second');}}),f.externalTest({program:process.execPath,args:['external.mjs'],resultAdapter:'json'}),f.defineStep({kind:'failureEvidence',phase:'collect',runWhen:'always',execute:ctx=>ctx.output('stderr','collected\\n')})]})`;
 await config(p,body);await install(p);const result=await jmake(p,['ctest','--json'],1),summary=JSON.parse(result.stdout),run=JSON.parse(await readFile(summary.resultPath,'utf8'));assert.equal(run.jobs[0].groups[0].cases.length,2);assert(run.jobs[0].resources.every(r=>r.state==='closed'));assert.equal(run.jobs[0].steps.find(s=>s.kind==='failureEvidence').status,'SUCCESS');assert.equal((await readFile(p+'/cleanup','utf8')).trim(),'second\nfirst');const pid=Number(await readFile(p+'/ready','utf8'));assert.throws(()=>process.kill(pid,0));
});

test('Core cancellation runs workflow cleanup, returns 130 and permits another command',{timeout:15000},async t=>{
 const p=await fixture(t,'cancel');await config(p,`f.testJob({id:'cancel',scope: 'regression',policy:{resultMode:'steps'},workflow:[f.defineStep({kind:'wait',phase:'run',execute:async ctx=>{ctx.defer(()=>fs.writeFile(${JSON.stringify(p+'/closed')},'closed'),'close');await fs.writeFile(${JSON.stringify(p+'/started')},'started');await new Promise(resolve=>ctx.signal.addEventListener('abort',resolve,{once:true}));ctx.signal.throwIfAborted();}})]})`);await install(p);
 const child=spawn(process.execPath,[cli,'-P',p,'ctest','--json'],{cwd:repo,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',v=>stdout+=v);child.stderr.on('data',v=>stderr+=v);const ended=new Promise(resolve=>child.on('close',resolve));
 for(let i=0;i<400;i++){if((await list(p)).includes('started'))break;await new Promise(resolve=>setTimeout(resolve,10));}assert((await list(p)).includes('started'));child.kill('SIGINT');assert.equal(await ended,130,stdout+stderr);assert.equal(await readFile(p+'/closed','utf8'),'closed');const summary=JSON.parse(stdout);assert.equal(summary.exitCode??130,130);await jmake(p,['ctest','--list','--json']);
});

test('static Native Target shares one current request across jobs, restores missing output and blocks stale failure',{timeout:30000},async t=>{
 const p=await fixture(t,'static');await config(p,`f.native({id:'one',artifact:{target:'tests',role:'executable'},run:{case:['passes']}}),f.native({id:'two',artifact:{target:'tests',role:'executable'},run:{case:['passes']}})`,`const {nativeTarget}=await api.use('@wmem/jmake-ctest');api.target('tests',{...nativeTarget({tests:['tests.c'],suites:['smoke']}),after:()=>fs.appendFile(${JSON.stringify(p+'/target-after')},'after\\n')});`);await install(p);
 const first=await jmake(p,['ctest','--json']),summary=JSON.parse(first.stdout),run=JSON.parse(await readFile(summary.resultPath,'utf8'));assert.equal(run.jobs.length,2);const artifacts=run.jobs.map(job=>job.artifacts.find(a=>a.kind==='build-artifact'));assert.equal(artifacts[0].metadata.receipt.requestId,artifacts[1].metadata.receipt.requestId);assert.equal((await readFile(p+'/target-after','utf8')).trim(),'after');const binary=artifacts[0].path,previous=(await stat(binary)).mtimeMs;
 await jmake(p,['ctest','one','--json']);assert.equal((await stat(binary)).mtimeMs,previous);await rm(binary);await jmake(p,['ctest','one','--json']);assert((await stat(binary)).size>1000);
 await writeFile(p+'/tests.c',(await readFile(p+'/tests.c','utf8'))+'\n#error CURRENT_COMPILATION_MUST_FAIL\n');const failure=await jmake(p,['ctest','one','--json'],2),failed=JSON.parse(await readFile(JSON.parse(failure.stdout).resultPath,'utf8'));assert.equal(failed.jobs[0].groups.length,0);assert.equal(failed.jobs[0].steps[1].status,'SKIPPED');assert.match(failure.stderr,/CURRENT_COMPILATION_MUST_FAIL/);
});

test('2000-job discovery performs no build, supports filters and rejects empty selection',async t=>{
 const p=await fixture(t,'scale');await writeFile(p+'/jmake.js',`export const install={modules:{'@wmem/jmake-ctest':${JSON.stringify(archive)}}};export const ctest={jobs:f=>Array.from({length:2000},(_,i)=>f.native({id:'unit.scale.'+String(i).padStart(5,'0'),artifact:{target:'missing'},tags:['scale',i%2?'odd':'even']}))};export default()=>{};`);await install(p);const result=await jmake(p,['ctest','--list','--tags','even','--json']);assert.equal(JSON.parse(result.stdout).length,1000);assert(!(await list(p)).includes('build'));await jmake(p,['ctest','--list','--tags','absent','--json'],4);
});

test('MCU runtime Rule fragment cross-compiles original CTP runtime with the application entry and stable identity',{timeout:30000},async t=>{
 const p=await fixture(t,'arm');await writeFile(p+'/app.c',`#include <cautest/mcu.h>
#include "cautest_config.h"
extern const struct cautest_registry cautest_mcu_registry;
CAUTEST_CASE(check){(void)suite_fixture;(void)case_fixture;(void)cautest_parameter;CAUTEST_EXPECT_EQ_INT(1,1);}
CAUTEST_SUITE(sample,CAUTEST_CASE_ENTRY(check));
static struct cautest_mcu runtime;static CAUTEST_WORKSPACE(workspace,CAUTEST_MCU_WORKSPACE_SIZE);
static long receive(void*c,unsigned char*d,unsigned long n){(void)c;(void)d;(void)n;return 0;}
static int send(void*c,const unsigned char*d,unsigned long n){(void)c;(void)d;(void)n;return 0;}
int main(void){static const struct cautest_mcu_config config={.protocol={.registry=&cautest_mcu_registry,.build_id=CAUTEST_MCU_BUILD_ID,.boot_id="boot",.workspace=CAUTEST_WORKSPACE_INIT(workspace),.write=send},.read=receive};return cautest_mcu_init(&runtime,&config);}
`);
 await config(p,'',`const {mcuRuntime}=await api.use('@wmem/jmake-ctest');const {binary,gcc}=await api.use('@jmake/c');api.target('firmware',{resolve:async ctx=>{const rt=await mcuRuntime(ctx,{suites:['sample']});const result=await binary({toolchain:gcc({prefix:'arm-none-eabi-'}),files:['app.c',...rt.sources],includes:rt.includes,headers:rt.headers,cflags:['-mcpu=cortex-m4','-mthumb','-ffreestanding','-fno-builtin','-Wall','-Wextra','-Werror'],ldflags:['-mcpu=cortex-m4','-mthumb','-nostdlib','-Wl,-e,main'],links:['gcc']}).resolve(ctx);return {...result,rules:[...rt.rules,...result.rules],artifacts:{...result.artifacts,...rt.artifacts},metadata:{...result.metadata,ctest:rt.metadata}};}});`);await install(p);
 const result=await jmake(p,['build','firmware','-j2','--json']),built=JSON.parse(result.stdout),instance=built.instances.find(i=>i.name==='firmware');assert.equal(instance.files,'success');const elf=await readFile(instance.artifacts.executable);assert.equal(elf.readUInt16LE(18),40);const identity=JSON.parse(await readFile(instance.artifacts['ctest-info'],'utf8'));assert.match(identity.protocolBuildId,/^[a-f0-9]{24}$/);const first=(await stat(instance.artifacts.executable)).mtimeMs;
 await jmake(p,['build','firmware','-j2','--json']);assert.equal((await stat(instance.artifacts.executable)).mtimeMs,first);assert.deepEqual(JSON.parse(await readFile(instance.artifacts['ctest-info'],'utf8')),identity);const nm=await exec(['arm-none-eabi-nm',instance.artifacts.executable]);assert.equal(nm.code,0);assert.match(nm.stdout,/ T main/);assert.doesNotMatch(nm.stdout,/cautest_posix_target|cautest_generated_registry/);assert(!(await readdir(path.dirname(instance.artifacts['ctest-info']))).includes('entry.c'));
});

test('two explicit target Profiles keep identities and outputs separate in the same batch',{timeout:30000},async t=>{
 const p=await fixture(t,'profiles');await config(p,`f.native({id:'debug',artifact:{target:'tests:debug',role:'executable'},run:{case:['passes']}}),f.native({id:'release',artifact:{target:'tests',profile:'release',role:'executable'},run:{case:['passes']}})`,`const {nativeTarget}=await api.use('@wmem/jmake-ctest');api.target('tests',{profiles:{debug:{},release:{}},resolve:ctx=>nativeTarget({tests:['tests.c'],suites:['smoke'],build:{compiler:ctx.profile==='debug'?'gcc':'clang',cflags:[ctx.profile==='debug'?'-O0':'-O2']}}).resolve(ctx)});`);await install(p);const result=await jmake(p,['ctest','--json']),run=JSON.parse(await readFile(JSON.parse(result.stdout).resultPath,'utf8'));const artifacts=run.jobs.map(job=>job.artifacts.find(a=>a.kind==='build-artifact'));assert.notEqual(artifacts[0].path,artifacts[1].path);assert.equal(artifacts[0].metadata.receipt.profile,'debug');assert.equal(artifacts[1].metadata.receipt.profile,'release');assert.notEqual(artifacts[0].metadata.receipt.requestId,artifacts[1].metadata.receipt.requestId);assert.notEqual(artifacts[0].buildId,artifacts[1].buildId);
});

test('a persisted receipt with success-looking fields cannot bypass the current request signer',async t=>{
 const p=await fixture(t,'forged');const receipt={schemaVersion:2,kind:'cautest.artifact-receipt',target:'old',context:{projectRoot:p,buildDir:p+'/build',plat:'linux',arch:'x86_64',mode:'base'},requestId:'historical',instanceKey:'old:',requestStatus:'success',files:'success',lifecycle:'success',protocolBuildId:'old',outputs:[{role:'primary',path:p+'/old',size:8}]};await writeFile(p+'/old','oldbytes');await config(p,`f.nativeArtifactJob({id:'forged',artifact:{target:'old'},provider:{async build(){return ${JSON.stringify(receipt)};}}})`);await install(p);const result=await jmake(p,['ctest','--json'],2),run=JSON.parse(await readFile(JSON.parse(result.stdout).resultPath,'utf8'));assert.equal(run.jobs[0].groups.length,0);assert.equal(run.jobs[0].steps[1].status,'SKIPPED');assert.match(JSON.stringify(run),/current complete request/);
});

test('direct process diagnostic also requires a current full target request and retains failure reports',async t=>{
 const p=await fixture(t,'direct');const targets=`const {nativeTarget}=await api.use('@wmem/jmake-ctest');api.target('tests',nativeTarget({tests:['tests.c'],suites:['smoke']}));`;await config(p,'',targets);await install(p);const first=await jmake(p,['ctest','session','process','--target','tests','--case','passes','--json']),run=JSON.parse(await readFile(JSON.parse(first.stdout).resultPath,'utf8'));assert.equal(run.jobs[0].groups[0].cases[0].status,'PASS');assert(run.jobs[0].artifacts.find(a=>a.kind==='build-artifact').metadata.receipt.requestId);
 await config(p,'',targets.replace("nativeTarget({tests:['tests.c'],suites:['smoke']})","{...nativeTarget({tests:['tests.c'],suites:['smoke']}),after:()=>{throw Error('direct after failure')}}"));const failure=await jmake(p,['ctest','session','process','--target','tests','--json'],2),failed=JSON.parse(await readFile(JSON.parse(failure.stdout).resultPath,'utf8'));assert.equal(failed.jobs[0].groups.length,0);assert.equal(failed.jobs[0].steps[1].status,'SKIPPED');assert.match(JSON.stringify(failed),/direct after failure/);
});

test('composed source build keeps arbitrary Workflow state and callbacks in the parent process',async t=>{
 const p=await fixture(t,'state');await config(p,`(()=>{const source=f.nativeCTestJob({id:'source',tests:['tests.c'],suites:['smoke'],run:{case:['passes']}});const circular={value:42};circular.self=circular;const callback=()=>42;return f.testJob({...source,id:'composed',workflow:[f.defineStep({kind:'state',phase:'prepare',execute:ctx=>{ctx.state.set('custom-cycle',circular);ctx.state.set('custom-callback',callback);ctx.state.set('custom-bigint',42n);}}),...source.workflow,f.defineStep({kind:'check',phase:'collect',runWhen:'always',execute:ctx=>{if(ctx.state.get('custom-cycle')!==circular||ctx.state.get('custom-callback')!==callback||ctx.state.get('custom-bigint')!==42n)throw Error('Workflow state was changed');}})]});})()`);await install(p);assert.equal(JSON.parse((await jmake(p,['ctest','--json'])).stdout).status,'SUCCESS');
});

test('standard Runtime cannot use a historical ELF seeded by an unconfirmed custom build Step',async t=>{
 const p=await fixture(t,'unconfirmed');await writeFile(p+'/old',`#!/bin/sh\necho ran > ${p}/marker\n`,{mode:0o755});await config(p,`(()=>{const source=f.nativeCTestJob({id:'source',tests:['tests.c'],suites:['smoke']});const name=source.workflow[0].name;return f.testJob({...source,workflow:[f.defineStep({kind:'seed',phase:'build',execute:ctx=>ctx.state.set('native:'+name,{path:${JSON.stringify(p+'/old')},buildId:'old',sources:[],objectDir:${JSON.stringify(p)},coverage:false})}),...source.workflow.slice(1)]});})()`);await install(p);const result=await jmake(p,['ctest','--json'],2),run=JSON.parse(await readFile(JSON.parse(result.stdout).resultPath,'utf8'));assert.equal(run.jobs[0].groups.length,0);assert.match(JSON.stringify(run),/current complete request confirmation/);assert(!(await list(p)).includes('marker'));
});

test('default Profile selection remains exact when another instance of the same target is a dependency',async t=>{
 const p=await fixture(t,'default-profile');await config(p,`f.native({id:'default',artifact:{target:'tests',role:'executable'},run:{case:['passes']}})`,`const {nativeTarget}=await api.use('@wmem/jmake-ctest');api.target('tests',{defaultProfile:'debug',profiles:{debug:{},release:{}},dependencies:ctx=>ctx.profile==='debug'?['tests:release']:[],resolve:ctx=>nativeTarget({tests:['tests.c'],suites:['smoke'],build:{cflags:[ctx.profile==='debug'?'-O0':'-O2']}}).resolve(ctx)});`);await install(p);const result=await jmake(p,['ctest','--json']),run=JSON.parse(await readFile(JSON.parse(result.stdout).resultPath,'utf8')),receipt=run.jobs[0].artifacts.find(a=>a.kind==='build-artifact').metadata.receipt;assert.equal(receipt.profile,'debug');assert.equal(receipt.instanceKey,'tests:debug');
});

test('Project afterBuild root cause survives bridge/provider wrapping in reports and console',async t=>{
 for(const artifact of [false,true]){const p=await fixture(t,'after-cause');const target=`const {nativeTarget}=await api.use('@wmem/jmake-ctest');api.target('tests',nativeTarget({tests:['tests.c'],suites:['smoke']}));`;await config(p,artifact?`f.native({id:'unit',artifact:{target:'tests',role:'executable'}})`:`f.native({id:'unit',tests:['tests.c'],suites:['smoke']})`,artifact?target:'');await writeFile(p+'/jmake.js',(await readFile(p+'/jmake.js','utf8')).replace(/export const afterBuild=[^\n]+;/,`export const afterBuild=()=>{throw Error('PROJECT_AFTER_BUILD_ROOT_CAUSE');};`));await install(p);const result=await jmake(p,['ctest','--json'],2),run=JSON.parse(await readFile(JSON.parse(result.stdout).resultPath,'utf8'));assert.equal(run.jobs[0].groups.length,0);assert.equal(run.jobs[0].steps[1].status,'SKIPPED');assert.match(JSON.stringify(run),/PROJECT_AFTER_BUILD_ROOT_CAUSE/);assert.match(result.stderr,/PROJECT_AFTER_BUILD_ROOT_CAUSE/);}
});

test('a real CTP catalog with no explicitly selected Case returns 4 while protocol startup errors return 2',async t=>{
 const p=await fixture(t,'empty-cases');await config(p,`f.native({id:'unit',tests:['tests.c'],suites:['smoke']})`);await install(p);const empty=await jmake(p,['ctest','--case','nothing-matches','--json'],4),run=JSON.parse(await readFile(JSON.parse(empty.stdout).resultPath,'utf8'));assert.equal(run.jobs[0].groups.length,0);assert.match(JSON.stringify(run),/selection_error/);assert(run.jobs[0].artifacts.some(a=>a.kind==='build-receipt'));
 await writeFile(p+'/tests.c',(await readFile(p+'/tests.c','utf8'))+'\n#error actual_build_failure\n');await jmake(p,['ctest','--case','nothing-matches','--json'],2);
});

test('generic workflow consumes a confirmed non-CTP artifact role through the bound provider',async t=>{
 const p=await fixture(t,'generic-artifact');await config(p,`f.testJob({id:'consume',scope: 'regression',policy:{resultMode:'steps'},workflow:[f.artifactBuildStep({name:'app',ref:{target:'app'},protocolRequired:false}),f.defineStep({kind:'inspect',phase:'run',execute:async ctx=>{const artifact=f.getArtifact(ctx,'app');if(await fs.readFile(artifact.path,'utf8')!=='current'||!artifact.receipt.requestId||artifact.buildId)throw Error('non-CTP role mismatch');}})]})`,`api.target('app',{outputs:['build/app/data'],artifacts:{primary:'build/app/data'},rules:[{outputs:['build/app/data'],command:['sh','-ec','printf current > build/app/data']}]});`);await install(p);const result=await jmake(p,['ctest','--json']);assert.equal(JSON.parse(result.stdout).status,'SUCCESS');
});

test('安装后的分类筛选保留环境保护，重复单值参数拒绝且查询不触发构建',async t=>{
 const p=await fixture(t,'classification');
 await config(p,`f.system({id:'common',scope:'smoke',tags:['aaa','ccc'],steps:[{program:'touch',args:['MUST_NOT_RUN']}]}),f.system({id:'host',tags:['bbb','ccc'],environment:'host',steps:[{program:'touch',args:['MUST_NOT_RUN_HOST']}]}),f.system({id:'board',scope:'release',environment:'board',steps:[{program:'touch',args:['MUST_NOT_RUN_BOARD']}]})`);
 const initial=await readFile(p+'/jmake.js','utf8');await writeFile(p+'/jmake.js',initial.replace('ctest={jobs:',"ctest={selection:{defaultEnvironment:'host'},jobs:"));await install(p);
 for(const [flag,first,second] of [['--scope','smoke','full'],['--env','host','board']])assert.match((await jmake(p,['ctest','--list',flag,first,flag,second,'--json'],3)).stderr,/只能指定一次/);
 for(const flag of ['--level','--tag','--collection','--environment'])await jmake(p,['ctest','--list',flag,'old','--json'],3);
 const selected=JSON.parse((await jmake(p,['ctest','--list','--tags','aaa|bbb','--tags','ccc','--json'])).stdout);assert.deepEqual(selected.map(job=>job.id),['common','host']);
 await jmake(p,['ctest','board','--list','--json'],4);
 assert.equal(JSON.parse((await jmake(p,['ctest','board','--list','--env','board','--json'])).stdout)[0].scope,'release');
 await assert.rejects(stat(p+'/MUST_NOT_RUN'));await assert.rejects(stat(p+'/hooks'));await assert.rejects(stat(p+'/build'));
});

test('真实 TTY 的 Core 编译日志不覆盖进度，verbose 显示且结果日志完整',{timeout:30000},async t=>{
 const p=await fixture(t,'progress-output');await writeFile(p+'/tests.c',(await readFile(p+'/tests.c','utf8'))+'\n#pragma message("COMPILE_PROGRESS_MARKER")\n');
 await config(p,`f.native({id:'first',tests:['tests.c'],suites:['smoke'],run:{case:['passes']}}),f.native({id:'second',tests:['tests.c'],suites:['smoke'],run:{case:['passes']}})`);
 await writeFile(p+'/jmake.js',(await readFile(p+'/jmake.js','utf8')).replace("export const beforeBuild=ctx=>fs.appendFile(ctx.paths.projectDir+'/hooks','before\\n');",`export const beforeBuild=async ctx=>{ctx.log('HOOK_PROGRESS_MARKER');await ctx.exec(process.execPath,['-e',"process.stdout.write('EXEC_PROGRESS_MARKER')"])};`));
 await install(p);
 const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
 const tty=async flags=>exec(['script','-q','-e','-c',[process.execPath,cli,'-P',p,'ctest',...flags].map(quote).join(' '),'/dev/null']);
 const normal=await tty([]);assert.equal(normal.code,0,normal.stdout+normal.stderr);assert.match(normal.stdout,/\u001b\[2K/);assert.match(normal.stdout,/构建中/);assert.match(normal.stdout,/first/);assert.match(normal.stdout,/second/);assert.doesNotMatch(normal.stdout,/COMPILE_PROGRESS_MARKER|HOOK_PROGRESS_MARKER|EXEC_PROGRESS_MARKER/);
 const runs=p+'/build/.ctest/results',run=JSON.parse(await readFile(path.join(runs,(await readdir(runs)).sort().at(-1),'result.json'),'utf8'));
 for(const job of run.jobs){const log=job.artifacts.find(a=>a.kind==='log'&&a.name.startsWith('core-build-'));assert(log,job.id);const text=await readFile(log.path,'utf8');for(const marker of ['COMPILE_PROGRESS_MARKER','HOOK_PROGRESS_MARKER','EXEC_PROGRESS_MARKER'])assert(text.includes(marker),text);}
 const verbose=await tty(['first','--verbose']);assert.equal(verbose.code,0,verbose.stdout+verbose.stderr);assert.match(verbose.stdout,/HOOK_PROGRESS_MARKER/);assert.match(verbose.stdout,/EXEC_PROGRESS_MARKER/);assert.match(verbose.stdout,/\u001b\[2K/);
 const json=await jmake(p,['ctest','first','--json']);assert.equal(JSON.parse(json.stdout).status,'SUCCESS');assert.doesNotMatch(json.stderr,/HOOK_PROGRESS_MARKER|EXEC_PROGRESS_MARKER/);
 await writeFile(p+'/tests.c',(await readFile(p+'/tests.c','utf8'))+'\n#error CORE_LOG_FAILURE_MARKER\n');const failed=await tty(['first']);assert.equal(failed.code,2,failed.stdout+failed.stderr);assert.match(failed.stdout,/CORE_LOG_FAILURE_MARKER/);assert.match(failed.stdout,/完整构建日志/);
});
