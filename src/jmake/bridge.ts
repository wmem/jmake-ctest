import {machineEnvironmentValue} from '../linux-machine/environment.js';
import {builtinStep} from './descriptors.js';
import {ctestBuildJobs,currentCTestJobs} from '../build/jobs.js';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {testJob} from '../config/define.js';
import {expandFilePatterns} from '../config/file-pattern.js';
import {environmentValue} from '../jobs/kernel.js';
import {defineStep} from '../workflow/step.js';
import {CautestError,serializeError} from '../model/error.js';
import type {StepExecutionContext,TestJob,WorkflowStep} from '../config/schema/common.js';
import type {Artifact} from '../workflow/lifecycle.js';
import type {JmakeContext,JmakeTarget} from './types.js';
import {receiptFor} from './provider.js';
import {withBuildOutput} from './build-output.js';
import {builtin,decode,encode,type BuiltinDescription,type BuiltinKind} from './builtin.js';
const helper=fileURLToPath(new URL('./build-worker.js',import.meta.url));
const kinds=new Set(['nativeCompile','kernelBuild','busyboxBuild','kernelModuleBuild','generatedKernelTestModule','driverGuestCTestBuild','umlGuestProgramBuild','umlRootfsBuild','mcuFirmwareBuild','kernelArtifactContext','linuxAgentBuild','linuxProgramCopy']);
export interface ActionManifest {jobs?:number;description:BuiltinDescription;index:number;step:{kind:string;name:string};state:Array<[string,unknown]>;artifacts:readonly Artifact[];jobEnv:Record<string,string>;project:StepExecutionContext['project'];cTestRun?:StepExecutionContext['cTestRun'];root:string;outputs:Record<string,string>;buildRoot:string;allowedRoots:string[]}
function safe(value:string){return value.replace(/[^A-Za-z0-9_.-]/g,'_');}
function description(kind:BuiltinKind,input:any):BuiltinDescription {const result={...input};delete result.provider;if(result.kernelEnvironment)result.kernelEnvironment={...environmentValue(result.kernelEnvironment)};if(kind.startsWith('linux-')&&result.machine)result.machine={...machineEnvironmentValue(result.machine)};if(kind==='linux-process'&&result.result?.adapter==='custom'){result.result={...result.result};delete result.result.parse;}if(kind==='mcu')delete result.board;return {kind,input:result};}
function customRoots(input:any,project:string):string[]{const roots:string[]=[];function visit(value:any,parent=''){if(!value||typeof value!=='object'||Array.isArray(value))return;for(const [key,item]of Object.entries(value)){if(typeof item==='string'&&((parent==='cache'&&key==='directory')||key==='generatedDir'))roots.push(path.resolve(project,item));else visit(item,key);}}visit(input);return roots;}
async function rolePlan(root:string,step:WorkflowStep,input:any,context:StepExecutionContext):Promise<Record<string,string>>{
 const outputs:Record<string,string>={state:path.join(root,'state.json'),'ctest-info':path.join(root,'ctest-info.json'),log:path.join(root,'build.log')};
 switch(step.kind){
 case 'nativeCompile':outputs.primary=path.join(root,'target');if(input.coverage){const tests=await expandFilePatterns(input.tests,{baseDir:context.project.configDir,label:'tests'}),sources=input.sources?await expandFilePatterns(input.sources,{baseDir:context.project.configDir,label:'sources'}):[];for(let i=0;i<tests.length+sources.length+6;i++)outputs['gcov-note-'+i]=path.join(root,'notes','source_'+i+'.gcno');}break;
 case 'kernelBuild':outputs.primary=path.join(root,'kernel');outputs.config=path.join(root,'kernel.config');outputs.symvers=path.join(root,'kernel.symvers');outputs.release=path.join(root,'kernel.release');break;
 case 'busyboxBuild':outputs.primary=path.join(root,'busybox');break;
 case 'kernelModuleBuild':case 'generatedKernelTestModule':outputs.primary=path.join(root,'module.ko');outputs.ko=outputs.primary;outputs.symbols=path.join(root,'Module.symvers');outputs.order=path.join(root,'modules.order');break;
 case 'linuxAgentBuild':case 'linuxProgramCopy':case 'driverGuestCTestBuild':case 'umlGuestProgramBuild':outputs.primary=path.join(root,'guest');break;
 case 'umlRootfsBuild':outputs.primary=path.join(root,'rootfs.cpio');break;
 case 'mcuFirmwareBuild':outputs.primary=path.join(root,'firmware'+path.extname(input.firmware.output??input.firmware.file??''));break;
 case 'kernelArtifactContext':outputs.primary=path.join(root,'kernel-context.json');break;
 default:throw new CautestError('Unsupported standard build Step bridge: '+step.kind,{code:'config_error'});
 }return outputs;
}
async function execute(core:JmakeContext,description:BuiltinDescription,index:number,step:WorkflowStep,context:StepExecutionContext){
 const isolated=context.job.prepareThrough==='build'&&core.isolateBuild!==undefined;
 if(isolated)core=core.isolateBuild!('ctest.'+context.job.id);
 context.signal.throwIfAborted();const name=safe('ctest.'+context.job.id+'.'+step.kind+'.'+step.name),root=path.join(core.paths.buildRoot,'.ctest','built',safe(context.job.id),safe(step.kind+'-'+step.name));let roles:Record<string,string>={};
 const target:JmakeTarget={resolve:async()=>{
  roles=await rolePlan(root,step,description.input,context);
  const manifest:ActionManifest={...(currentCTestJobs()===undefined?{}:{jobs:currentCTestJobs()!}),description,index,step:{kind:step.kind,name:step.name},state:[...context.state].filter(([key])=>key==='kernelOutput'||key==='busybox'||/^(?:module|guest|native|firmware|image|cautest|jmake):/.test(key)),artifacts:context.artifacts.list().map(artifact=>({...artifact,metadata:{}})),jobEnv:{...context.job.env},project:context.project,...(context.cTestRun?{cTestRun:context.cTestRun}:{}),root,outputs:roles,buildRoot:core.paths.buildRoot,allowedRoots:[core.paths.buildRoot,context.project.cacheDir,context.project.workDir,context.project.generatedDir,...customRoots(description.input,context.project.configDir)]};
  const encoded=Buffer.from(encode(manifest)).toString('base64'),chunks=encoded.match(/.{1,24000}/g)??[],file=path.join(root,'action.json');
  return {outputs:[...new Set(Object.values(roles))],artifacts:roles,metadata:{ctest:{infoRole:'ctest-info',sourceBuild:true,kind:description.kind,step:step.kind}},rules:[{inputs:[helper],outputs:[file],command:[process.execPath,helper,'--manifest',file,...chunks],restat:true,producerKey:'jmake-ctest:'+name+':manifest'},{inputs:[file,helper],outputs:[...new Set(Object.values(roles))],command:[process.execPath,helper,'--run',file],always:true,restat:true,description:'CTest '+step.kind+' '+step.name,producerKey:'jmake-ctest:'+name+':action'}]};
 }};
 try{
  const build=async()=>{
   const signal=AbortSignal.any([core.signal,context.signal]),jobs=await ctestBuildJobs(context.project.configDir);const result=await withBuildOutput(context,name,onOutput=>core.buildTransient({[name]:target},[name],{signal,onOutput,jobs}));signal.throwIfAborted();const receipt=await receiptFor(result,{target:name},core);signal.throwIfAborted();
   const snapshot=decode(await readFile(roles.state!,'utf8'));for(const [key,value]of snapshot.state)context.state.set(key,value);for(const artifact of snapshot.artifacts)if(!context.artifacts.has(artifact.kind,artifact.name))context.artifacts.publish(artifact);
   const directory=path.join(context.project.resultDir,context.job.id);await mkdir(directory,{recursive:true});const receiptFile=path.join(directory,'receipt-'+safe(step.kind+'-'+step.name)+'.json');await writeFile(receiptFile,JSON.stringify(receipt,null,2)+'\n');context.artifacts.publish({kind:'build-receipt',name:step.kind+'-'+step.name,path:receiptFile,metadata:{requestId:receipt.requestId,instanceKey:receipt.instanceKey}});
   context.artifacts.publish({kind:'log',name:'build-'+step.kind+'-'+step.name,path:roles.log!});return snapshot.result;
  };
  return await (isolated?build():core.withProjectLock(build));
 }catch(cause){
  const text=roles.log?await readFile(roles.log,'utf8').catch(()=>''):'';
  throw new CautestError('Jmake source build failed in '+step.kind+'/'+step.name+': '+(cause instanceof Error?cause.message:String(cause)),{code:'build_error',cause,details:{result:(cause as any)?.result??(cause as CautestError)?.details,step:step.kind,log:text,cause:serializeError(cause)}});
 }
}
/** Keep the original factory and Runtime; only build Steps cross the full Core request boundary. */
export function bridgeJob(job:TestJob,kind:BuiltinKind,input:any,core:JmakeContext):TestJob{
 const desc=description(kind,input);return testJob({...job,workflow:job.workflow.map((step,index)=>step.phase==='build'&&kinds.has(step.kind)?defineStep({kind:step.kind,name:step.name,phase:'build',details:{...step.details,provider:'jmake-transient'},...(step.timeoutMs===undefined?{}:{timeoutMs:step.timeoutMs}),execute:context=>execute(core,desc,index,step,context)}):step)});
}

