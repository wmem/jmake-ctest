import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, mkdir, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {testConfig, testJob, defineStep, executeRun, nativeCTestJob, linuxMachineEnvironment, linuxProcess} from '../dist/config/index.js';
import {prepareJobs} from '../dist/runtime/prepare-jobs.js';
import {runCli} from '../dist/runtime/cli.js';
import {planConfig} from '../dist/config/plan.js';
import {calculateConfigHash} from '../dist/config/hash.js';
import {runCommand} from '../dist/runtime/process.js';

const deferred = () => {let resolve; const promise = new Promise(done => {resolve = done;}); return {promise, resolve};};
const step = (kind, phase, execute) => defineStep({kind, phase, execute});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'ctest-prepare-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const old = process.env.JMAKE_CTEST_PREPARE_JOBS; delete process.env.JMAKE_CTEST_PREPARE_JOBS;
  t.after(() => {if (old === undefined) delete process.env.JMAKE_CTEST_PREPARE_JOBS; else process.env.JMAKE_CTEST_PREPARE_JOBS = old;});
  return root;
}
const generic = (id, workflow, common = {}) => testJob({id, prepareThrough: 'build', policy: {resultMode: 'steps'}, ...common, workflow});

test('不同 Job 准备受限并发，同一 Job 串行，已准备等待不占名额，执行与清理顺序不变', {timeout:5000}, async t => {
  const root = await fixture(t), gates = Array.from({length:4}, deferred), started = gates.map(deferred), trace = [];
  let active = 0, maximum = 0;
  const jobs = gates.map((gate, index) => generic('job.'+index, [
    step('generate', 'prepare', async ctx => {active++; maximum = Math.max(maximum, active); started[index].resolve(); ctx.defer(() => trace.push('cleanup:'+index)); await gate.promise; ctx.state.set('generated', index); active--;}),
    step('compile', 'build', ctx => {assert.equal(ctx.state.get('generated'), index); trace.push('build:'+index); ctx.artifacts.publish({kind:'binary',name:'app',path:root+'/'+index});}),
    step('run', 'run', ctx => {assert.equal(ctx.artifacts.get('binary','app').path, root+'/'+index); trace.push('run:'+index);}),
  ]));
  const running = executeRun(testConfig({jobs}), {configDir:root, prepareJobs:2});
  await Promise.all(started.slice(0,2).map(item=>item.promise)); assert.equal(active,2);
  gates[1].resolve(); await started[2].promise;
  gates[2].resolve(); await started[3].promise; gates[3].resolve();
  assert(!trace.some(value=>value.startsWith('run:'))); gates[0].resolve();
  const result = await running;
  assert.equal(maximum,2); assert.equal(result.status,'SUCCESS'); assert.deepEqual(result.jobs.map(item=>item.jobId),jobs.map(item=>item.id));
  assert.deepEqual(trace.filter(value=>!value.startsWith('build:')),['run:0','cleanup:0','run:1','cleanup:1','run:2','cleanup:2','run:3','cleanup:3']);
});

test('prepareThrough 的范围不越界，未声明的 Job 阻止后续提前执行', {timeout:5000}, async t => {
  const root = await fixture(t), a = deferred(), aRun = deferred(), barrier = deferred(), barrierRun = deferred(), bPrepared = deferred(), trace = [];
  const jobs = [generic('a',[step('build','build',()=>{}),step('run','run',async()=>{aRun.resolve();await a.promise;})]),
    generic('b',[step('prepare','prepare',()=>bPrepared.resolve()),step('build','build',()=>trace.push('b.build')),step('run','run',()=>trace.push('b.run'))],{prepareThrough:'prepare'}),
    generic('barrier',[step('run','run',async()=>{barrierRun.resolve();await barrier.promise;})],{prepareThrough:undefined}),
    generic('after',[step('build','build',()=>trace.push('after.build')),step('run','run',()=>trace.push('after.run'))])];
  const running = executeRun(testConfig({jobs}),{configDir:root});
  await Promise.all([aRun.promise,bPrepared.promise]); assert.deepEqual(trace,[]); a.resolve(); await barrierRun.promise;
  assert.deepEqual(trace,['b.build','b.run']); barrier.resolve(); assert.equal((await running).status,'SUCCESS');
  assert.deepEqual(trace,['b.build','b.run','after.build','after.run']);
});

