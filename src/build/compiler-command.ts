import {runCommand,type CommandRequest} from '../runtime/process.js';
import {access,realpath} from 'node:fs/promises';
import path from 'node:path';

export type ToolCommand = string | readonly string[];

/** 只解析参数边界，不执行 shell，不展开变量或命令替换。 */
export function splitCommand(command:string):string[] {
 if(/[\r\n\0]/u.test(command))throw Error('编译工具命令不能包含换行或 NUL');
 const words:string[]=[];let word='',quote='',escaped=false,active=false;
 for(const character of command){
  if(escaped){if(quote==="\""&&!['\\','"','$','`'].includes(character))word+='\\';word+=character;escaped=false;active=true;continue;}
  if(character==='\\'&&quote!=="'"){escaped=true;active=true;continue;}
  if(quote){if(character===quote)quote='';else word+=character;active=true;continue;}
  if(character==='"'||character==="'"){quote=character;active=true;continue;}
  if(/\s/u.test(character)){if(active){words.push(word);word='';active=false;}continue;}
  if(/[;&|<>`$()\r\n\0]/u.test(character))throw Error('编译工具命令不支持 shell 运算符或变量展开，请使用 argv 数组');
  word+=character;active=true;
 }
 if(quote||escaped)throw Error('编译工具命令包含未闭合的引号或转义');
 if(active)words.push(word);if(!words.length||!words[0])throw Error('编译工具命令不能为空');return words;
}
export async function locate(tool:string,project:string,env:Record<string,string>,family='C'):Promise<string>{
 const candidates=tool.includes('/')?[path.resolve(project,tool)]:(env.PATH??process.env.PATH??'').split(path.delimiter).map(dir=>path.resolve(project,dir,tool));
 for(const candidate of candidates)try{await access(candidate,1);return await realpath(candidate);}catch{}
 throw Error(`${family} tool not found: ${tool}; searched ${candidates.join(', ')}`);
}
export async function resolveCommand(command:ToolCommand,project:string,env:Record<string,string>,family='C'):Promise<string[]>{
 if(typeof command==='string'){
  if(!command.trim()||/[\r\n\0]/u.test(command))throw Error('编译工具命令必须是非空单行字符串');
  // 既有的带空格文件路径仍作为一个可执行文件处理。
  try{return [await locate(command,project,env,family)];}catch{}
 }
 const argv=typeof command==='string'?splitCommand(command):[...command];
 if(!argv.length||argv.some(value=>typeof value!=='string'||value.includes('\0'))||!argv[0])throw Error('编译工具 argv 必须是非空字符串数组');
 return [await locate(argv[0]!,project,env,family),...argv.slice(1)];
}

/** 编译器查询与 Make 命令生成共用相同的完整 argv。 */
export async function runCompiler(request:CommandRequest){
 const argv=await resolveCommand(request.program,request.cwd,request.env as Record<string,string>??{});
 return runCommand({...request,program:argv[0]!,args:[...argv.slice(1),...request.args]});
}