/** Bind raw imported standard factories and composed source workflows as well as factory aliases. */
export function bindSourceSteps(job:TestJob,core:JmakeContext):TestJob{
 return testJob({...job,workflow:job.workflow.map(step=>{const source=builtinStep(step);if(!source||!kinds.has(step.kind))return step;const desc=description(source.kind,source.input);return defineStep({kind:step.kind,name:step.name,phase:'build',details:{...step.details,provider:'jmake-transient'},...(step.timeoutMs===undefined?{}:{timeoutMs:step.timeoutMs}),execute:context=>execute(core,desc,source.index,step,{...context,job:{...context.job,env:{...source.env,...context.job.env}}})});})});
}

/** Static target form of the same original Native/MCU source builder. No build occurs in resolve. */
export function sourceTarget(kind:'native'|'mcu',input:any):JmakeTarget{
 return {resolve:async(ctx:any)=>{
  const projectDir=ctx.paths.projectDir,buildRoot=ctx.paths.buildRoot;
  const id=input.id??ctx.name,desc=description(kind,{...input,id});
  const original=builtin(desc),step=original.workflow.find(step=>step.phase==='build'&&kinds.has(step.kind));if(!step)throw Error('Source target has no build Step');
  const root=path.join(ctx.paths.targetDir,'ctest'),project={configDir:projectDir,cacheDir:path.join(buildRoot,'.ctest','cache'),workDir:path.join(buildRoot,'.ctest','work'),generatedDir:path.join(buildRoot,'.ctest','generated'),resultDir:root};
  const context={project} as StepExecutionContext,roles=await rolePlan(root,step,desc.input,context);if(kind==='native')roles.executable=roles.primary!;else roles.firmware=roles.primary!;
  const manifest:ActionManifest={...((currentCTestJobs()??ctx.jobs)===undefined?{}:{jobs:currentCTestJobs()??ctx.jobs}),description:desc,index:original.workflow.indexOf(step),step:{kind:step.kind,name:step.name},state:[],artifacts:[],jobEnv:{...original.env},project,root,outputs:roles,buildRoot,allowedRoots:[buildRoot,...customRoots(desc.input,projectDir)]};
  const file=path.join(root,'action.json'),chunks=Buffer.from(encode(manifest)).toString('base64').match(/.{1,24000}/g)??[],producer='jmake-ctest:target:'+ctx.name+':'+(ctx.profile??'base');
  return {outputs:[...new Set(Object.values(roles))],artifacts:roles,metadata:{ctest:{infoRole:'ctest-info',sourceBuild:true,kind}},rules:[{inputs:[helper],outputs:[file],command:[process.execPath,helper,'--manifest',file,...chunks],restat:true,producerKey:producer+':manifest'},{inputs:[file,helper],outputs:[...new Set(Object.values(roles))],command:[process.execPath,helper,'--run',file],always:true,restat:true,producerKey:producer+':action'}]};
 }};
}
