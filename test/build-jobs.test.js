import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,chmod,copyFile} from 'node:fs/promises';
import {tmpdir,availableParallelism} from 'node:os';
import path from 'node:path';
import {ctestBuildJobs,withCTestJobs,currentCTestJobs} from '../dist/build/jobs.js';
import {compileC} from '../dist/build/incremental.js';
import {buildIsolatedKernelModule} from '../dist/kernel/module-build.js';
import {mcuCTestJob,testJob,executeWorkflow} from '../dist/config/index.js';

async function fixture(t){
 const root=await mkdtemp(path.join(tmpdir(),'ctest-build-jobs-'));t.after(()=>rm(root,{recursive:true,force:true}));
 for(const key of ['JMAKE_JOBS','JMAKE_CTEST_JOBS']){const old=process.env[key];delete process.env[key];t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});}
 return root;
}
test('CTest 并行度独立使用全部可用 CPU，支持 .env、环境、局部配置和请求覆盖',async t=>{
 const root=await fixture(t);process.env.JMAKE_JOBS='invalid';
 assert.equal(await ctestBuildJobs(root),availableParallelism());
 const sentinel=process.env.JMAKE_CTEST_JOBS_SENTINEL;
 await writeFile(root+'/.env','export JMAKE_CTEST_JOBS="7"\nJMAKE_CTEST_JOBS_SENTINEL=not-exported\n');assert.equal(await ctestBuildJobs(root),7);assert.equal(process.env.JMAKE_CTEST_JOBS_SENTINEL,sentinel);
 process.env.JMAKE_CTEST_JOBS='5';assert.equal(await ctestBuildJobs(root),5);assert.equal(await ctestBuildJobs(root,3),3);
 assert.equal(await withCTestJobs(2,()=>ctestBuildJobs(root,3)),2);assert.equal(currentCTestJobs(),undefined);
 const values=await Promise.all([2,4].map(jobs=>withCTestJobs(jobs,async()=>{await new Promise(resolve=>setTimeout(resolve,10));return ctestBuildJobs(root);})));assert.deepEqual(values,[2,4]);
 delete process.env.JMAKE_CTEST_JOBS;await writeFile(root+'/.env','JMAKE_CTEST_JOBS=6\n');assert.equal(await ctestBuildJobs(root),6);
});
test('CTest 非法并行度直接报配置错误，显式值不读取低优先级来源',async t=>{
 const root=await fixture(t);
 for(const value of ['', '0','-1','1.5','abc','Infinity','1e2','9007199254740992']){
  process.env.JMAKE_CTEST_JOBS=value;await assert.rejects(ctestBuildJobs(root),{code:'config_error'});
  delete process.env.JMAKE_CTEST_JOBS;await writeFile(root+'/.env','JMAKE_CTEST_JOBS="'+value+'"\n');await assert.rejects(ctestBuildJobs(root),/\.env.*JMAKE_CTEST_JOBS/);
 }
 for(const value of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'4',null])await assert.rejects(ctestBuildJobs(root,value),{code:'config_error'});
 await rm(root+'/.env');await mkdir(root+'/.env');await assert.rejects(ctestBuildJobs(root),/无法读取工程并行度配置/);
 assert.equal(await ctestBuildJobs(root,2),2);process.env.JMAKE_CTEST_JOBS='3';assert.equal(await ctestBuildJobs(root),3);
});
test('普通 C 编译的真实 Make 接收工程并行度，请求覆盖不污染编译配方和增量',async t=>{
 const root=await fixture(t),directory=root+'/objects',log=root+'/compiler.log',compiler=root+'/cc-wrapper.mjs';
 await writeFile(root+'/.env','JMAKE_CTEST_JOBS=3\n');
 await writeFile(root+'/main.c','int value(void);int main(void){return value();}\n');await writeFile(root+'/value.c','int value(void){return 0;}\n');
 await writeFile(compiler,`#!${process.execPath}\nimport fs from 'node:fs';import {spawnSync} from 'node:child_process';fs.appendFileSync(process.env.CTEST_JOBS_LOG,JSON.stringify({args:process.argv.slice(2),flags:process.env.MAKEFLAGS})+'\\n');const result=spawnSync('cc',process.argv.slice(2),{stdio:'inherit'});process.exit(result.status??1);\n`);await chmod(compiler,0o755);
 const input={compiler,directory,projectDir:root,output:root+'/program',sources:[root+'/main.c',root+'/value.c'],env:{...process.env,CTEST_JOBS_LOG:log,MAKEFLAGS:'',GNUMAKEFLAGS:''},signal:new AbortController().signal};
 for(const jobs of [undefined,2]){
  await writeFile(log,'');await withCTestJobs(jobs,()=>compileC({...input,rebuild:true}));
  const calls=(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse);assert(calls.length>=3);assert(calls.every(call=>new RegExp('(?:^| )-j'+(jobs??3)+'(?: |$)').test(call.flags)));
 }
 const makefile=await readFile(directory+'/Makefile','utf8');assert.equal(await withCTestJobs(4,()=>compileC(input)),true);assert.equal(await readFile(directory+'/Makefile','utf8'),makefile);
});
test('插件资源目录中的模块仍从消费工程 .env 选择并行度',async t=>{
 const root=await fixture(t),configDir=root+'/kit',kernel=root+'/kernel',make=root+'/make';
 await mkdir(configDir+'/module',{recursive:true});await mkdir(kernel);await writeFile(kernel+'/.config','CONFIG_MODULES=y\n');await writeFile(configDir+'/module/driver.c','int driver_symbol;\n');await writeFile(configDir+'/module/Makefile','obj-m += driver.o\n');await writeFile(root+'/.env','JMAKE_CTEST_JOBS=7\n');
 await copyFile(new URL('fixtures/kernel/fake-make.sh',import.meta.url),make);await chmod(make,0o755);
 const input={projectDir:root,configDir,kernelOutput:kernel,cacheDir:root+'/cache',workDir:root+'/work',module:{name:'driver',sourceDir:'module',output:'driver.ko',make},signal:new AbortController().signal};
 const first=await buildIsolatedKernelModule(input);assert.match(await readFile(first.module,'utf8'),/-j7(?: |\n)/);
 const second=await withCTestJobs(2,()=>buildIsolatedKernelModule({...input,module:{...input.module,jobs:3}}));assert.match(await readFile(second.module,'utf8'),/-j2(?: |\n)/);
});

test('MCU 自定义编译命令通过子进程环境接收 .env 和 -j 的有效值',async t=>{
 const root=await fixture(t);await writeFile(root+'/.env','JMAKE_CTEST_JOBS=6\n');
 const original=mcuCTestJob({id:'command',firmware:{kind:'command',program:process.execPath,args:['-e',"require('fs').writeFileSync('firmware',process.env.JMAKE_CTEST_JOBS)"],output:'firmware',buildId:'custom'}});
 const job=testJob({id:'command-build',policy:{resultMode:'steps'},workflow:original.workflow.filter(step=>step.phase==='build')});
 const project={configDir:root,resultDir:root+'/results',cacheDir:root+'/cache',workDir:root+'/work',generatedDir:root+'/generated'};
 for(const jobs of [undefined,2]){
  const result=await withCTestJobs(jobs,()=>executeWorkflow(job,{project}));assert.equal(result.status,'SUCCESS',JSON.stringify(result.errors));assert.equal(await readFile(root+'/firmware','utf8'),String(jobs??6));
 }
 assert.equal(process.env.JMAKE_CTEST_JOBS,undefined);
});
