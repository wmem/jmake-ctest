import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';

const repo=path.resolve(import.meta.dirname,'../..'),core=process.env.JMAKE_ROOT??path.resolve(repo,'../jmake');
const host=process.env.JMAKE_CTEST_MACHINE_HOST,kernelDir=process.env.JMAKE_CTEST_MACHINE_KERNEL;
const evidence=process.env.JMAKE_CTEST_MACHINE_EVIDENCE;
const enabled=!!host&&!!kernelDir;
test('真实 SSH Linux：源码、Kernel、Driver Target/symbolDeps、Probe、Makefile、失败恢复及清理', {skip:!enabled,timeout:240000}, async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'jmake-machine-ssh-')),records=[];
  await fs.writeFile(path.join(root,'package.json'),'{"type":"module"}');
  for(const dir of ['src','guest','include'])await fs.cp(path.join(repo,'examples/linux-driver-target',dir),path.join(root,dir),{recursive:true});
  for(const dir of ['driver','guest','include'])await fs.cp(path.join(repo,'examples/linux-driver',dir),path.join(root,'legacy',dir),{recursive:true});
  await fs.writeFile(path.join(root,'kernel.c'),'#include <cautest/cautest.h>\nCAUTEST_CASE(ok){CAUTEST_EXPECT_EQ_INT(4,2+2);}\nCAUTEST_CASE(bad){CAUTEST_EXPECT_EQ_INT(5,2+2);}\nCAUTEST_SUITE(kernel_sample,CAUTEST_CASE_ENTRY(ok),CAUTEST_CASE_ENTRY(bad));\n');
  await fs.mkdir(path.join(root,'badmodule'));await fs.writeFile(path.join(root,'badmodule/Makefile'),'obj-m += machine_failure.o\n');await fs.writeFile(path.join(root,'badmodule/machine_failure.c'),'#include <linux/module.h>\n#include <linux/errno.h>\nstatic int __init start(void){return -EINVAL;}\nstatic void __exit stop(void){}\nmodule_init(start);module_exit(stop);MODULE_LICENSE("GPL");\n');
  const environment={connection:{type:'remote',host},readyTimeoutMs:5000,kernel:{buildDir:kernelDir,arch:process.env.JMAKE_CTEST_MACHINE_ARCH??'x86_64',...(process.env.JMAKE_CTEST_MACHINE_CROSS?{crossCompile:process.env.JMAKE_CTEST_MACHINE_CROSS}:{})},userspace:{compiler:process.env.JMAKE_CTEST_MACHINE_CC??'gcc-13'}};
  const config=`export default async api=>{const p=await api.use(${JSON.stringify(path.join(repo,'dist/index.js'))});api.task('ctest',p.commands.ctest);const {kernelModule}=await api.use('@jmake/linux');const kit=p.resolveCautestC();api.target('foundation',kernelModule({default:false,files:['src/foundation.c'],includes:['include']}));api.target('device',kernelModule({default:false,files:['src/device.c'],includes:['include'],symbolDeps:['foundation'],profiles:{probe:{defines:{CONFIG_CAUTEST:1},includes:[kit.includeDir,kit.packageRoot+'/platform/linux-kernel/include']}}}));};
  export const ctest={jobs:f=>{const f0=f;f={...f,linuxProcess:input=>f0.linuxProcess({prepareThrough:'build',...input}),linuxKernel:input=>f0.linuxKernel({prepareThrough:'build',...input})};const machine=f.linuxMachineEnvironment(${JSON.stringify(environment)});return [
    f.linuxProcess({id:'process',machine,tests:['kernel.c'],suites:['kernel_sample'],run:{case:'ok'}}),
    f.linuxProcess({id:'external',machine,program:{file:'/bin/echo'},args:['remote-ok'],result:{adapter:'exit-code',stdoutIncludes:['remote-ok']}}),
    f.linuxKernel({id:'kernel',machine,tests:['kernel.c'],suites:['kernel_sample'],run:{case:'ok'}}),
    f.linuxProcess({id:'driver',machine,modules:[{target:'device'}],tests:['guest/driver_test.c'],sources:['guest/helper.c'],suites:['driver_abi'],build:{includeDirs:['include']}}),
    f.linuxProcess({id:'probe',machine,modules:[{target:'device',profile:'probe'}],probe:{},tests:['guest/driver_test.c'],sources:['guest/helper.c'],suites:['driver_abi'],build:{includeDirs:['include'],defines:{EXPECT_PROBE:1}}}),
    f.linuxProcess({id:'makefile',machine,modules:[{name:'example_driver',sourceDir:'legacy/driver',sandboxRoot:'legacy',output:'example_driver.ko'}],probe:{},tests:['legacy/guest/driver_abi_test.c','legacy/guest/driver_contract_test.c'],headers:['legacy/include/**/*.h'],suites:['driver_api','driver_contract']}),
    f.linuxProcess({id:'load-failure',scope:'full',machine,modules:[{target:'device'},{name:'machine_failure',sourceDir:'badmodule',output:'machine_failure.ko'}],tests:['kernel.c'],suites:['kernel_sample']}),
    f.linuxProcess({id:'not-ready',scope:'full',machine,modules:[{target:'device'}],load:{readyPaths:['/dev/jmake-ctest-no-such-device']},tests:['kernel.c'],suites:['kernel_sample']}),
    f.linuxProcess({id:'disconnect',scope:'full',machine,modules:[{target:'device'}],program:{file:'/bin/sleep'},args:['30'],run:{runTimeoutMs:60000}})
  ];}};`;
  await fs.writeFile(path.join(root,'jmake.js'),config);
  const run=async(program,args,onOutput)=>await new Promise((resolve,reject)=>{const child=spawn(program,args,{cwd:root,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';const timer=setTimeout(()=>child.kill('SIGKILL'),180000);child.stdout.on('data',v=>stdout+=v);child.stderr.on('data',v=>{stderr+=v;onOutput?.(String(v),child);});child.once('error',reject);child.once('close',code=>{clearTimeout(timer);const result={program,args,code,stdout,stderr};records.push(result);resolve(result);});});
  t.after(async()=>{
    if(evidence){await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'commands.json'),JSON.stringify(records,null,2));await fs.copyFile(path.join(root,'jmake.js'),path.join(evidence,'jmake.js'));await fs.cp(path.join(root,'build/.ctest/results'),path.join(evidence,'results'),{recursive:true}).catch(()=>{});}
    await fs.rm(root,{recursive:true,force:true});
  });
  async function report(args,code=0,onOutput){const result=await run(process.execPath,[path.join(core,'bin/jmake.mjs'),'ctest',...args,'--json'],onOutput);assert.equal(result.code,code,result.stdout+result.stderr);const summary=JSON.parse(result.stdout);return JSON.parse(await fs.readFile(summary.resultPath,'utf8'));}
  const first=await report(['--reporter','json','--reporter','junit','--reporter','html']);
  assert.equal(first.jobs.length,6);
  for(const job of first.jobs){assert(job.groups.flatMap(g=>g.cases).length>0,job.jobId);assert(job.groups.flatMap(g=>g.cases).every(item=>item.status==='PASS'),job.jobId);assert(job.resources.every(resource=>resource.state==='closed'),job.jobId);}
  const failed=await report(['kernel','--case','bad'],1);assert.equal(failed.jobs[0].groups[0].cases[0].status,'FAIL');
  const recovered=await report(['kernel']);assert.equal(recovered.jobs[0].status,'SUCCESS');
  const loadFailed=await report(['load-failure'],2);assert(loadFailed.jobs[0].steps.some(step=>step.kind==='linuxMachineStart'&&step.status==='ERROR'));assert(loadFailed.jobs[0].resources.every(resource=>resource.state==='closed'));
  const notReady=await report(['not-ready'],2);assert(notReady.jobs[0].steps.some(step=>step.kind==='linuxMachineStart'&&step.status==='ERROR'));assert(notReady.jobs[0].resources.every(resource=>resource.state==='closed'));
  let killRequest,killError;
  const disconnected=await report(['disconnect'],2,(text,child)=>{
    if(killRequest||!text.includes('disconnect/run/'))return;
    killRequest=(async()=>{
      const children=(await fs.readFile(`/proc/${child.pid}/task/${child.pid}/children`,'utf8')).trim().split(/\s+/);
      for(const pid of children){const command=await fs.readFile(`/proc/${pid}/cmdline`,'utf8').catch(()=>'');if(command.startsWith('ssh\0')&&command.includes('/agent')){process.kill(-Number(pid),'SIGKILL');return;}}
      throw Error('未找到本次会话的 SSH 客户端');
    })().catch(error=>{killError=error;});
  });
  await killRequest;assert(killRequest);assert.equal(killError,undefined);assert(disconnected.jobs[0].resources.every(resource=>resource.state==='closed'));assert(disconnected.jobs[0].artifacts.some(artifact=>artifact.kind==='machine-cleanup'));
  assert.equal((await report(['driver'])).jobs[0].status,'SUCCESS');
  const resourcePaths=first.jobs.flatMap(job=>job.resources.map(resource=>resource.metadata.directory));
  assert(resourcePaths.every(file=>/^\/tmp\/jmake-ctest-[A-Za-z0-9-]+$/.test(file)));
  const clean=await run('ssh',['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',host,'for module in cautest_kernel cautest_probe jmake_ctest_kernel device foundation example_driver machine_failure; do test ! -e /sys/module/$module || exit 1; done\ntest ! -e /dev/jmake-ctest\ntest ! -e /dev/jmake-ctest-probe\n'+resourcePaths.map(file=>'test ! -e '+file).join('\n')]);
  assert.equal(clean.code,0,clean.stdout+clean.stderr);
});
