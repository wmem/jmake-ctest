import * as api from '../config/index.js';
import {withJmakeScope} from './scope.js';
import {bridgeJob,bindSourceSteps} from './bridge.js';
import path from 'node:path';
import {access} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {testConfig} from '../config/define.js';
import {calculateConfigHash} from '../config/hash.js';
import {getJobOrigin,setJobOrigin} from '../config/provenance.js';
import type {TestConfigInput,TestJob} from '../config/schema/common.js';
import type {LoadedConfig} from '../config/load.js';
import {runCli} from '../runtime/cli.js';
import {nativeArtifactJob,mcuArtifactJob} from '../jobs/artifact.js';
import {kernelArtifactJob,driverArtifactJob} from '../jobs/kernel-artifact.js';
import {nativeCTestJob} from '../jobs/native.js';
import {kernelCTestJob,umlKernelEnvironment} from '../jobs/kernel.js';
import {driverAbiCTestJob} from '../jobs/driver.js';
import {linuxProcess,linuxKernel} from '../jobs/linux-machine.js';
import {mcuCTestJob} from '../jobs/mcu.js';
import {scriptSystemTestJob} from '../jobs/system.js';
import {testJob} from '../config/define.js';
import {execStep} from '../steps/system.js';
import {CautestError} from '../model/error.js';
import {staticProviderSources} from '../config/static-sources.js';
import {expandFilePatterns} from '../config/file-pattern.js';
import {JmakeBuildProvider} from './provider.js';
import type {JmakeContext} from './types.js';
export interface CtestDomain extends Omit<TestConfigInput,'jobs'> {jobs:readonly TestJob[]|((factory:ReturnType<typeof jobFactory>)=>readonly TestJob[]|Promise<readonly TestJob[]>)}
export function jobFactory(context:JmakeContext){
 const provider=new JmakeBuildProvider(context);
 return Object.freeze({...api,
  artifactBuildStep:(input:any)=>api.artifactBuildStep({...input,provider:input.provider??provider}),
  native:(input:any)=>input.artifact?nativeArtifactJob({...input,provider}):bridgeJob(nativeCTestJob(input),'native',input,context),
  kernel:(input:any)=>input.artifact?bridgeJob(kernelArtifactJob({...input,provider}),'kernel-artifact',input,context):bridgeJob(kernelCTestJob(input),'kernel',input,context),
  driver:(input:any)=>{
   if(input.guest&&typeof input.guest==='object'&&'target' in input.guest){
    if('tests' in input.guest)throw new CautestError('guest 不能同时配置 tests 和 target',{code:'config_error'});
    return bridgeJob(driverArtifactJob({...input,provider}),'driver-artifact',input,context);
   }
   return bridgeJob(driverAbiCTestJob(input),'driver',input,context);
  },
  linuxProcess:(input:any)=>bridgeJob(linuxProcess(input),'linux-process',input,context),
  linuxKernel:(input:any)=>bridgeJob(linuxKernel(input),'linux-kernel',input,context),
  mcu:(input:any)=>input.artifact?mcuArtifactJob({...input,provider}):bridgeJob(mcuCTestJob(input),'mcu',input,context),
  system:(input:any)=>{if(input.file)return scriptSystemTestJob(input);const {steps=[],...common}=input;return testJob({...common,policy:input.policy??{resultMode:'steps'},workflow:steps.map((step:any,index:number)=>execStep({name:step.name??'command-'+index,...step}))});},
  mcuProvider:(input:any)=>api.mcuProviderJob({...input,provider}),
  umlKernelEnvironment,
 });
}
export async function loadCtestDomain(context:JmakeContext,value:unknown):Promise<LoadedConfig>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new CautestError('jmake.js must export a plain ctest object',{code:'config_error'});
 const domain=value as CtestDomain,factory=jobFactory(context),jobs=typeof domain.jobs==='function'?await domain.jobs(factory):domain.jobs;
 if(!Array.isArray(jobs))throw new CautestError('ctest.jobs must return a TestJob array',{code:'config_error'});
 const root=path.join(context.paths.buildRoot,'.ctest');const config=testConfig({...domain,jobs:jobs.map(job=>bindSourceSteps(job,context)),defaults:{cacheDir:path.join(root,'cache'),workDir:path.join(root,'work'),generatedDir:path.join(root,'generated'),resultDir:path.join(root,'results'),...domain.defaults}});
 let file=path.join(context.paths.projectDir,'jmake.js');try{await access(file);}catch{file=path.join(context.paths.projectDir,'jmake.mjs');}
 for(const job of config.jobs)if(!getJobOrigin(job))setJobOrigin(job,{source:pathToFileURL(file).href,configPath:'ctest.jobs.'+job.id});
 const sources:string[]=[];if(await access(file).then(()=>true,()=>false))sources.push(...await staticProviderSources(file));for(const job of config.jobs)for(const step of job.workflow){const board=step.details.boardProvider as any;if(board){sources.push(...await staticProviderSources(path.resolve(board.projectRoot,board.module)));if(board.inputs?.length)sources.push(...(await expandFilePatterns(board.inputs.map((input:string)=>path.isAbsolute(input)?path.relative(board.projectRoot,input):input),{baseDir:board.projectRoot,label:'board.inputs'})).map((file:string)=>path.resolve(board.projectRoot,file)));}}
 const fingerprint=await calculateConfigHash(config,file,sources);return {config,path:file,dir:context.paths.projectDir,hash:fingerprint.hash,sources:fingerprint.sources};
}
const operations=new Set(['run','list','plan','describe','doctor','clean','session','help']);
const actionFlags=['list','plan','describe','doctor'];
const repeatOptions=new Set(['scope','env','tags','reporter','include','exclude','suite','case','parameter']);
// scope/env 保留出现次数交给 CTest 拒绝重复，避免 Core 单值覆盖隐藏非法输入。
export const commandOptions:Record<string,any>={
 'prepare-jobs':{type:'number',alias:'p',description:'跨 Job 同时准备的最大数量，默认 3，Job 内步骤保持串行'},
 jobs:{type:'number',alias:'j',description:'本次 CTest 全部编译的并行度，默认 JMAKE_CTEST_JOBS 或全部可用 CPU'},
 ...Object.fromEntries([...actionFlags,'verbose','all','results','cache','generated','work','fail-fast'].map(name=>[name,{type:'boolean'}])),
 ...Object.fromEntries(['profile','output-dir','role','step','suite-policy','target','socket','device','build-id',...repeatOptions].map(name=>[name,{type:'string',...(repeatOptions.has(name)?{repeatable:true}:{})}])),
 ...Object.fromEntries(['case-timeout','run-timeout','baud'].map(name=>[name,{type:'number'}])),
};
export async function runCtest(context:JmakeContext,domain:unknown):Promise<{code:number;data:unknown;stdout:string}>{
 const flags=actionFlags.filter(name=>context.options[name]);if(flags.length>1)throw new CautestError('CTest query operations are mutually exclusive',{code:'config_error'});
 const args=[...context.args],operation=flags[0]??(operations.has(args[0]??'')?args.shift()!:'run');
 const loaded=await loadCtestDomain(context,domain??(['session','help'].includes(operation)?{jobs:[]}:undefined));const argv=[operation,...args];
 for(const [name,value] of Object.entries(context.options)){if(name==='role'||actionFlags.includes(name)||value===undefined||value===false)continue;if(value===true)argv.push('--'+name);else for(const item of Array.isArray(value)?value:[value])argv.push('--'+name,String(item));}
 if(operation==='session'&&!context.options['output-dir'])argv.push('--output-dir',path.join(context.paths.buildRoot,'.ctest','results'));
 const provider=new JmakeBuildProvider(context);
 const prepareProcess=operation==='session'&&args[0]==='process'?async(step:any)=>{const target=context.options.target;if(typeof target!=='string')throw new CautestError('session process requires --target with a Jmake target ref',{code:'config_error'});const role=String(context.options.role??'executable'),receipt=await provider.build({target,role},step),selected=receipt.outputs.find(output=>output.role===role);if(!selected||!receipt.protocolBuildId)throw new CautestError('Process target lacks a confirmed role or CTP identity',{code:'build_error'});if(context.options['build-id']&&context.options['build-id']!==receipt.protocolBuildId)throw new CautestError('Process build ID conflicts with current receipt',{code:'build_error'});step.artifacts.publish({kind:'build-artifact',name:'process',path:selected.path,buildId:receipt.protocolBuildId,metadata:{receipt}});return {target:selected.path,buildId:receipt.protocolBuildId};}:undefined;
 let stdout='';const streams={stdout:{write(text:string){stdout+=text;if(!context.options.json)process.stdout.write(text);return true;}},stderr:process.stderr};
 const execute=()=>withJmakeScope(context,()=>runCli(argv,streams,{loadedConfig:loaded,signal:context.signal,...(prepareProcess?{prepareProcess}:{})}));const code=operation==='clean'?await context.withProjectLock(execute):await execute();
 let data:unknown={status:code===0?'success':context.signal.aborted?'cancelled':'failed',code};if(context.options.json&&stdout.trim())try{data=JSON.parse(stdout);}catch{throw new CautestError('CTest produced invalid JSON output',{code:'collect_error'});}
 return {code,data,stdout};
}
export const commands={ctest:{summary:'Run Native, Kernel, Driver, MCU and System tests from the ctest domain',configKey:'ctest',errorExitCode:3,options:commandOptions,async run(context:JmakeContext,domain:unknown){const result=await runCtest(context,domain);return {kind:'jmake.command-result',code:result.code,data:result.data};}}};