test('failFast 中止正在准备和已准备的 Job，保留 Collect/Cleanup 且不会制造基础设施错误', {timeout:5000}, async t => {
  const root = await fixture(t), building = deferred(), trace=[];
  const jobs=[generic('fails',[step('build','build',()=>{}),step('run','run',async()=>{await building.promise;return {outcome:'FAIL'};})]),
    generic('building',[step('build','build',async ctx=>{ctx.defer(()=>trace.push('cleanup'));building.resolve();await new Promise(resolve=>ctx.signal.addEventListener('abort',resolve,{once:true}));ctx.signal.throwIfAborted();}),step('run','run',()=>trace.push('must-not-run')),defineStep({kind:'collect',phase:'collect',runWhen:'always',execute:()=>trace.push('collect')})]),
    generic('ready',[step('build','build',ctx=>ctx.defer(()=>trace.push('ready-cleanup'))),step('run','run',()=>trace.push('must-not-run'))],{policy:{resultMode:'cases'}}),
    generic('barrier',[step('run','run',()=>trace.push('must-not-start'))],{prepareThrough:undefined})];
  const durations=[];const result=await executeRun(testConfig({jobs}),{configDir:root,failFast:true,onStep:event=>{if(event.type==='END')durations.push(event.durationMs);}});
  assert.equal(result.status,'FAIL');assert.deepEqual(result.jobs.map(job=>job.status),['FAIL','SKIP','SKIP']);
  assert(durations.every(Number.isFinite));
  assert(result.jobs.slice(1).every(job=>job.preparationOnly));assert.deepEqual(trace,['collect','cleanup','ready-cleanup']);
});

test('后续准备失败不阻止前序测试，清理失败也不被 failFast 的跳过状态吞掉', {timeout:5000}, async t=>{
  const root=await fixture(t), prepared=deferred(),trace=[];
  const jobs=[generic('first',[step('build','build',()=>{}),step('run','run',async()=>{await prepared.promise;trace.push('first');return {outcome:'FAIL'};})]),
    generic('broken',[step('build','build',ctx=>{ctx.defer(()=>{throw Error('cleanup evidence');});prepared.resolve();throw Error('compile evidence');}),step('run','run',()=>trace.push('must-not-run'))])];
  const result=await executeRun(testConfig({jobs}),{configDir:root,failFast:true});
  assert.equal(result.status,'ERROR');assert.deepEqual(trace,['first']);assert.match(JSON.stringify(result.jobs[1].errors),/compile evidence/);assert.match(JSON.stringify(result.jobs[1].cleanup),/cleanup evidence/);
});

test('准备完成后的调度等待不消耗 Job 执行超时', {timeout:5000}, async t=>{
  const root=await fixture(t),ready=deferred();
  const jobs=[generic('slow',[step('build','build',()=>{}),step('run','run',async()=>{await ready.promise;await wait(200);})]),
    generic('waiting',[step('build','build',()=>ready.resolve()),step('run','run',()=>{})],{timeoutMs:100})];
  const result=await executeRun(testConfig({jobs}),{configDir:root});assert.equal(result.status,'SUCCESS',JSON.stringify(result));assert(result.jobs[1].durationMs>150);
});

test('准备步骤超时后先等待 Executor 停止，再释放准备名额并清理', {timeout:5000}, async t=>{
  const root=await fixture(t);let writing=false;
  const first=generic('timeout',[defineStep({kind:'compile',phase:'build',timeoutMs:20,async execute(ctx){writing=true;ctx.defer(()=>assert.equal(writing,false));await new Promise(resolve=>ctx.signal.addEventListener('abort',()=>setTimeout(resolve,40),{once:true}));writing=false;ctx.signal.throwIfAborted();}})]);
  const next=generic('next',[step('build','build',()=>assert.equal(writing,false)),step('run','run',()=>{})]);
  const result=await executeRun(testConfig({jobs:[first,next]}),{configDir:root,prepareJobs:1});assert.deepEqual(result.jobs.map(job=>job.status),['ERROR','SUCCESS']);assert(result.jobs.every(job=>job.cleanup.every(item=>item.status==='SUCCESS')));
});

