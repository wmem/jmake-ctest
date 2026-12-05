import {nativeCTestJob} from '../jobs/native.js';
import {kernelCTestJob,umlKernelEnvironment} from '../jobs/kernel.js';
import {driverAbiCTestJob} from '../jobs/driver.js';
import {mcuCTestJob} from '../jobs/mcu.js';
import {kernelArtifactJob,driverArtifactJob} from '../jobs/kernel-artifact.js';
import {linuxProcess,linuxKernel} from '../jobs/linux-machine.js';
import {linuxMachineEnvironment} from '../linux-machine/environment.js';
import type {TestJob} from '../config/schema/common.js';
export type BuiltinKind='native'|'kernel'|'driver'|'mcu'|'kernel-artifact'|'driver-artifact'|'linux-process'|'linux-kernel';
export interface BuiltinDescription {kind:BuiltinKind;input:Record<string,any>}
export function builtin(description:BuiltinDescription):TestJob {
 const input={...description.input};if(input.kernelEnvironment)input.kernelEnvironment=umlKernelEnvironment(input.kernelEnvironment);
 if(description.kind.startsWith('linux-')&&input.machine)input.machine=linuxMachineEnvironment(input.machine);
 if(description.kind==='linux-process'&&input.result?.adapter==='custom')input.result={...input.result,parse:()=>{throw Error('构建 worker 不执行运行结果解析器');}};
 const unavailable={async build(){throw Error('The source-build worker must not invoke an external BuildProvider');}};
 switch(description.kind){case 'linux-process':return linuxProcess(input as any);case 'linux-kernel':return linuxKernel(input as any);case 'native':return nativeCTestJob(input as any);case 'kernel':return kernelCTestJob(input as any);case 'driver':return driverAbiCTestJob(input as any);case 'mcu':return mcuCTestJob(input as any);case 'kernel-artifact':return kernelArtifactJob({...input,provider:unavailable} as any);case 'driver-artifact':return driverArtifactJob({...input,provider:unavailable} as any);}
}
export function encode(value:unknown):string{return JSON.stringify(value,(_key,item)=>item instanceof Map?{$ctestMap:[...item]}:item);}
export function decode(text:string):any{return JSON.parse(text,(_key,item)=>item&&typeof item==='object'&&Array.isArray(item.$ctestMap)?new Map(item.$ctestMap):item);}
