import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {linuxMachineEnvironment,linuxProcess,linuxKernel} from '../dist/index.js';

const repo=path.resolve(import.meta.dirname,'..'),core=process.env.JMAKE_ROOT??path.resolve(repo,'../jmake'),cli=path.join(core,'bin/jmake.mjs'),plugin=path.join(repo,'dist/index.js');
const source=`#include <cautest/cautest.h>
#include <unistd.h>
CAUTEST_CASE(ok) { CAUTEST_EXPECT_EQ_INT(4,2+2); }
CAUTEST_CASE(bad) { CAUTEST_EXPECT_EQ_INT(5,2+2); }
CAUTEST_CASE(slow) { sleep(30); }
CAUTEST_SUITE(sample,CAUTEST_CASE_ENTRY(ok),CAUTEST_CASE_ENTRY(bad),CAUTEST_CASE_ENTRY(slow));
`;
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'jmake-linux-machine-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const put=async(name,text)=>{await fs.mkdir(path.dirname(path.join(root,name)),{recursive:true});await fs.writeFile(path.join(root,name),text);};
  await put('package.json','{"type":"module"}');await put('sample.c',source);
  const run=async(args,onOutput)=>await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,'-P',root,...args],{stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
    const timer=setTimeout(()=>child.kill('SIGKILL'),60000);
    child.stdout.on('data',chunk=>stdout+=chunk);child.stderr.on('data',chunk=>{stderr+=chunk;onOutput?.(String(chunk),child);});child.on('error',reject);child.on('close',code=>{clearTimeout(timer);resolve({code,stdout,stderr});});
  });
  const config=async(jobs,environment="{connection:{type:'local'}}",targets='')=>await put('jmake.js',`export default async api=>{const p=await api.use(${JSON.stringify(plugin)});api.task('ctest',p.commands.ctest);${targets}};export const ctest={jobs:f=>{const machine=f.linuxMachineEnvironment(${environment});return [${jobs}];}};`);
  const report=async(args,code=0,onOutput)=>{const result=await run(['ctest',...args,'--json'],onOutput);assert.equal(result.code,code,result.stdout+result.stderr);const summary=JSON.parse(result.stdout);const data=summary.resultPath?JSON.parse(await fs.readFile(summary.resultPath,'utf8')):undefined;return {summary,data,...result};};
  return {root,put,run,config,report};
}
const cases=result=>result.jobs.flatMap(job=>job.groups.flatMap(group=>group.cases));
const sourceJob=(run="{case:'ok'}")=>`f.linuxProcess({id:'sample',machine,tests:['sample.c'],suites:['sample'],run:${run}})`;

test('Linux 机器描述符在配置阶段拒绝非法连接、目录、架构和多种程序输入',()=>{
  const machine=linuxMachineEnvironment({connection:{type:'local'}});
  for(const input of [{connection:{type:'remote',host:'-bad'}},{connection:{type:'remote',host:'host',port:0}},{connection:{type:'local'},directory:'relative'},{connection:{type:'local'},timeoutMs:0},{connection:{type:'local'},kernel:{buildDir:'kernel',arch:'um'}}])assert.throws(()=>linuxMachineEnvironment(input),/./);
  assert.throws(()=>linuxProcess({id:'bad',machine}),/必须且只能/);
  assert.throws(()=>linuxProcess({id:'bad',machine,tests:['test.c'],program:{file:'test'}}),/必须且只能/);
  assert.throws(()=>linuxProcess({id:'bad',machine,program:{file:'test'},result:{adapter:'json',file:'../result'}}),/结果文件/);
  assert.throws(()=>linuxKernel({id:'bad',machine,tests:['test.c']}),/machine.kernel/);
});

test('Linux list/plan 不连接机器、运行编译器或产生 build 目录',async t=>{
  const f=await fixture(t);await f.config(sourceJob(),"{connection:{type:'remote',host:'not-a-real-machine.invalid'},userspace:{compiler:'missing-compiler'}}");
  const listed=await f.run(['ctest','--list','--json']);assert.equal(listed.code,0,listed.stderr);
  const planned=await f.run(['ctest','--plan','--json']);assert.equal(planned.code,0,planned.stderr);
  await assert.rejects(fs.access(path.join(f.root,'build')));
});

test('本地源码 CTP3：成功、断言失败、重复运行、协议日志与资源回收',async t=>{
  const f=await fixture(t);await f.config(sourceJob());
  const first=await f.report(['sample','--reporter','json','--reporter','junit','--reporter','html']);assert.deepEqual(cases(first.data).map(item=>item.status),['PASS']);
  const job=first.data.jobs[0],resource=job.resources.find(item=>item.kind==='linux-machine');assert.equal(resource.state,'closed');await assert.rejects(fs.access(resource.metadata.directory));
  assert(job.artifacts.some(item=>item.name==='ctp-target'));assert(job.artifacts.some(item=>item.kind==='build-receipt'));
  const second=await f.report(['sample']);assert.deepEqual(cases(second.data).map(item=>item.status),['PASS']);
  const failed=await f.report(['sample','--case','bad'],1);assert.deepEqual(cases(failed.data).map(item=>item.status),['FAIL']);assert(failed.data.jobs[0].resources.every(item=>item.state==='closed'));
});

