import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,rm,stat,copyFile} from 'node:fs/promises';
import {hashFile} from '../dist/cache/fingerprint.js';
import {resolveArtifact} from '../dist/artifacts/index.js';
import {captureKernelContext,assertKernelContext,consumeKernelModule,consumeDriverGuest} from '../dist/kernel/artifact-context.js';
import {driverArtifactJob,kernelArtifactJob,umlKernelEnvironment,testJob,defineStep,executeWorkflow} from '../dist/config/index.js';
import {loadCtestDomain} from '../dist/index.js';

const kit=fileURLToPath(new URL('..',import.meta.url));
function cc(root,args){const r=spawnSync('cc',args,{cwd:root,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);}
async function fixture(fn){const root=await mkdtemp(path.join(tmpdir(),'ct-kernel-artifact-'));try{
 const kernel=path.join(root,'kernel');await mkdir(path.join(kernel,'include/config'),{recursive:true});
 await writeFile(path.join(kernel,'.config'),'CONFIG_UML=y\nCONFIG_64BIT=y\n');await writeFile(path.join(kernel,'Module.symvers'),'fixture-symbols\n');await writeFile(path.join(kernel,'include/config/kernel.release'),'unit-release\n');await copyFile('/bin/true',path.join(kernel,'linux'));
 const identity=await captureKernelContext(kernel);
 await writeFile(path.join(root,'kernel-context.json'),JSON.stringify(identity));
 await writeFile(path.join(root,'module.c'),'__attribute__((section(".modinfo"))) const char version[]="vermagic=unit-release SMP ";\nint fixture(void){return 7;}\n');cc(root,['-c','module.c','-o','fixture.ko']);
 await writeFile(path.join(root,'Module.symvers'),'fixture-symbol\n');await writeFile(path.join(root,'modules.order'),'fixture.ko\n');
 await writeFile(path.join(root,'guest.c'),'int main(void){return 0;}\n');cc(root,['-static','guest.c','-o','guest']);cc(root,['guest.c','-o','dynamic']);
 const buildContext={projectRoot:root,buildDir:path.join(root,'build'),plat:'linux',arch:'x86_64',mode:'release'};
 async function receipt(target,outputs,protocolBuildId){return {schemaVersion:2,kind:'cautest.artifact-receipt',target,context:buildContext,...(protocolBuildId?{protocolBuildId}:{}),outputs:await Promise.all(Object.entries(outputs).map(async([role,file])=>{const absolute=path.join(root,file);return {role,path:absolute,size:(await stat(absolute)).size};}))};}
 const moduleReceipt=await receipt('driver',{ko:'fixture.ko',symbols:'Module.symvers',order:'modules.order','kernel-context':'kernel-context.json'});
 const guestReceipt=await receipt('guest',{primary:'guest'},'fixture-ctp-id');
 await fn({root,kernel,identity,buildContext,receipt,moduleReceipt,guestReceipt});
 }finally{await rm(root,{recursive:true,force:true});}}

test('Kernel context and explicit module roles reject mismatched configurations, releases and executable masquerades',()=>fixture(async f=>{
 const artifact=await resolveArtifact(f.moduleReceipt,{target:'driver',output:'ko'},f.buildContext,false);
 assert.equal((await consumeKernelModule(artifact,f.identity,'driver-1')).module,artifact.path);
 assert.throws(()=>assertKernelContext({...f.identity,configState:{...f.identity.configState,mtimeNs:'0'}},f.identity),/context mismatch/);
 assert.throws(()=>assertKernelContext(f.identity,{...f.identity,schemaVersion:1}),/schema/);
 for(const role of ['symbols','order','kernel-context'])await assert.rejects(consumeKernelModule({...artifact,receipt:{...artifact.receipt,outputs:artifact.receipt.outputs.filter(x=>x.role!==role)}},f.identity,'driver-1'),/missing output role/);
 await writeFile(path.join(f.root,'kernel-context.json'),JSON.stringify({...f.identity,release:'other-release'}));
 await assert.rejects(consumeKernelModule(artifact,f.identity,'driver-1'),/context mismatch/);
 await writeFile(path.join(f.root,'kernel-context.json'),JSON.stringify(f.identity));
 const wrong={...f.identity,release:'other-release'};await writeFile(path.join(f.root,'kernel-context.json'),JSON.stringify(wrong));
 await assert.rejects(consumeKernelModule(artifact,wrong,'driver-1'),/vermagic/);
 await writeFile(path.join(f.root,'kernel-context.json'),JSON.stringify(f.identity));
 await copyFile(path.join(f.root,'guest'),path.join(f.root,'fixture.ko'));
 await assert.rejects(consumeKernelModule(artifact,f.identity,'driver-1'),/ET_REL/);
}));

test('Driver Guest validation accepts a real static ELF and rejects dynamic executables, modules and malformed headers',()=>fixture(async f=>{
 const artifact=await resolveArtifact(f.guestReceipt,{target:'guest'},f.buildContext,true);
 assert.equal((await consumeDriverGuest(artifact,'driver-guest')).buildId,'fixture-ctp-id');
 await assert.rejects(consumeDriverGuest({...artifact,path:path.join(f.root,'dynamic')},'guest'),/statically linked/);
 await assert.rejects(consumeDriverGuest({...artifact,path:path.join(f.root,'fixture.ko')},'guest'),/executable/);
 await assert.rejects(consumeDriverGuest({...artifact,buildId:''},'guest'),/protocolBuildId/);
 const bytes=await readFile(artifact.path);bytes.writeBigUInt64LE(0xffffffffffffffffn,32);await writeFile(path.join(f.root,'broken'),bytes);
 await assert.rejects(consumeDriverGuest({...artifact,path:path.join(f.root,'broken')},'guest'),/program headers/);
}));

test('Artifact Driver build phases consume separate refs, inject one Kernel context and build real cpio without booting a mock Kernel',()=>fixture(async f=>{
 const calls=[];const provider={async build(ref,context){calls.push({ref,env:context.job.env});return ref.target==='driver'?f.moduleReceipt:f.guestReceipt;}};
 const environment=umlKernelEnvironment({kernel:{sourceDir:f.kernel},busybox:{sourceDir:'not-used'}});
 const job=driverArtifactJob({id:'integration.artifact',kernelEnvironment: environment,provider,context:f.buildContext,drivers:[{target:'driver',output:'ko'}],guest:{target:'guest'},policy:{allowEmpty:true}});
 const seed=defineStep({kind:'fixtureSeed',phase:'build',execute(context){context.state.set('kernelOutput',f.kernel);context.state.set('busybox',{path:'/usr/bin/busybox',buildId:'fixture-busybox',cacheHit:false});return {};}});
 // These are artifact/Rootfs contract tests. The synthetic Kernel is deliberately NEVER booted.
 const result=await executeWorkflow(testJob({...job,workflow:[seed,...job.workflow.slice(2,8)]}),{project:{configDir:f.root}});
 assert.equal(result.status,'SKIP',JSON.stringify(result));assert.ok(result.steps.every(s=>s.status==='SUCCESS'));
 assert.equal(calls[0].env.CAUTEST_KERNEL_BUILD,f.kernel);assert.equal(calls[0].env.CAUTEST_KERNEL_ARCH,'um');assert.equal(calls[1].env.CAUTEST_KERNEL_BUILD,undefined);
 assert.equal(result.artifacts.filter(a=>a.kind==='kernel-module').length,1);assert.equal(result.artifacts.filter(a=>a.kind==='guest-program').length,1);assert.ok(result.artifacts.some(a=>a.kind==='uml-image'));
 assert.deepEqual(job.workflow.slice(-3).map(s=>s.kind),['umlStart','cTestRun','umlLogs']);
 const kernelJob=kernelArtifactJob({id:'unit.artifact',kernelEnvironment: environment,provider,artifact:{target:'driver'}});assert.ok(kernelJob.workflow.some(s=>s.name==='cautest_kernel'));assert.equal(kernelJob.workflow.find(s=>s.kind==='cTestRun').details.endpoint,'kernel');
 assert.throws(()=>driverArtifactJob({id:'bad',kernelEnvironment: environment,provider,drivers:[{target:'driver'},{target:'driver',output:'ko'}],guest:{target:'guest'}}),/Duplicate/);
}));

test('Artifact failure stops before rootfs/provision and a conflicting Kernel env cannot override the shared Environment',()=>fixture(async f=>{
 const environment=umlKernelEnvironment({kernel:{sourceDir:f.kernel},busybox:{sourceDir:'unused'}});let calls=0;
 const provider={async build(){calls++;throw new Error('injected-module-failure');}};
 const seed=defineStep({kind:'fixtureSeed',phase:'build',execute(context){context.state.set('kernelOutput',f.kernel);context.state.set('busybox',{path:'/usr/bin/busybox',buildId:'fixture',cacheHit:false});return {};}});
 for(const env of [{},{CAUTEST_KERNEL_BUILD:'/wrong'}]){
  const job=driverArtifactJob({id:'integration.failure',kernelEnvironment: environment,provider,drivers:[{target:'driver'}],guest:{target:'guest'},env});
  const result=await executeWorkflow(testJob({...job,workflow:[seed,...job.workflow.slice(2)]}),{project:{configDir:f.root}});
  assert.equal(result.status,'ERROR');assert.equal(result.steps.find(s=>s.kind==='umlStart').status,'SKIPPED');assert.equal(result.steps.at(-1).status,'SUCCESS');
  assert.match(JSON.stringify(result),env.CAUTEST_KERNEL_BUILD?/Reserved environment variable/:/injected-module-failure/);
 }
 assert.equal(calls,1);
}));

test('Named Environment factory is declarative, reused once and source tracked through the Jmake domain',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ct-env-loader-'));try{
  const factory=path.join(root,'environment.mjs'),dependency=path.join(root,'settings.mjs');
  await writeFile(dependency,'export const machine={memory:"128M"};\n');
  await writeFile(factory,`import {machine} from './settings.mjs';export let calls=0;export function create(f){calls++;return f.umlKernelEnvironment({kernel:{sourceDir:'linux'},busybox:{sourceDir:'busybox'},machine});}`);
  await writeFile(path.join(root,'jmake.js'),`import {create} from './environment.mjs';export const ctest={jobs:f=>{const environment=create(f);return [f.kernel({id:'unit.kernel',artifact:{target:'kernel-test'},kernelEnvironment: environment}),f.driver({id:'integration.driver',drivers:[{target:'driver',role:'ko'}],guest:{target:'guest'},kernelEnvironment: environment})];}};`);
  const domain=(await import('node:url')).pathToFileURL(path.join(root,'jmake.js')).href;const loaded=await loadCtestDomain({paths:{projectDir:root,buildRoot:root+'/build'}},(await import(domain)).ctest);
  assert.equal((await import(factory)).calls,1);assert.ok(loaded.sources.includes(dependency));assert.ok(loaded.config.jobs.every(j=>j.workflow.some(s=>s.kind==='umlStart')));
  await assert.rejects(stat(path.join(root,'build')));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('源码目标桥接只装载显式 symbolDeps，依赖逐个经过当前请求和 ABI 校验',()=>fixture(async f=>{
 const {targetModuleStep,extraModuleArtifacts}=await import('../dist/kernel/target-module.js');
 const {withJmakeScope}=await import('../dist/jmake/scope.js');
 const buildRoot=path.join(f.root,'build'),instances=[],edges=[];
 for(const name of ['ordinary','base','product']){
  const dir=path.join(buildRoot,name);await mkdir(dir,{recursive:true});const ko=path.join(dir,name+'.ko'),symvers=path.join(dir,'Module.symvers'),abi=path.join(dir,'abi.json');await copyFile(path.join(f.root,'fixture.ko'),ko);await writeFile(symvers,'');
  await writeFile(abi,JSON.stringify({kernelDir:f.kernel,release:'unit-release',arch:'um',modules:[{ko,elfMachine:62,vermagic:'unit-release SMP'}]}));
  const artifacts={primary:ko,ko,symvers,abi};instances.push({key:name+':',name,profile:null,files:'success',lifecycle:'success',artifacts,metadata:{linux:{kernelDir:f.kernel,release:'unit-release',arch:'um',symvers,symbolDependencies:name==='product'?['base:']:[]}}});edges.push({id:name,outputs:[ko,symvers,abi],status:'success'});
 }
 const result={requestId:'current-module-tree',status:'success',projectDir:f.root,buildRoot,instances,edges};let builds=0;const variants=[],baseSymbols=[];
 const core={paths:{projectDir:f.root,buildRoot},signal:new AbortController().signal,options:{},args:[],async withProjectLock(fn){return fn();},async build(refs,options){builds++;assert.deepEqual(refs,[{target:'product'}]);assert.equal(options.parameters.linux.kernelDir,f.kernel);variants.push(options.parameters.linux.variant);baseSymbols.push(options.parameters.linux.extraSymbols);assert.deepEqual(options.parameters.linux.extraSymbolsByTarget,{product:[]});return result;},log(){}};
 let modules;
 function job(id='declared.tree',baseModules=undefined){return testJob({id,policy:{resultMode:'steps'},workflow:[defineStep({kind:'seed',phase:'build',execute(ctx){ctx.state.set('kernelOutput',f.kernel);ctx.state.set('module:cautest_kernel',{name:'cautest_kernel',symbols:path.join(f.root,'Module.symvers')});return {};}}),targetModuleStep({target:'product'},'product',{kernel:{},busybox:{}},[],baseModules),defineStep({kind:'inspect',phase:'collect',execute(ctx){modules=extraModuleArtifacts(ctx,['product','base']).map(item=>item.name);return {};}})]});}
 const run=await withJmakeScope(core,()=>executeWorkflow(job(),{project:{configDir:f.root,resultDir:path.join(f.root,'results')}}));assert.equal(run.status,'SUCCESS',JSON.stringify(run));assert.deepEqual(modules,['base','product']);assert.equal(builds,1);assert.deepEqual(run.artifacts.filter(a=>a.kind==='kernel-module').map(a=>a.name),['base','product']);
 await withJmakeScope(core,()=>executeWorkflow(job('another.job'),{project:{configDir:f.root,resultDir:path.join(f.root,'another')}}));await withJmakeScope(core,()=>executeWorkflow(job(),{project:{configDir:f.root,resultDir:path.join(f.root,'repeat')}}));assert.deepEqual(variants,['ctest.declared.tree','ctest.another.job','ctest.declared.tree']);
 const source=job('driver.no-probe',[]);const withoutRuntime=testJob({...source,workflow:[defineStep({kind:'seed',phase:'build',execute(ctx){ctx.state.set('kernelOutput',f.kernel);return {};}}),...source.workflow.slice(1)]});
 const noProbe=await withJmakeScope(core,()=>executeWorkflow(withoutRuntime,{project:{configDir:f.root,resultDir:path.join(f.root,'without-runtime')}}));assert.equal(noProbe.status,'SUCCESS',JSON.stringify(noProbe));assert.deepEqual(baseSymbols.at(-1),[]);
 const withProbe=job('driver.probe',['cautest_probe']);const probeJob=testJob({...withProbe,workflow:[defineStep({kind:'seed',phase:'build',execute(ctx){ctx.state.set('kernelOutput',f.kernel);ctx.state.set('module:cautest_probe',{symbols:path.join(f.root,'Module.symvers')});return {};}}),...withProbe.workflow.slice(1)]});
 const probed=await withJmakeScope(core,()=>executeWorkflow(probeJob,{project:{configDir:f.root,resultDir:path.join(f.root,'probe')}}));assert.equal(probed.status,'SUCCESS',JSON.stringify(probed));assert.deepEqual(baseSymbols.at(-1),[path.join(f.root,'Module.symvers')]);
 const abi=instances.find(i=>i.name==='base').artifacts.abi;const value=JSON.parse(await readFile(abi,'utf8'));await writeFile(abi,JSON.stringify({...value,release:'wrong-kernel'}));
 const rejected=await withJmakeScope(core,()=>executeWorkflow(job(),{project:{configDir:f.root,resultDir:path.join(f.root,'rejected')}}));assert.equal(rejected.status,'ERROR');assert.match(JSON.stringify(rejected),/context mismatch/);assert.equal(rejected.steps.at(-1).status,'SKIPPED');
}));
