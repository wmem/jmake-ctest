import {mkdir} from 'node:fs/promises';
import {openSync,writeSync,closeSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import type {StepExecutionContext} from '../config/schema/common.js';
import type {JmakeBuildOptions} from './types.js';

/** 完整输出流式落盘，终端显示由 CTest 进度管理器决定。 */
export async function withBuildOutput<T>(context:StepExecutionContext,label:string,run:(onOutput:NonNullable<JmakeBuildOptions['onOutput']>)=>Promise<T>):Promise<T>{
 const name='core-build-'+label.replace(/[^A-Za-z0-9_.-]/g,'-').slice(0,120)+'-'+randomUUID();
 const directory=path.join(context.project.resultDir,context.job.id);await mkdir(directory,{recursive:true});
 const file=path.join(directory,name+'.log'),fd=openSync(file,'wx',0o600);
 try{
  context.artifacts.publish({kind:'log',name,path:file});
  return await run((channel,text)=>{const bytes=Buffer.from(text);let offset=0;while(offset<bytes.length)offset+=writeSync(fd,bytes,offset,bytes.length-offset);if(!context.signal.aborted)context.output(channel,text);});
 }
 catch(error){if(!context.signal.aborted)context.output('stderr','\n完整构建日志：'+file+'\n');throw error;}
 finally{closeSync(fd);}
}
