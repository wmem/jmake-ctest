#!/usr/bin/env node
// Promote documentation-only packaging after checking every executable byte.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=process.env.JMAKE_ROOT??path.resolve(import.meta.dirname,'../../../../jmake');
const tested=path.resolve(process.argv[2]??path.join(root,'release/candidate-002'));
const final=path.resolve(process.argv[3]??path.join(root,'release/final'));
for(const dir of [tested,final])assert.ok(dir.startsWith(root+path.sep),'发行组必须位于work内');
const read=async dir=>JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));
const before=await read(tested),after=await read(final),digest=b=>createHash('sha256').update(b).digest('hex');
assert.deepEqual(after.artifacts.map(p=>[p.name,p.version]),before.artifacts.map(p=>[p.name,p.version]));
await fs.mkdir(path.join(root,'.cache'),{recursive:true});const scratch=await fs.mkdtemp(path.join(root,'.cache/release-seal-'));
const run=(program,args)=>{const r=spawnSync(program,args,{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim()};
const checked=[];
for(const pkg of after.artifacts){
 const old=before.artifacts.find(p=>p.name===pkg.name);
 for(const [dir,record] of [[tested,old],[final,pkg]]){
  assert.equal(digest(await fs.readFile(path.join(dir,record.tarball))),record.sha256);
  assert.equal(digest(await fs.readFile(path.join(dir,record.sourceBundle))),record.bundleSha256);
 }
 if(pkg.name!=='@wmem/jmake')assert.equal(pkg.sha256,old.sha256,pkg.name+' runtime archive changed');
 else {
  const a=path.join(scratch,'tested'),b=path.join(scratch,'final');await fs.mkdir(a);await fs.mkdir(b);
  run('tar',['-xzf',path.join(tested,old.tarball),'-C',a]);run('tar',['-xzf',path.join(final,pkg.tarball),'-C',b]);
  const runtime=record=>record.files.filter(f=>/^(bin|dist|native)\//.test(f)).sort();assert.deepEqual(runtime(pkg),runtime(old));
  for(const file of runtime(pkg)){const x=path.join(a,'package',file),y=path.join(b,'package',file);assert.ok((await fs.readFile(x)).equals(await fs.readFile(y)),file+' changed after independent acceptance');assert.equal((await fs.lstat(x)).mode,(await fs.lstat(y)).mode,file+' mode/type changed');}
  const meta=async dir=>{const p=JSON.parse(await fs.readFile(path.join(dir,'package/package.json'),'utf8'));return Object.fromEntries(['name','version','type','bin','exports','engines','dependencies','optionalDependencies','peerDependencies'].map(k=>[k,p[k]]))};
  assert.deepEqual(await meta(a),await meta(b));checked.push({name:pkg.name,runtimeFiles:runtime(pkg).length,rule:'all bin/dist/native bytes and runtime package metadata identical'});
 }
 const repo=path.join(scratch,pkg.name+'.git');run('git',['clone','--bare',path.join(final,pkg.sourceBundle),repo]);
 const trees=pkg.name==='@wmem/jmake'?['src','native']:pkg.name==='@wmem/jmake-pyocd'?['dist','runtime']:pkg.name==='@wmem/jmake-ctest'?['src','assets']:['src','native'];
 for(const tree of trees)assert.equal(run('git',['--git-dir',repo,'rev-parse',pkg.commit+':'+tree]),run('git',['--git-dir',repo,'rev-parse',old.commit+':'+tree]),pkg.name+'/'+tree);
 checked.push({name:pkg.name,commit:pkg.commit,testedCommit:old.commit,trees});
}
assert.equal(after.editor.sha256,before.editor.sha256);assert.equal(digest(await fs.readFile(path.join(final,after.editor.filename))),after.editor.sha256);
for(const manual of after.manuals)assert.equal(digest(await fs.readFile(path.join(final,manual.filename))),manual.sha256);
const evidence={status:'PASS',testedManifestSha256:digest(await fs.readFile(path.join(tested,'manifest.json'))),finalManifestSha256:digest(await fs.readFile(path.join(final,'manifest.json'))),checked,editorSha256:after.editor.sha256,scope:'Documentation-only final packaging; runtime exactly equals independently accepted candidate-002',createdAt:new Date().toISOString()};
const publish=path.join(root,'release');
for(const file of [...after.artifacts.flatMap(p=>[p.tarball,p.sourceBundle]),after.editor.filename,...after.manuals.map(m=>m.filename)])await fs.copyFile(path.join(final,file),path.join(publish,file));
await fs.writeFile(path.join(publish,'finalization.json'),JSON.stringify(evidence,null,2)+'\n');
await fs.copyFile(path.join(final,'manifest.json'),path.join(publish,'manifest.json'));
await fs.writeFile(path.join(publish,'README.txt'),'当前交付由manifest.json列出，finalization.json证明与已独立验收candidate-002的运行字节一致。candidate-001为含已知JSON缺陷的历史证据，不使用。\n');
process.stdout.write(JSON.stringify(evidence,null,2)+'\n');
