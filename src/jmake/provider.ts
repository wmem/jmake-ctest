import {ctestBuildJobs} from '../build/jobs.js';
import path from 'node:path';
import {withBuildOutput} from './build-output.js';
import {signCurrentReceipt} from './scope.js';
import {lstat,mkdir,readFile,realpath,rename,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {CautestError,serializeError} from '../model/error.js';
import {stableSerialize} from '../cache/fingerprint.js';
import {resolveArtifact,type ArtifactReceipt,type ArtifactRef,type BuildProvider,type BuildContext} from '../artifacts/index.js';
import type {StepExecutionContext} from '../config/schema/common.js';
import type {JmakeBuildResult,JmakeContext,JmakeInstanceResult} from './types.js';
export interface NormalizedArtifact {name:string;profile?:string|null;role:string;ref:JmakeRefValue;requested:string}
type JmakeRefValue={target:string;profile?:string|null};
function fail(message:string,details?:unknown):never {throw new CautestError(message,{code:'build_error',...(details===undefined?{}:{details})});}
export function normalizeArtifact(ref:ArtifactRef):NormalizedArtifact {
 if(!ref||typeof ref.target!=='string')fail('Artifact target is required');const parts=ref.target.split(':');
 if(parts.length>2||!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(parts[0]??''))fail('Invalid Jmake target reference: '+ref.target);
 const shorthand=parts.length===2?(parts[1]||null):undefined;
 if(ref.profile!==undefined&&shorthand!==undefined&&ref.profile!==shorthand)fail('Conflicting artifact target/profile: '+ref.target);
 const profile=ref.profile===undefined?shorthand:ref.profile;if(profile!==undefined&&profile!==null&&!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(profile))fail('Invalid artifact profile');
 if(ref.role!==undefined&&ref.output!==undefined&&ref.role!==ref.output)fail('Conflicting artifact role/output');const role=ref.role??ref.output??'primary';
 if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(role))fail('Invalid artifact role: '+role);
 return {name:parts[0]!,...(profile===undefined?{}:{profile}),role,ref:{target:parts[0]!,...(profile===undefined?{}:{profile})},requested:ref.target};
}
function instanceFor(result:JmakeBuildResult,ref:NormalizedArtifact,core:JmakeContext):JmakeInstanceResult {
 if(typeof result.requestId!=='string'||!result.requestId||result.status!=='success')fail('Jmake request did not succeed',result);
 let selectedKey:string|undefined;if(ref.profile===undefined)try{selectedKey=core.target?.(ref.ref).key;}catch{/* Transient targets are intentionally absent from the root Registry. */}
 const candidates=result.instances.filter(item=>item.name===ref.name&&(ref.profile===undefined||item.profile===ref.profile)&&(selectedKey===undefined||item.key===selectedKey));
 if(candidates.length!==1)fail('Current request did not resolve exactly one requested target/profile',result);
 const instance=candidates[0]!;if(instance.files!=='success'||instance.lifecycle!=='success')fail('Jmake instance files/lifecycle did not succeed',result);return instance;
}
async function atomic(file:string,value:unknown){await mkdir(path.dirname(file),{recursive:true});const temp=file+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(value,null,2)+'\n');await rename(temp,file);}
/** Sign only the passed public Context's successful current request and confirmed role. */
export async function receiptFor(result:JmakeBuildResult,ref:ArtifactRef,core:JmakeContext):Promise<ArtifactReceipt> {
 const normalized=normalizeArtifact(ref),instance=instanceFor(result,normalized,core);
 if(path.resolve(result.projectDir)!==path.resolve(core.paths.projectDir)||path.resolve(result.buildRoot)!==path.resolve(core.paths.buildRoot))fail('Current Jmake request context does not match the command Context',result);
 const selected=instance.artifacts[normalized.role];if(typeof selected!=='string')fail('Current request is missing artifact role '+normalized.role,result);
 const outputs=[];for(const [role,file] of Object.entries(instance.artifacts)) {
  if(!path.isAbsolute(file)||!file.startsWith(path.resolve(result.buildRoot)+path.sep)||path.normalize(file)!==file)fail('Artifact role is outside the current managed build root: '+file,result);
  const edges=result.edges.filter(edge=>edge.outputs.includes(file));if(edges.length!==1||edges[0]!.status!=='success')fail('Artifact role is not covered by a successful current file edge: '+role,result);
  if(await realpath(file).catch(()=>undefined)!==file)fail('Current artifact path contains an alias: '+file,result);
  const info=await lstat(file).catch(cause=>{throw new CautestError('Current artifact is inaccessible: '+file,{code:'build_error',cause,details:result});});if(!info.isFile())fail('Current artifact is not a regular file: '+file,result);
  outputs.push({role,path:file,size:info.size});
 }
 let metadata=instance.metadata?.ctest??{};
 const infoRole=metadata.infoRole??(instance.artifacts['ctest-info']?'ctest-info':undefined);
 if(infoRole!==undefined){const info=outputs.find(output=>output.role===infoRole);if(!info)fail('Missing current producer metadata role '+String(infoRole),result);metadata={...metadata,...JSON.parse(await readFile(info.path,'utf8'))};}
 const triple=instance.metadata?.c?.toolchain?.target;const context:BuildContext={projectRoot:path.resolve(result.projectDir),buildDir:path.resolve(result.buildRoot),plat:String(metadata.plat??(typeof triple==='string'&&triple.includes('none-eabi')?'cross':process.platform)),arch:String(metadata.arch??instance.metadata?.linux?.arch??triple??(process.arch==='x64'?'x86_64':process.arch)),mode:instance.profile??'base'};
 const protocolBuildId=metadata.protocolBuildId??instance.metadata?.protocolBuildId;
 const sources=metadata.sourceFiles??instance.metadata?.sourceFiles;
 if(sources!==undefined&&(!Array.isArray(sources)||sources.some((file:unknown)=>typeof file!=='string')))fail('Invalid current producer sourceFiles',result);
 const receipt:ArtifactReceipt={schemaVersion:2,kind:'cautest.artifact-receipt',target:ref.target,context,requestId:result.requestId,instanceKey:instance.key,profile:instance.profile,requestStatus:'success',files:'success',lifecycle:'success',outputs,...(protocolBuildId===undefined?{}:{protocolBuildId:String(protocolBuildId)}),...(sources===undefined?{}:{sourceFiles:sources.map((file:string)=>path.resolve(result.projectDir,file))}),producerMetadata:instance.metadata??{}};
 await resolveArtifact(receipt,{...ref,output:normalized.role},undefined,false);signCurrentReceipt(receipt,outputs.map(output=>output.path));return Object.freeze(receipt);
}
export class JmakeBuildProvider implements BuildProvider {
 readonly #builds=new Map<string,Promise<{receipt:ArtifactReceipt;result:JmakeBuildResult}>>();readonly #environments=new Map<string,string>();
 readonly context:JmakeContext;
 constructor(context:JmakeContext){this.context=context;}
 async build(ref:ArtifactRef,step:StepExecutionContext,options?:{parameters?:Readonly<Record<string,unknown>>}):Promise<ArtifactReceipt>{
  return (await this.buildWithResult(ref,step,options)).receipt;
 }
 /** 组合构建入口保留本次完整结果，依赖产物仍须逐个签发和校验 receipt。 */
 async buildWithResult(ref:ArtifactRef,step:StepExecutionContext,options?:{parameters?:Readonly<Record<string,unknown>>}):Promise<{receipt:ArtifactReceipt;result:JmakeBuildResult}>{
  step.signal.throwIfAborted();this.context.signal.throwIfAborted();const normalized=normalizeArtifact(ref),key=stableSerialize([ref.target,normalized.profile===undefined?'@default':normalized.profile,options?.parameters??null]);const env=stableSerialize(step.job.env),previous=this.#environments.get(key);
  if(previous!==undefined&&previous!==env)fail('Conflicting build environment in one CTest batch; use explicit target profiles');this.#environments.set(key,env);
  let pending=options?.parameters?undefined:this.#builds.get(key);if(!pending){pending=this.context.withProjectLock(async()=>{
   const signal=AbortSignal.any([this.context.signal,step.signal]),jobs=await ctestBuildJobs(step.project.configDir??this.context.paths.projectDir);let result:JmakeBuildResult;
   try{result=await withBuildOutput(step,ref.target,onOutput=>this.context.build([normalized.ref],{signal,onOutput,jobs,...(options?.parameters?{parameters:options.parameters}:{})}));}catch(cause){const result=(cause as {result?:unknown})?.result;throw new CautestError('Current Jmake build failed for '+ref.target+': '+(cause instanceof Error?cause.message:String(cause)),{code:'build_error',cause,details:{result,cause:serializeError(cause)}});}
   signal.throwIfAborted();const receipt=await receiptFor(result,ref,this.context);signal.throwIfAborted();return {receipt,result};
  });if(!options?.parameters)this.#builds.set(key,pending);}
  const built=await pending,{receipt}=built;step.signal.throwIfAborted();this.context.signal.throwIfAborted();await resolveArtifact(receipt,{...ref,output:normalized.role},undefined,false);
  await atomic(path.join(step.project.resultDir,step.job.id,'receipt-'+ref.target.replace(/[^A-Za-z0-9_.-]/g,'-')+'.json'),receipt);return built;
 }
}
