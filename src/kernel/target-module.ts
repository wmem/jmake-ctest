import {defineStep} from '../workflow/step.js';
import {JmakeBuildProvider,normalizeArtifact,receiptFor} from '../jmake/provider.js';
import {jmakeScope,isCurrentReceipt} from '../jmake/scope.js';
import {resolveArtifact,validateArtifactRef,type ArtifactRef,type ArtifactReceipt} from '../artifacts/index.js';
import type {KernelModuleInput,UmlKernelEnvironmentInput} from '../config/schema/kernel.js';
import type {WorkflowStep,StepExecutionContext} from '../config/schema/common.js';
import {captureKernelContext,assertKernelContext,consumeKernelModule} from './artifact-context.js';
import type {KernelModuleArtifact} from './module-build.js';
import {CautestError} from '../model/error.js';

const dependenciesKey=(name:string)=>`cautest:kernel-target-dependencies:${name}`;
function fail(message:string):never{throw new CautestError(message,{code:'build_error'});}
export function extraModuleName(module:KernelModuleInput|ArtifactRef):string{
 if(!('target' in module))return module.name;
 const ref=normalizeArtifact(module);
 return [ref.name,ref.profile].filter(Boolean).join('_').replace(/[^A-Za-z0-9_]/gu,'_');
}
/** 显式 symbolDeps 在根模块之前装载；同一路径最多装载一次。 */
export function extraModuleArtifacts(context:StepExecutionContext,names:readonly string[]):KernelModuleArtifact[]{
 const result:KernelModuleArtifact[]=[],seen=new Set<string>();
 for(const name of names){
  const dependencies=(context.state.get(dependenciesKey(name))??[]) as string[];
  for(const key of [...dependencies,name]){
   const artifact=context.state.get(`module:${key}`) as KernelModuleArtifact|undefined;
   if(!artifact)fail('Module dependency was not built: '+key);
   if(!seen.has(artifact.module)){seen.add(artifact.module);result.push(artifact);}
  }
 }
 return result;
}
/** 声明目标在父执行器构建，避免在源码构建子进程中再次进入 Core。 */
export function targetModuleStep(ref:ArtifactRef,name:string,environment:Readonly<UmlKernelEnvironmentInput>,previous:readonly string[],baseModules:readonly string[]=['cautest_kernel']):WorkflowStep{
 if((environment.kernel.arch??'um')!=='um'||environment.kernel.crossCompile)throw new CautestError('模块 Target 桥接只支持原生 x86_64 UML',{code:'config_error'});
 validateArtifactRef(ref);const normalized=normalizeArtifact(ref);
 return defineStep({kind:'kernelTargetModule',name,phase:'build',details:{artifact:ref,dependencies:previous},async execute(context){
  const core=jmakeScope(),output=context.state.get('kernelOutput');
  if(!core||typeof output!=='string')fail('模块 Target 引用需要 Jmake 执行上下文和已准备的测试内核');
  const activeCore=core;
  return activeCore.withProjectLock(async()=>{
   const expected=await captureKernelContext(output,environment.kernel);
   const baseSymbols=baseModules.map(name=>{const module=context.state.get(`module:${name}`) as KernelModuleArtifact|undefined;if(!module)fail('基础符号模块尚未构建: '+name);return module.symbols;});
   const symbols=extraModuleArtifacts(context,previous).map(artifact=>artifact.symbols);
   const selected={...ref,role:ref.role??ref.output??'ko'};
   const {receipt,result}=await new JmakeBuildProvider(activeCore).buildWithResult(selected,context,{parameters:{linux:{
    kernelDir:expected.outputDir,arch:expected.arch,crossCompile:expected.crossCompile,variant:'ctest.'+context.job.id,
    extraSymbols:baseSymbols,extraSymbolsByTarget:{[normalized.name+(normalized.profile===undefined?'':':'+(normalized.profile??''))]:symbols}
   }}});
   const instances=new Map(result.instances.map(instance=>[instance.key,instance]));
   const ordered:ArtifactReceipt[]=[],visited=new Set<string>(),visiting=new Set<string>();
   async function visit(current:ArtifactReceipt):Promise<void>{
    const key=current.instanceKey;if(!key||visiting.has(key))fail('Invalid Linux symbol dependency graph');
    if(visited.has(key))return;visiting.add(key);
    const linux=current.producerMetadata?.linux as Record<string,unknown>|undefined;
    const dependencies=linux?.symbolDependencies??[];
    if(!Array.isArray(dependencies)||dependencies.some(key=>typeof key!=='string'))fail('Invalid Linux symbolDependencies');
    for(const dependency of dependencies){
     const instance=instances.get(dependency);if(!instance?.metadata?.linux)fail('Missing current Linux symbol dependency: '+dependency);
     await visit(await receiptFor(result,{target:instance.name,profile:instance.profile,role:'ko'},activeCore));
    }
    visiting.delete(key);visited.add(key);ordered.push(current);
   }
   await visit(receipt);
   const dependencyNames:string[]=[];
   for(const current of ordered){
    if(!isCurrentReceipt(current))fail('Kernel target 缺少本轮完整构建回执');
    const isRoot=current===receipt,instance=instances.get(current.instanceKey!);
    if(!instance)fail('Missing current module instance');
    const alias=isRoot?name:extraModuleName({target:instance.name,profile:instance.profile});
    const role=isRoot?selected.role:'ko';
    const resolved=await resolveArtifact(current,{target:current.target,role},undefined,false);
    const artifact=await consumeKernelModule(resolved,expected,alias);
    const prior=context.state.get(`module:${alias}`) as KernelModuleArtifact|undefined;
    if(prior&&prior.module!==artifact.module)fail('Kernel module name collision: '+alias);
    if(!isRoot)dependencyNames.push(alias);
    context.state.set(`module:${alias}`,artifact);
    // 不重复发布依赖，但每次都校验本次请求的产物。
    if(!context.artifacts.has('kernel-module',alias))context.artifacts.publish({kind:'kernel-module',name:alias,path:artifact.module,metadata:{symbols:artifact.symbols,externalArtifact:true,receipt:current,dependency:!isRoot}});
   }
   context.state.set(dependenciesKey(name),dependencyNames);
   assertKernelContext(expected,await captureKernelContext(output,environment.kernel));
   return {diagnostics:[{code:'kernel_artifact_verified',message:ordered.map(item=>item.instanceKey).join(', ')}]};
  });
 }});
}
