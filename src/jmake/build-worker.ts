import {appendFile,chmod,copyFile,mkdir,readFile,rename,rm,stat,utimes,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {builtin,decode,encode} from './builtin.js';
import type {ActionManifest} from './bridge.js';
import {stepExecutor} from '../workflow/step.js';
import {ArtifactStore,ResourceStore,ResultRecorder} from '../workflow/lifecycle.js';
import {EventRecorder} from '../workflow/events.js';
import {withBuildTransaction} from './transaction.js';
import {fileState,writeChanged} from '../cache/file-state.js';
import {serializeError} from '../model/error.js';
async function atomic(file:string,text:string){await mkdir(path.dirname(file),{recursive:true});const temp=file+'.tmp-'+process.pid;await writeFile(temp,text);await rename(temp,file);}
async function publishCopy(source:string,target:string,root:string){
 const record=path.join(root,'.publication.json'),states=decode(await readFile(record,'utf8').catch(()=>'{}'));const input=await fileState(source),current=await fileState(target).catch(()=>undefined),old=states[target];
 if(!old||encode(old.source)!==encode(input)||encode(old.dest)!==encode(current)){await mkdir(path.dirname(target),{recursive:true});await copyFile(source,target);await chmod(target,input.mode);const s=await stat(source);await utimes(target,s.atime,s.mtime);}
 states[target]={source:input,dest:await fileState(target)};await atomic(record,encode(states)+'\n');
}
async function run(manifest:ActionManifest){
 await mkdir(manifest.root,{recursive:true});const job=builtin(manifest.description),state=new Map(manifest.state),artifacts=new ArtifactStore();for(const item of manifest.artifacts)artifacts.publish(item);
 const step=job.workflow[manifest.index];if(!step||step.kind!==manifest.step.kind||step.name!==manifest.step.name)throw Error('Source factory build Step identity changed');
 const signal=new AbortController().signal,events=new EventRecorder(),deferred:Array<()=>unknown|Promise<unknown>>=[];const before=new Set(artifacts.list().map(item=>item.kind+':'+item.name));
 const log=manifest.outputs.log!;await writeFile(log,'');let logQueue=Promise.resolve();
 const context={job:{...job,env:manifest.jobEnv},signal,state,artifacts,project:manifest.project,resources:new ResourceStore(job.id),results:new ResultRecorder(),events,...(manifest.cTestRun?{cTestRun:manifest.cTestRun}:{}),defer:(callback:()=>unknown|Promise<unknown>)=>deferred.push(callback),output:(channel:'stdout'|'stderr',text:string)=>{process.stderr.write(text);logQueue=logQueue.then(()=>appendFile(log,'['+channel+'] '+text));}};
 let result;try{result=await withBuildTransaction(path.join(manifest.root,'.inflight.json'),manifest.allowedRoots,signal,async()=>stepExecutor(step)(context));}catch(error){await logQueue;await appendFile(log,JSON.stringify(serializeError(error))+'\n');throw error;}finally{await logQueue;for(const callback of deferred.reverse())await callback();}
 const added=artifacts.list().filter(item=>!before.has(item.kind+':'+item.name));const expected=manifest.outputs;let selected=added.find(item=>item.kind===(step.kind==='nativeCompile'?'native-test':step.kind==='kernelBuild'?'uml-kernel':step.kind==='busyboxBuild'?'busybox':['kernelModuleBuild','generatedKernelTestModule'].includes(step.kind)?'kernel-module':['driverGuestCTestBuild','umlGuestProgramBuild'].includes(step.kind)?'guest-program':step.kind==='umlRootfsBuild'?'uml-image':step.kind==='mcuFirmwareBuild'?'mcu-firmware':'kernel-context'));
 if(!selected)throw Error('Original build Step did not publish its required artifact: '+step.kind);
 const original=selected.path;await publishCopy(original,expected.primary!,manifest.root);
 const metadata=selected.metadata as Record<string,any>;let sourceFiles:string[]=[];
 if(step.kind==='nativeCompile'){
  const value=state.get('native:'+step.name) as any;sourceFiles=value.sources.map((file:string)=>path.resolve(manifest.project.configDir,file));
  for(const [role,file]of Object.entries(expected))if(role.startsWith('gcov-note-'))await publishCopy(path.join(value.objectDir,'source_'+role.slice(10)+'.gcno'),file,manifest.root);
  const notes=expected['gcov-note-0']?path.dirname(expected['gcov-note-0']):value.objectDir;state.set('native:'+step.name,{...value,path:expected.primary,objectDir:notes});
 }else if(step.kind==='kernelBuild'){
  const output=String(state.get('kernelOutput'));await publishCopy(path.join(output,'.config'),expected.config!,manifest.root);await publishCopy(path.join(output,'Module.symvers'),expected.symvers!,manifest.root);await publishCopy(path.join(output,'include/config/kernel.release'),expected.release!,manifest.root);state.set('jmake:kernel-path',expected.primary);
 }else if(step.kind==='busyboxBuild'){state.set('busybox',{...(state.get('busybox') as any),path:expected.primary});}
 else if(['kernelModuleBuild','generatedKernelTestModule'].includes(step.kind)){
  const value=state.get('module:'+selected.name) as any;await publishCopy(value.symbols,expected.symbols!,manifest.root);await publishCopy(value.modulesOrder,expected.order!,manifest.root);state.set('module:'+selected.name,{...value,module:expected.primary,symbols:expected.symbols,modulesOrder:expected.order});
 }else if(['driverGuestCTestBuild','umlGuestProgramBuild'].includes(step.kind)){
  const value=state.get('guest:'+selected.name) as any;state.set('guest:'+selected.name,{...value,path:expected.primary});sourceFiles=(manifest.description.input.guest?.tests??[]).filter((file:any)=>typeof file==='string').map((file:string)=>path.resolve(manifest.project.configDir,file));
 }else if(step.kind==='umlRootfsBuild'){
  const value=state.get('image:'+step.name) as any;state.set('image:'+step.name,{...value,rootfsPath:expected.primary,kernelPath:state.get('jmake:kernel-path')??value.kernelPath});
 }else if(step.kind==='mcuFirmwareBuild'){const key='firmware:'+step.name;sourceFiles=((state.get(key) as any)?.sourceFiles??[]);state.set(key,{...(state.get(key) as any),path:expected.primary});}
 else if(step.kind==='kernelArtifactContext'){state.set('cautest:kernel-context-file',expected.primary);}
 const publishedMetadata={...metadata,...(['kernelModuleBuild','generatedKernelTestModule'].includes(step.kind)?{symbols:expected.symbols,modulesOrder:expected.order}:{}),...(step.kind==='umlRootfsBuild'?{kernelPath:state.get('jmake:kernel-path')??metadata.kernelPath,rootfsPath:expected.primary}:{}),...(step.kind==='nativeCompile'&&expected['gcov-note-0']?{objectDir:path.dirname(expected['gcov-note-0'])}:{})};
 const published=added.map(item=>item===selected?{...item,path:expected.primary!,metadata:publishedMetadata}:item);
 const protocolKinds=new Set(['native-test','mcu-firmware','guest-program','uml-image']);const info={...(selected.buildId&&protocolKinds.has(selected.kind)?{protocolBuildId:selected.buildId}:{}),sourceFiles,plat:'linux',arch:step.kind==='kernelBuild'?'um':process.arch==='x64'?'x86_64':process.arch};
 await writeChanged(expected['ctest-info']!,JSON.stringify(info,null,2)+'\n');await writeChanged(expected.state!,encode({state:[...state],artifacts:published,result:result??{}})+'\n');
 await rm(path.join(manifest.root,'.inflight.json'),{force:true});
}
async function main(){if(process.argv[2]==='--text'){const files=JSON.parse(Buffer.from(process.argv.slice(3).join(''),'base64').toString('utf8'));for(const [file,text]of Object.entries(files))await writeChanged(file,String(text));}else if(process.argv[2]==='--manifest'){const file=process.argv[3]!;await writeChanged(file,Buffer.from(process.argv.slice(4).join(''),'base64').toString('utf8'));}else if(process.argv[2]==='--run')await run(decode(await readFile(process.argv[3]!,'utf8')));else throw Error('Unknown source build worker operation');}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(error=>{process.stderr.write(JSON.stringify(serializeError(error))+'\n');process.exitCode=1;});
