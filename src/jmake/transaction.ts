import {AsyncLocalStorage} from 'node:async_hooks';
import {lstat,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {CautestError} from '../model/error.js';
interface Entry {path:string;directory:boolean;lock?:string}
interface Tracker {file:string;roots:string[];entries:Entry[]}
const active=new AsyncLocalStorage<Tracker>();
const lockScope=new AsyncLocalStorage<string>();
export const withTrackedLock=<T>(root:string,run:()=>Promise<T>):Promise<T>=>lockScope.run(root,run);
const within=(root:string,file:string)=>file===root||file.startsWith(root+path.sep);
async function noLinks(file:string){let part=path.parse(file).root;for(const name of file.slice(part.length).split(path.sep)){part=path.join(part,name);try{if((await lstat(part)).isSymbolicLink())throw new CautestError('Redirected build scratch: '+part,{code:'cache_error'});}catch(error:any){if(error.code==='ENOENT')return;throw error;}}}
async function save(tracker:Tracker){await mkdir(path.dirname(tracker.file),{recursive:true});const temp=tracker.file+'.tmp';await writeFile(temp,JSON.stringify({version:1,entries:tracker.entries})+'\n');await rename(temp,tracker.file);}
async function note(file:string,directory:boolean){const tracker=active.getStore();if(!tracker)return;const absolute=path.resolve(file);if(directory&&absolute===tracker.roots[0])throw new CautestError('Core build root cannot be invalidated as private scratch',{code:'config_error'});if(!tracker.roots.some(root=>within(root,absolute)))throw new CautestError('Build scratch is outside declared private directories: '+absolute,{code:'config_error'});await noLinks(absolute);if(tracker.entries.some(entry=>entry.path===absolute||entry.directory&&within(entry.path,absolute)))return;tracker.entries.push({path:absolute,directory,...(lockScope.getStore()?{lock:lockScope.getStore()!}:{})});await save(tracker);}
export const noteWriteRoot=(file:string)=>note(file,true);
export const noteWriteFile=(file:string)=>note(file,false);
export async function withBuildTransaction<T>(file:string,roots:string[],signal:AbortSignal,run:()=>Promise<T>):Promise<T>{
 const normalized=roots.map(root=>path.resolve(root));const previous=JSON.parse(await readFile(file,'utf8').catch(()=>'{"version":1,"entries":[]}')) as {version:number;entries:Entry[]};
 if(previous.version!==1||!Array.isArray(previous.entries))throw new CautestError('Invalid interrupted build transaction',{code:'cache_error'});
 for(const entry of previous.entries){const absolute=path.resolve(entry.path);if(absolute===normalized[0]||absolute!==entry.path||!normalized.some(root=>within(root,absolute)))throw new CautestError('Refusing out-of-scope interrupted scratch deletion: '+entry.path,{code:'cache_error'});await noLinks(absolute);signal.throwIfAborted();const {withBuildLock}=await import('../cache/build-lock.js');const lock=entry.lock??absolute;if(!normalized.some(root=>within(root,path.resolve(lock))))throw new CautestError('Invalid build scratch lock',{code:'cache_error'});await withBuildLock(lock,signal,()=>rm(absolute,{recursive:entry.directory,force:true}));}
 const tracker:Tracker={file,roots:normalized,entries:[]};await save(tracker);const result=await active.run(tracker,run);return result;
}
