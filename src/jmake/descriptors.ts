import type {TestJob,WorkflowStep} from '../config/schema/common.js';
import type {BuiltinKind} from './builtin.js';
const builds=new WeakMap<WorkflowStep,{kind:BuiltinKind;input:any;index:number;env:Readonly<Record<string,string>>}>();
/** Construction-only provenance survives standard fragment/composition without doing a build. */
export function markBuiltin(job:TestJob,kind:BuiltinKind,input:any):TestJob{job.workflow.forEach((step,index)=>{if(step.phase==='build')builds.set(step,{kind,input,index,env:job.env});});return job;}
export const builtinStep=(step:WorkflowStep)=>builds.get(step);

export function inheritBuiltinStep(original:WorkflowStep,copy:WorkflowStep):WorkflowStep{const provenance=builds.get(original);if(provenance)builds.set(copy,provenance);return copy;}
