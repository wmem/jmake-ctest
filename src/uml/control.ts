import type {ChildProcess} from 'node:child_process';
import type {AgentControlChannel} from '../protocol/agent-channel.js';
export {AgentControlChannel as UmlControlChannel} from '../protocol/agent-channel.js';
export interface UmlRuntimeResource { readonly child:ChildProcess; readonly control:AgentControlChannel; readonly stdout:Buffer[]; readonly stderr:Buffer[]; readonly buildId:string; readonly stop:()=>Promise<void> }
