// Verify offline reader routes, literal template tags, and all prose links.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {chromium} from '/home/mem/work/software/nvm/versions/node/v24.15.0/lib/node_modules/@playwright/cli/node_modules/playwright-core/index.mjs';

const project=process.env.JMAKE_DOC_PROJECT??'jmake';
const files=process.env.JMAKE_DOC_MANIFEST?JSON.parse(readFileSync(process.env.JMAKE_DOC_MANIFEST,'utf8')).documentFiles:
  readdirSync('docs',{recursive:true,encoding:'utf8'}).filter(f=>/\.md(?:oc)?$/.test(f)).map(f=>'docs/'+f);
const b=await chromium.launch({executablePath:'/home/mem/work/software/playwright-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'});
const errors=[];
let count=0;
try {
  const page=await b.newPage({viewport:{width:1400,height:950}});
  page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.resolve(process.env.JMAKE_DOC_HTML??'docs/jmake-review.html')).href;
  await page.goto(url);
  const route=(f,anchor)=>'#edoc='+encodeURIComponent(JSON.stringify({kind:'page',project,id:f.replace(/\.md(?:oc)?$/,''),...(anchor?{anchor}:{})}));
  async function visible(f) {
    await page.waitForFunction(src=>document.querySelector('#reader article')?.dataset.source===src,f,{timeout:4500});
  }
  for(const file of files) {
    const prose=readFileSync(file,'utf8').replace(/^```[^]*?^```/gm,'');
    const refs=[...prose.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)]
      .filter(r=>!r[2].includes(':'));
    async function openSource(){
      await page.evaluate(h=>{location.hash=h},route(file));
      await visible(file);
    }
    await openSource();
    assert.ok((await page.locator('#reader h1').innerText()).trim());
    if(file==='docs/spec/dtc.md'){
      const body=await page.locator('#reader article').innerText();
      for(const token of ['{{ expression }}','{* expression *}','{% code %}','{# comment #}','{{.}}']) assert.ok(body.includes(token),token);
    }
    for(const [,label,dest] of refs) {
      await openSource();
      const [pathname,anchor]=dest.split('#');
      const target=pathname?path.normalize(path.join(path.dirname(file),pathname)):file;
      const link=page.locator('#reader article a').filter({hasText:label}).first();
      assert.equal(await link.getAttribute('href'),route(target,anchor?decodeURIComponent(anchor):undefined),label);
      await link.evaluate(a=>a.click());
      await visible(target);
      count++;
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium',b.version(),project,files.length,'pages,',count,'clicked source links, 0 page errors');
} finally {await b.close();}
