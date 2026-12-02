// Existing cautest validator applied to a real temporary file. No build provider.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {resolveArtifact} from '../../../../xmake/cautest/dist/artifacts/index.js';
const dir=mkdtempSync(path.join(tmpdir(),'jmake-receipt-'));
try {
  const file=path.join(dir,'old.elf'); writeFileSync(file,'old');
  const context={projectRoot:dir,plat:'linux',arch:'x86_64',mode:'debug',buildDir:dir};
  const ref={target:'math',output:'elf'};
  const receipt={schemaVersion:2,kind:'cautest.artifact-receipt',target:'math',context,outputs:[{role:'elf',path:file,size:3}],protocolBuildId:'previous'};
  assert.equal((await resolveArtifact(receipt,ref,context)).buildId,'previous');
  await assert.rejects(resolveArtifact({...receipt,protocolBuildId:undefined},ref,context),/protocolBuildId/);
  await assert.rejects(resolveArtifact(receipt,ref,{...context,mode:'release'}),/context mismatch/);
  await assert.rejects(resolveArtifact(receipt,{...ref,output:'bin'},context),/Missing output/);
  console.log('PASS historical receipt alone accepts old file; rejects absent protocol ID, wrong context and missing role');
} finally {rmSync(dir,{recursive:true});}
