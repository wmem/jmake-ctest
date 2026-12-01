import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolveCautestC} from '../integration/cautest-c.js';
import {CautestError} from '../model/error.js';
import type {JmakeRule} from './types.js';
export interface McuRuntimeOptions {readonly suites:readonly string[];readonly protocolBuildId?:string;readonly workspaceSize?:number}
/** Ordinary Rule fragment replacing the old MCU integration rule; never adds an application entry. */
export async function mcuRuntime(context:{paths:{targetDir?:string}},options:McuRuntimeOptions){
 if(!context.paths.targetDir)throw new CautestError('MCU runtime requires an instance target directory',{code:'config_error'});
 if(!options.suites?.length||options.suites.some(suite=>!/^[_A-Za-z][_A-Za-z0-9]*$/.test(suite))||new Set(options.suites).size!==options.suites.length)throw new CautestError('MCU suites must be unique explicit C symbols',{code:'config_error'});
 const workspace=options.workspaceSize??65536;if(!Number.isSafeInteger(workspace)||workspace<=0)throw new CautestError('Invalid MCU workspace size',{code:'config_error'});
 const root=path.join(context.paths.targetDir,'ctest-mcu'),identity=path.join(root,'identity.json'),registry=path.join(root,'registry.c'),config=path.join(root,'cautest_config.h');
 let id=options.protocolBuildId;if(id===undefined)try{id=JSON.parse(await readFile(identity,'utf8')).protocolBuildId;}catch{/* First request; only the Rule writes the identity. */}
 id??=randomUUID().replaceAll('-','').slice(0,24);if(!/^[A-Za-z0-9_.:-]{1,128}$/.test(id))throw new CautestError('Invalid MCU protocol build ID',{code:'config_error'});
 const content={
  [identity]:JSON.stringify({protocolBuildId:id},null,2)+'\n',
  [registry]:'#include <cautest/cautest.h>\n'+options.suites.map(suite=>'CAUTEST_SUITE_DECLARE('+suite+');').join('\n')+'\nCAUTEST_REGISTRY(cautest_mcu_registry,\n'+options.suites.map(suite=>'CAUTEST_SUITE_REF('+suite+')').join(',\n')+');\n',
  [config]:'#ifndef CAUTEST_GENERATED_CONFIG_H\n#define CAUTEST_GENERATED_CONFIG_H\n#define CAUTEST_MCU_BUILD_ID '+JSON.stringify(id)+'\n#define CAUTEST_MCU_WORKSPACE_SIZE '+workspace+'\n#endif\n',
 };
 const kit=resolveCautestC({platform:'mcu'}),helper=fileURLToPath(new URL('./build-worker.js',import.meta.url));const chunks=Buffer.from(JSON.stringify(content)).toString('base64').match(/.{1,24000}/g)??[];
 const rules:JmakeRule[]=[{inputs:[helper],outputs:Object.keys(content),command:[process.execPath,helper,'--text',...chunks],restat:true}];
 return {sources:[...kit.sources,registry],headers:[config],includes:[kit.includeDir,root],rules,artifacts:{'ctest-info':identity},metadata:{infoRole:'ctest-info',protocolBuildId:id},registry,config,identity};
}
