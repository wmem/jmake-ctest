// Explicit baseline-fixture loader for command-engine regression tests only.
// The installed plugin never searches for or loads an independent configuration.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {runCli as runEngine} from '../../dist/runtime/cli.js';
import {calculateConfigHash} from '../../dist/config/hash.js';
import {collectConfigSources,enableConfigSourceTracking} from '../../dist/config/source-tracker.js';
import {getJobOrigin,setJobOrigin} from '../../dist/config/provenance.js';
export async function runCli(argv,streams,options={}){
 const args=[...argv],index=args.indexOf('--config');if(index<0)return runEngine(args,streams,options);
 const file=args[index+1];args.splice(index,2);const loadedConfig=await loadConfig(file);
 return runEngine(args,streams,{...options,loadedConfig});
}

export async function loadConfig(file){
 enableConfigSourceTracking();const config=(await import(pathToFileURL(file).href)).default;
 for(const job of config.jobs)if(!getJobOrigin(job))setJobOrigin(job,{source:pathToFileURL(file).href,configPath:'jobs.'+job.id});
 const sources=await collectConfigSources(pathToFileURL(file).href,file);const fingerprint=await calculateConfigHash(config,file,sources);
 return {config,path:file,dir:path.dirname(file),hash:fingerprint.hash,sources:fingerprint.sources};
}