test('取消 Run 等待编译进程退出，再执行清理和 Run Collector', {timeout:5000}, async t=>{
  const root=await fixture(t),controller=new AbortController(),started=deferred();let pid,cleaned=false,collected=false;
  const job=generic('compile',[step('build','build',async ctx=>{
    ctx.defer(()=>{assert.throws(()=>process.kill(pid,0));cleaned=true;});
    const command=runCommand({program:process.execPath,args:['-e',"require('fs').writeFileSync('pid',String(process.pid));process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],cwd:root,signal:ctx.signal});
    while(!pid){try{pid=Number(await readFile(root+'/pid','utf8'));}catch{await wait(5);}}started.resolve();await command;
  }),step('run','run',()=>assert.fail('取消后不运行测试'))]);
  const {runCollector}=await import('../dist/config/index.js');
  const running=executeRun(testConfig({jobs:[job],collectors:[runCollector({id:'evidence',collect(){assert(cleaned);collected=true;}})]}),{configDir:root,signal:controller.signal});
  await started.promise;controller.abort(Error('user cancel'));const result=await running;assert.equal(result.status,'ERROR');assert(cleaned&&collected);
});

test('准备并发数优先级为请求、进程、工程 .env、默认配置、3，非法值不回退',async t=>{
  const root=await fixture(t);assert.equal(await prepareJobs(root),3);assert.equal(await prepareJobs(root,undefined,7),7);
  await writeFile(root+'/.env','JMAKE_CTEST_PREPARE_JOBS=4\n');assert.equal(await prepareJobs(root,undefined,7),4);
  process.env.JMAKE_CTEST_PREPARE_JOBS='2';assert.equal(await prepareJobs(root),2);assert.equal(await prepareJobs(root,1),1);
  for(const value of ['', '0','-1','1.5','abc','9007199254740992']){process.env.JMAKE_CTEST_PREPARE_JOBS=value;await assert.rejects(prepareJobs(root),{code:'config_error'});}
  assert.equal(await prepareJobs(root,2),2);delete process.env.JMAKE_CTEST_PREPARE_JOBS;
  await writeFile(root+'/.env','JMAKE_CTEST_PREPARE_JOBS=invalid\n');await assert.rejects(prepareJobs(root),/\.env.*JMAKE_CTEST_PREPARE_JOBS/);
  await rm(root+'/.env');await mkdir(root+'/.env');assert.equal(await prepareJobs(root,2),2);await assert.rejects(prepareJobs(root),/无法读取/);
});

test('Schema、标准工厂与查询保留准备范围，非法范围和并发数拒绝',async t=>{
  const root=await fixture(t),machine=linuxMachineEnvironment({connection:{type:'local'}});
  const jobs=[nativeCTestJob({id:'native',tests:['missing.c'],prepareThrough:'build'}),linuxProcess({id:'machine',machine,program:{file:'/bin/true'},prepareThrough:'prepare'})];
  const config=testConfig({jobs,defaults:{prepareJobs:5}});assert.equal(config.defaults.prepareJobs,5);assert.deepEqual(planConfig(config).map(job=>job.prepareThrough),['build','prepare']);
  const original=generic('same',[step('run','run',()=>{})],{prepareThrough:undefined}),early=generic('same',[step('run','run',()=>{})]);
  assert.notEqual((await calculateConfigHash(testConfig({jobs:[original]}),root+'/jmake.js')).hash,(await calculateConfigHash(testConfig({jobs:[early]}),root+'/jmake.js')).hash);
  for(const prepareThrough of ['run','collect',true,[],null])assert.throws(()=>generic('invalid',[],{prepareThrough}),/prepareThrough/);
  for(const prepareJobs of [0,-1,1.5,Infinity,'2',null])assert.throws(()=>testConfig({jobs:[],defaults:{prepareJobs}}),/prepareJobs/);
});

test('CLI 接受 -p、-pN、--prepare-jobs 和等号形式，查询不执行准备',async t=>{
  const root=await fixture(t),config=testConfig({jobs:[generic('lazy',[step('build','build',()=>assert.fail('查询不能准备'))])]});
  const loadedConfig={config,dir:root,path:root+'/jmake.js',hash:'fixture',sources:[]};
  for(const args of [['-p','2'],['-p2'],['--prepare-jobs','2'],['--prepare-jobs=2']]){
    let stdout='';const code=await runCli(['plan',...args,'--json'],{stdout:{write(v){stdout+=v;}},stderr:{write(){}}},{loadedConfig});assert.equal(code,0);assert.equal(JSON.parse(stdout)[0].prepareThrough,'build');
  }
  for(const args of [['-p'],['-p0'],['--prepare-jobs=-1'],['-p','1.5'],['-p9007199254740992']])assert.equal(await runCli(['plan',...args],{stdout:{write(){}},stderr:{write(){}}},{loadedConfig}),3);
});
