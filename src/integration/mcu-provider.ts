import path from 'node:path';
import * as api from '../config/index.js';
import {pathToFileURL} from 'node:url';
import {CautestError} from '../model/error.js';
import {mcuCTestJob} from '../jobs/mcu.js';
import {mcuArtifactJob,type ArtifactJobInput} from '../jobs/artifact.js';
import {testJob} from '../config/define.js';
import {defineStep,stepExecutor} from '../workflow/step.js';
import {physicalResourceStep} from './resource-lock.js';
import type {McuBoardAdapter,McuCTestJobInput,StepExecutionContext,TestJob} from '../config/schema/index.js';
import type {ArtifactRef,BuildProvider} from '../artifacts/index.js';
export interface McuBoardProvider {
 readonly module:string; readonly export?:string; readonly projectRoot:string;
 readonly resourceId:string; readonly ownership?:'owned'|'borrowed';
 readonly options?:Readonly<Record<string,unknown>>; readonly inputs?:readonly string[];
 readonly lockTimeoutMs?:number;
}
/** Module loading and hardware creation happen only during provision, after the resource lock. */
export function lazyMcuBoard(resource:McuBoardProvider,signal:()=>AbortSignal|undefined):McuBoardAdapter {
 let adapter:McuBoardAdapter|undefined;
 const close=async()=>{const current=adapter;adapter=undefined;await current?.close?.();};
 const loaded=()=>{if(!adapter)throw new CautestError('Board was not initialized',{code:'provision_error'});return adapter;};
 return {
  async flash(artifact){
   let created:unknown;
   try{const module=await import(pathToFileURL(path.resolve(resource.projectRoot,resource.module)).href);const factory=module[resource.export??'create'];if(typeof factory!=='function')throw Error('Board provider export is not a function');created=await factory({projectRoot:resource.projectRoot,options:resource.options??{},signal:signal(),api});}
   catch(cause){throw new CautestError('Board provider '+resource.module+' failed',{code:'config_error',cause});}
   if(typeof created!=='object'||created===null||!['flash','reset','openTransport'].every(key=>typeof (created as Record<string,unknown>)[key]==='function')){
    if(resource.ownership!=='borrowed'&&typeof created==='object'&&created!==null&&'close' in created&&typeof created.close==='function')await created.close();
    throw new CautestError('Board provider must implement flash/reset/openTransport',{code:'config_error'});
   }
   adapter=created as McuBoardAdapter;
   if(signal()?.aborted){if(resource.ownership!=='borrowed')await close();signal()?.throwIfAborted();}
   signal()?.throwIfAborted();await adapter.flash(artifact);
  },async reset(){return await loaded().reset();},async openTransport(options){return await loaded().openTransport(options);},close,
 };
}
export type McuProviderJobInput=Omit<McuCTestJobInput,'board'|'firmware'>&{
 readonly board:McuBoardProvider; readonly firmware?:McuCTestJobInput['firmware'];
 readonly artifact?:ArtifactRef; readonly provider?:BuildProvider;
 readonly context?:ArtifactJobInput['context']; readonly buildTimeoutMs?:number;
};
/** Preserve lazy module provenance, exclusive ownership and all original MCU runtime steps. */
export function mcuProviderJob(input:McuProviderJobInput):TestJob{
 const {board,artifact,provider,context,buildTimeoutMs,firmware,...common}=input;let active:StepExecutionContext|undefined;
 const bound={...common,board:{kind:'external' as const,adapter:lazyMcuBoard(board,()=>active?.signal),ownership:board.ownership??'owned'}};
 const options={onProvision(ctx:StepExecutionContext){active=ctx;}};
 let job:TestJob;
 if(artifact){if(!provider)throw new CautestError('Artifact MCU requires a BuildProvider',{code:'config_error'});job=mcuArtifactJob({...bound,artifact,provider,...(context===undefined?{}:{context}),...(buildTimeoutMs===undefined?{}:{buildTimeoutMs})},options);}
 else{if(!firmware)throw new CautestError('MCU requires firmware or artifact',{code:'config_error'});job=mcuCTestJob({...bound,firmware},options);}
 const lock=physicalResourceStep({name:common.id,resourceId:board.resourceId,...(board.lockTimeoutMs===undefined?{}:{timeoutMs:board.lockTimeoutMs})});
 job=testJob({...job,workflow:job.workflow.map(step=>step.kind==='mcuBoardStart'?defineStep({kind:step.kind,name:step.name,phase:step.phase,details:{...step.details,boardProvider:board},execute:stepExecutor(step)}):step)});
 const boundary=job.workflow.findIndex(step=>step.phase==='provision');return testJob({...job,workflow:[...job.workflow.slice(0,boundary),lock,...job.workflow.slice(boundary)]});
}
