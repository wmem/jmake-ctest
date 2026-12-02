// Mechanism probe. Only its temporary fixture has injected names and module tracing.
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {createRequire, registerHooks} from 'node:module';
import {getCallSites} from 'node:util';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';

if (!isMainThread) {
  const {dir, entry} = workerData;
  const {mergeInto} = await import('/home/mem/test/dtc/src/app/data/merge.js');
  const observed = new Set(), stack = [], merged = new Set(), root = {};
  const require = createRequire(import.meta.url);
  registerHooks({resolve(specifier, context, next) {
    const result = next(specifier, context);
    if (result.url.startsWith(pathToFileURL(dir + '/').href)) observed.add(fileURLToPath(result.url));
    return result;
  }});
  function include(file) {
    if (stack.includes(file)) throw Error('cycle: ' + [...stack,file].map(s=>path.basename(s)).join(' > '));
    if (merged.has(file)) return;
    stack.push(file);
    try {
      const mod = require(file);
      if (mod.default !== undefined) mergeInto(root, mod.default);
      merged.add(file);
    } finally { stack.pop(); }
  }
  // Reuse the reference's JS operations without changing their semantics.
  for (const [name,file,fn] of [
    ['dtc_get','get-path','getPath'],['dtc_remove','remove-path','removePath'],
    ['dtc_replace','replace-path','replacePath'],['dtc_update','update-path','updatePath'],
    ['dtc_update_root','update-root','updateRoot']
  ]) {
    const api=await import('/home/mem/test/dtc/src/app/data/'+file+'.js');
    globalThis[name]=(...args)=>api[fn](root,...args);
  }
  globalThis.dtc_get_root = () => root;
  globalThis.dtc_include = relative => {
    const caller = getCallSites(32).map(s=>s.scriptName).find(s=>s.startsWith(pathToFileURL(dir+'/').href));
    if (!caller) throw Error('unknown caller');
    include(fileURLToPath(new URL(relative, caller)));
  };
  try {
    include(path.join(dir,entry));
    parentPort.postMessage({root,files:[...observed].map(s=>path.relative(dir,s)).sort()});
  } catch (e) { parentPort.postMessage({error:e.code ?? e.message}); }
} else {
  const dir = mkdtempSync(path.join(tmpdir(), 'jmake-dtc-'));
  async function evaluate(entry) {
    const w = new Worker(new URL(import.meta.url),{workerData:{dir,entry}});
    let answer;
    w.on('message',v=>answer=v);
    await new Promise((resolve,reject)=>{w.once('error',reject);w.once('exit',code=>code?reject(Error(String(code))):resolve());});
    return answer;
  }
  function put(name,src) {writeFileSync(path.join(dir,name),src);}
  try {
    mkdirSync(path.join(dir,'nested'));
    put('root.mjs', "import {run} from './nested/lib.mjs'; import './pure.mjs'; run(); dtc_include('./nested/child.mjs'); export default {seen:dtc_get_root().tree.n, tree:{p:2}}");
    put('pure.mjs',"export default {unexpected:true}");
    put('nested/lib.mjs',"export function run(){dtc_include('./child.mjs')}");
    put('nested/child.mjs',"dtc_get_root().count=(dtc_get_root().count??0)+1; export default {tree:{n:1}}");
    const result = await evaluate('root.mjs');
    assert.deepEqual(result.root,{count:1,seen:1,tree:{n:1,p:2}});
    assert.deepEqual(result.files,['nested/child.mjs','nested/lib.mjs','pure.mjs','root.mjs']);
    put('nested/child.mjs',"export default {tree:{n:3}}");
    assert.equal((await evaluate('root.mjs')).root.seen,3);
    put('ops.mjs',[
      "dtc_update_root({soc:{n:1,items:[1,2],obsolete:true}});",
      "const live=dtc_get('soc'); dtc_update('soc',{items:[3]});",
      "dtc_remove('soc.obsolete'); dtc_remove('soc.missing');",
      "dtc_replace('board.clock',4); dtc_update('soc.n',2);",
      "export default {seen:[live.n,dtc_get('soc.items.0'),dtc_get('board.clock')]};"
    ].join('\n'));
    assert.deepEqual((await evaluate('ops.mjs')).root,{soc:{n:2,items:[3]},board:{clock:4},seen:[2,3,4]});
    put('missing.mjs',"dtc_get('bad.path')");
    assert.match((await evaluate('missing.mjs')).error,/does not exist/);
    put('cycle.mjs',"dtc_include('./b.mjs')");
    put('b.mjs',"dtc_include('./cycle.mjs')");
    assert.match((await evaluate('cycle.mjs')).error,/cycle.mjs > b.mjs > cycle.mjs/);
    put('bad.mjs',"dtc_include('./nested/child.mjs'); export default {tree:42}");
    assert.match((await evaluate('bad.mjs')).error,/tree/);
    put('await.mjs',"await Promise.resolve(); export default {}");
    put('transitive.mjs',"import './await.mjs'; export default {}");
    assert.equal((await evaluate('transitive.mjs')).error,'ERR_REQUIRE_ASYNC_MODULE');
    put('mix.mjs',"import './side.mjs'; const early=dtc_get_root().runs; dtc_include('./side.mjs'); export default {early}");
    put('side.mjs',"dtc_get_root().runs=(dtc_get_root().runs??0)+1; export default {later:true}");
    assert.deepEqual((await evaluate('mix.mjs')).root,{runs:1,later:true,early:1});
    put('cache-root.mjs',"export {n} from './cache-leaf.mjs'");
    put('cache-leaf.mjs',"export const n=1");
    const cacheURL=pathToFileURL(path.join(dir,'cache-root.mjs')).href;
    assert.equal((await import(cacheURL+'?r=1')).n,1);
    put('cache-leaf.mjs',"export const n=2");
    assert.equal((await import(cacheURL+'?r=2')).n,1);
    assert.throws(()=>structuredClone({f(){}}),{name:'DataCloneError'});
    assert.equal(globalThis.dtc_include,undefined);
    console.log('PASS five reference operations and live reference, synchronous nested include, true caller, merge-once, four dependencies, fresh child, cycle/type error, import-only, mixed cache, TLA rejection, stale transitive import after entry query, function clone rejected, outer isolation');
  } finally {rmSync(dir,{recursive:true});}
}
