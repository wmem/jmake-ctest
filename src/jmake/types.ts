/** Portable structural subset of the public Jmake Context. No runtime Jmake import. */
export type JmakeRef=string|{target:string;profile?:string|null};
export interface JmakeBuildOptions {jobs?:number;verbose?:boolean;explain?:boolean;signal?:AbortSignal;parameters?:Readonly<Record<string,unknown>>;onOutput?:(channel:'stdout'|'stderr',text:string)=>void}
export interface JmakeRule {inputs?:string[];outputs:string[];command:string[];cwd?:string;env?:Record<string,string>;orderOnly?:string[];depfile?:string;always?:boolean;restat?:boolean;preserveOnFailure?:boolean;producerKey?:string}
export interface JmakeResolved {outputs:string[];artifacts?:Record<string,string>;rules?:JmakeRule[];metadata?:Record<string,any>}
export interface JmakeTarget {outputs?:string[];artifacts?:Record<string,string>;rules?:JmakeRule[];metadata?:Record<string,unknown>;deps?:JmakeRef[];resolve?:(context:any)=>JmakeResolved|Promise<JmakeResolved>;[key:string]:any}
export interface JmakeInstanceResult {key:string;name:string;profile:string|null;files:string;lifecycle:string;artifacts:Record<string,string>;metadata?:Record<string,any>;error?:string}
export interface JmakeBuildResult {requestId:string;status:string;projectDir:string;buildRoot:string;instances:JmakeInstanceResult[];edges:Array<{id:string;outputs:string[];status:string;error?:string}>}
export interface JmakeContext {
 paths:{projectDir:string;buildRoot:string;targetDir?:string};signal:AbortSignal;options:Record<string,any>;args:string[];
 target?(ref:JmakeRef):{key:string};
 build(refs?:JmakeRef[],options?:JmakeBuildOptions):Promise<JmakeBuildResult>;
 buildTransient(targets:Record<string,JmakeTarget>,refs?:JmakeRef[],options?:JmakeBuildOptions):Promise<JmakeBuildResult>;
 withProjectLock<T>(fn:()=>Promise<T>|T):Promise<T>;
 isolateBuild?(name:string):JmakeContext;
 log(message:unknown):void;
}
