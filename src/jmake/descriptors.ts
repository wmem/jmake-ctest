import type {TestJob,WorkflowStep} from '../config/schema/common.js';
import type {BuiltinKind} from './builtin.js';
const builds=new WeakMap<WorkflowStep,{kind:BuiltinKind;input:any;index:number}>();
/** Construction-only provenance survives standard fragment/composition without doing a build. */
export function markBuiltin(job:TestJob,kind:BuiltinKind,input:any):TestJob{job.workflow.forEach((step,index)=>{if(step.phase==='build')builds.set(step,{kind,input,index});});return job;}
export const builtinStep=(step:WorkflowStep)=>builds.get(step);