test('无模块的已有程序：退出码和输出断言分别形成 PASS/FAIL',async t=>{
  const f=await fixture(t);await f.config(`f.linuxProcess({id:'plain',machine,program:{file:'/bin/echo'},args:['value with spaces'],result:{adapter:'exit-code',stdoutIncludes:['value with spaces']}})`);
  const result=await f.report(['plain']);assert.equal(cases(result.data)[0].status,'PASS');assert(!result.data.jobs[0].artifacts.some(item=>item.kind==='kernel-module'));
  await f.config(`f.linuxProcess({id:'plain',machine,program:{file:'/bin/false'}})`);assert.equal(cases((await f.report(['plain'],1)).data)[0].status,'FAIL');
});

test('已有 Jmake 程序 Target 使用当前完整构建结果，after 失败不能运行旧产物',async t=>{
  const f=await fixture(t);await f.put('plain.c','#include <stdio.h>\nint main(void){puts("from-target");return 0;}\n');
  const job=`f.linuxProcess({id:'plain',machine,artifact:{target:'plain'},result:{adapter:'exit-code',stdoutIncludes:['from-target']}})`;
  const target=`const {binary}=await api.use('@jmake/c');api.target('plain',binary({files:['plain.c']}));`;
  await f.config(job,undefined,target);assert.equal(cases((await f.report(['plain'])).data)[0].status,'PASS');
  await f.config(job,undefined,target.replace("files:['plain.c']","files:['plain.c'],after:()=>{throw Error('after-blocked')}"));
  const blocked=await f.report(['plain'],2);assert.equal(cases(blocked.data).length,0);assert.equal(blocked.data.jobs[0].resources.length,0);assert.match(JSON.stringify(blocked.data),/after-blocked/);
});

test('普通程序 JSON/JUnit 结果文件回收保留 Case 状态',async t=>{
  const f=await fixture(t);
  for(const [adapter,raw,expected,code]of [['json',JSON.stringify({groups:[{name:'external',cases:[{name:'one',status:'PASS',assertions:[],diagnostics:[]}]}]}),'PASS',0],['junit','<testsuite name="external"><testcase name="one"><failure message="broken"/></testcase></testsuite>','FAIL',1]]){
    await f.put('output.c',`#include <stdio.h>\nint main(void){FILE *f=fopen("result.txt","w");if(!f)return 2;fputs(${JSON.stringify(raw)},f);fclose(f);return 0;}\n`);
    await f.config(`f.linuxProcess({id:'plain',machine,artifact:{target:'output'},result:{adapter:'${adapter}',file:'result.txt'}})`,undefined,`const {binary}=await api.use('@jmake/c');api.target('output',binary({files:['output.c']}));`);
    const result=await f.report(['plain'],code);assert.equal(cases(result.data)[0].status,expected);assert(result.data.jobs[0].artifacts.some(item=>item.kind==='external-result'));
  }
});

test('普通程序超时后停止目标进程并清理目录',async t=>{
  const f=await fixture(t);await f.config(`f.linuxProcess({id:'plain',machine,program:{file:'/bin/sleep'},args:['30'],run:{runTimeoutMs:100}})`);
  const result=await f.report(['plain'],2),resource=result.data.jobs[0].resources[0];assert.equal(resource.state,'closed');await assert.rejects(fs.access(resource.metadata.directory));assert.match(result.stderr,/超时/);
});

test('自定义结果回调只在开发机运行，并能取得原始输出和退出码',async t=>{
  const f=await fixture(t);
  await f.config(`f.linuxProcess({id:'plain',machine,program:{file:'/bin/echo'},args:['custom-ok'],result:{adapter:'custom',parse:(raw,execution)=>[{name:'custom',cases:[{name:'parsed',status:raw.includes('custom-ok')&&execution.exitCode===0&&execution.stderr===''?'PASS':'FAIL',assertions:[],diagnostics:[]}]}]}})`);
  assert.equal(cases((await f.report(['plain'])).data)[0].status,'PASS');
});

test('SIGINT 取消 CTP3 会话后仍完成清理，下一次可以运行',async t=>{
  const f=await fixture(t);await f.config(sourceJob("{case:'slow',caseTimeoutMs:60000}"));let killed=false;
  const result=await f.report(['sample'],130,(text,child)=>{if(!killed&&text.includes('RUN sample/slow')){killed=true;child.kill('SIGINT');}});assert(killed);assert(result.data.jobs[0].resources.every(item=>item.state==='closed'));
  const next=await f.report(['sample','--case','ok']);assert.equal(cases(next.data)[0].status,'PASS');
});

test('错误 ELF 架构在部署 Agent 前被拒绝',async t=>{
  const f=await fixture(t);const bytes=await fs.readFile('/bin/true');bytes.writeUInt16LE(183,18);await fs.writeFile(path.join(f.root,'wrong-arch'),bytes);await f.config(`f.linuxProcess({id:'plain',machine,program:{file:'wrong-arch'}})`);
  const result=await f.report(['plain'],2);assert.match(result.stderr,/ELF 架构/);assert.equal(result.data.jobs[0].resources.length,0);
});
