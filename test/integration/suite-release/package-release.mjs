#!/usr/bin/env node
// Local artifacts only. Never publishes or pushes a remote repository.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=process.env.JMAKE_ROOT??path.resolve(import.meta.dirname,'../../../../jmake');
const out=path.resolve(process.argv[2]??path.join(root,'release'));
if(!out.startsWith(root+path.sep))throw Error('发行产物必须位于work内');
const repos=[root,...['jmake-firmware','jmake-pyocd','jmake-console','jmake-ctest'].map(n=>path.resolve(root,'..',n))];
const command=(cwd,program,args)=>{
 const r=spawnSync(program,args,{cwd,encoding:'utf8',maxBuffer:16*1024*1024});
 if(r.error||r.status!==0)throw Error(`${program} ${args.join(' ')} in ${cwd}: ${r.error??r.stderr??r.stdout}`);
 return r.stdout.trim();
};
const records=[];
for(const repo of repos){
 const meta=JSON.parse(await fs.readFile(path.join(repo,'package.json'),'utf8'));
 const dirty=command(repo,'git',['status','--porcelain']);
 if(dirty)throw Error(`${meta.name}仍有未提交修改；先完成验收与本地提交再打包`);
 const commit=command(repo,'git',['rev-parse','HEAD']),branch=command(repo,'git',['branch','--show-current']);
 records.push({name:meta.name,version:meta.version,repo:path.relative(root,repo)||'.',commit,branch});
}
await fs.mkdir(out,{recursive:true});
for(let i=0;i<repos.length;i++){
 const repo=repos[i],record=records[i];
 const packed=JSON.parse(command(repo,'npm',['pack','--json','--pack-destination',out]))[0];
 if(command(repo,'git',['status','--porcelain'])||command(repo,'git',['rev-parse','HEAD'])!==record.commit)throw Error(`${record.name}打包期间工作树/HEAD变化；拒绝签发清单，请固定提交后重试`);
 record.tarball=packed.filename;record.integrity=packed.integrity;record.files=packed.files.map(f=>f.path);
 record.sha256=createHash('sha256').update(await fs.readFile(path.join(out,packed.filename))).digest('hex');
 record.sourceBundle=path.basename(repo)+'.bundle';
 command(repo,'git',['bundle','create',path.join(out,record.sourceBundle),'--all']);
 record.bundleSha256=createHash('sha256').update(await fs.readFile(path.join(out,record.sourceBundle))).digest('hex');
}
const editorMeta=JSON.parse(await fs.readFile(path.join(root,'integrations/vs-xtpl-js/package.json'),'utf8'));
const editorFile='vs-xtpl-js-'+editorMeta.version+'.vsix';
await fs.copyFile(path.join(root,'integrations/vs-xtpl-js/artifacts',editorFile),path.join(out,editorFile));
const editor={id:editorMeta.publisher+'.'+editorMeta.name,version:editorMeta.version,filename:editorFile,sha256:createHash('sha256').update(await fs.readFile(path.join(out,editorFile))).digest('hex'),sourceCommit:records[0].commit,extensionHost:'VSCode 1.96.0 / Node20.18.1 / Electron32.2.6 real isolated host verified',gui:'Manual keyboard and theme inspection untested'};
const manuals=[];
for(const [name,source,filename] of [['jmake','docs/preview/index.html','jmake-manual.html'],['jmake-ctest','../jmake-ctest/docs/preview/index.html','jmake-ctest-manual.html']]){
 await fs.copyFile(path.join(root,source),path.join(out,filename));
 manuals.push({name,filename,sourceCommit:records.find(record=>record.name==='@wmem/'+name).commit,sha256:createHash('sha256').update(await fs.readFile(path.join(out,filename))).digest('hex')});
}
const manifest={format:1,createdAt:new Date().toISOString(),node:process.version,npm:command(root,'npm',['--version']),platform:process.platform,arch:process.arch,kernel:os.release(),artifacts:records,editor,manuals,
 notes:['本地候选发行；未创建远端或push','源bundle含各独立Git仓历史/ref；npm tarball为消费入口','硬件/私服E项以验收报告为准；新临时前缀安装不代表跨宿主兼容']};
await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
process.stdout.write(JSON.stringify({directory:out,manifest:path.join(out,'manifest.json'),packages:records.map(r=>({name:r.name,version:r.version,commit:r.commit,tarball:r.tarball}))},null,2)+'\n');
