import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, readdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import { withCTestJobs } from '../dist/build/jobs.js';
import { buildKernel } from "../dist/jobs/kernel.js";
import { buildBusyBox } from "../dist/uml/runtime.js";

async function tree(root, relative = "") {
  const result = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) result.push(...await tree(root, child));
    else result.push(child.split(path.sep).join("/"));
  }
  return result.sort();
}

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function context(project, env = {}) {
  return {
    job: { id: "integration.out-of-tree", env }, signal: new AbortController().signal, state: new Map(), output() {},
    project: { configDir: project, resultDir: path.join(project, "results"), cacheDir: path.join(project, ".cautest/cache"), generatedDir: path.join(project, ".cautest/generated"), workDir: path.join(project, ".cautest/work") },
  };
}

test("Kernel 与 BusyBox 并发复用源码时只写各项目的 out-of-tree 目录", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cautest-v2-kernel-build-"));
  t.after(() => rm(root, {recursive:true,force:true}));
  const linux = path.join(root, "linux");
  const busybox = path.join(root, "busybox");
  const projectA = path.join(root, "project-a");
  const projectB = path.join(root, "project-b");
  await Promise.all([mkdir(linux), mkdir(busybox), mkdir(projectA), mkdir(projectB)]);
  await Promise.all([
    writeFile(path.join(linux, "Makefile"), "VERSION = 1\n"),
    writeFile(path.join(linux, "source.c"), "int kernel_source;\n"),
    writeFile(path.join(busybox, "Makefile"), "VERSION = 1\n"),
    writeFile(path.join(busybox, "applets.c"), "int busybox_source;\n"),
  ]);
  const make = path.join(root, "fake-make.mjs");
  await writeFile(make, `#!${process.execPath}
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
function write(file, text) { if (!existsSync(file) || !readFileSync(file).equals(Buffer.from(text))) writeFileSync(file, text); }
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--version") { console.log("fake make 1"); process.exit(0); }
const source = args[args.indexOf("-C") + 1];
const output = args.find((item) => item.startsWith("O=")).slice(2);
const target = args.at(-1);
mkdirSync(output, { recursive: true });
mkdirSync(path.join(output, "include/config"), {recursive: true});
write(path.join(output, "include/config/kernel.release"), "fixture-only");
appendFileSync(process.env.CAUTEST_FAKE_MAKE_LOG, JSON.stringify({ source, output, target, args, profile: process.env.CAUTEST_PROFILE_ENV ?? null }) + "\\n");
if (target.endsWith("defconfig") && target !== "olddefconfig") write(path.join(output, ".config"), "CONFIG_FAKE=y\\n");
if (target === "linux") write(path.join(output, "linux"), readFileSync(path.join(source, "source.c")));
if (target === "modules") write(path.join(output, "Module.symvers"), "symbols\\n");
if (target === "busybox") write(path.join(output, "busybox"), readFileSync(path.join(source, "applets.c")));
`);
  await chmod(make, 0o755);
  const linuxBefore = await tree(linux);
  const busyboxBefore = await tree(busybox);

  async function build(project, profile, sources = {kernel:linux,busybox}, jobs) {
    const log = path.join(project, "make.log");
    await writeFile(log, "");
    const ctx = context(project, profile === undefined ? {} : { CAUTEST_PROFILE_ENV: profile });
    const environment = { kernel: { ...(jobs===undefined?{}:{jobs}), sourceDir: sources.kernel, make, makeArgs: ["HOST_MARKER=kept"], env: { CAUTEST_FAKE_MAKE_LOG: log } }, busybox: { ...(jobs===undefined?{}:{jobs}), sourceDir: sources.busybox, make, makeArgs: ["HOST_MARKER=kept"], env: { CAUTEST_FAKE_MAKE_LOG: log } } };
    const [kernelArtifact, busyboxArtifact] = await Promise.all([buildKernel(environment, ctx, "fixture"), buildBusyBox(environment.busybox, ctx)]);
    return { kernelArtifact, busyboxArtifact, calls: (await readFile(log, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse) };
  }

  const [first, second] = await Promise.all([build(projectA), build(projectB)]);
  for (const [project, result] of [[projectA, first], [projectB, second]]) {
    assert.equal(inside(path.join(project, ".cautest/cache"), result.kernelArtifact.path), true);
    assert.equal(inside(path.join(project, ".cautest/cache"), result.busyboxArtifact.path), true);
    assert.ok(result.calls.every(call => call.args.includes("HOST_MARKER=kept")), "makeArgs must reach defconfig, olddefconfig, build and modules");
    assert.ok(result.calls.every((call) => inside(path.join(project, ".cautest/cache"), call.output)));
  }
  assert.notEqual(first.kernelArtifact.path, second.kernelArtifact.path);
  assert.deepEqual(await tree(linux), linuxBefore);
  assert.deepEqual(await tree(busybox), busyboxBefore);

  const previousJobs=process.env.JMAKE_CTEST_JOBS;delete process.env.JMAKE_CTEST_JOBS;t.after(()=>{if(previousJobs===undefined)delete process.env.JMAKE_CTEST_JOBS;else process.env.JMAKE_CTEST_JOBS=previousJobs;});
  const scheduled=result=>result.calls.filter(call=>['linux','modules','busybox'].includes(call.target));
  assert(scheduled(await build(projectA)).every(call=>call.args.includes('-j'+os.availableParallelism())));
  await writeFile(path.join(projectA,'.env'),'JMAKE_CTEST_JOBS=3\n');assert(scheduled(await build(projectA)).every(call=>call.args.includes('-j3')));
  process.env.JMAKE_CTEST_JOBS='5';assert(scheduled(await build(projectA)).every(call=>call.args.includes('-j5')));
  assert(scheduled(await build(projectA,undefined,undefined,2)).every(call=>call.args.includes('-j2')));
  assert(scheduled(await withCTestJobs(4,()=>build(projectA,undefined,undefined,2))).every(call=>call.args.includes('-j4')));
  delete process.env.JMAKE_CTEST_JOBS;
  const hit = await build(projectA);
  assert.equal(hit.kernelArtifact.cacheHit, true);
  assert.equal(hit.busyboxArtifact.cacheHit, true);
  for (const relative of ["linux", ".config", "Module.symvers", "include/config/kernel.release"]) {
    await writeFile(path.join(first.kernelArtifact.path, relative), "corrupt-but-present");
    assert.equal((await build(projectA)).kernelArtifact.cacheHit, false, relative);
  }
  await writeFile(first.busyboxArtifact.path, "corrupt-but-present");
  assert.equal((await build(projectA)).busyboxArtifact.cacheHit, false);
  await writeFile(path.join(path.dirname(first.busyboxArtifact.path), ".config"), "corrupt");
  assert.equal((await build(projectA)).busyboxArtifact.cacheHit, false);

  await writeFile(path.join(linux, "source.c"), "int changed_kernel_source;\n");
  const changed = await build(projectA);
  assert.equal(changed.kernelArtifact.path, first.kernelArtifact.path);
  assert.equal(changed.kernelArtifact.cacheHit, false);
  assert.ok(changed.calls.some(call => call.target === "linux"));
  assert.ok(hit.calls.some(call => call.target === "linux"), "cache hits still invoke Make");

  const profiled = await build(projectA, "profile-one");
  const reprofiled = await build(projectA, "profile-two");
  assert.notEqual(profiled.kernelArtifact.path, reprofiled.kernelArtifact.path);
  assert.notEqual(profiled.busyboxArtifact.path, reprofiled.busyboxArtifact.path);
  assert.equal(profiled.calls.filter((call) => call.profile !== null).every((call) => call.profile === "profile-one"), true);
  assert.equal(reprofiled.calls.filter((call) => call.profile !== null).every((call) => call.profile === "profile-two"), true);
  const originalKernel=process.env.JMAKE_CTEST_KERNEL_SRC;
  const originalBusybox=process.env.JMAKE_CTEST_BUSYBOX_SRC;
  try {
    delete process.env.JMAKE_CTEST_KERNEL_SRC;
    delete process.env.JMAKE_CTEST_BUSYBOX_SRC;
    for (const project of [projectA,projectB]) {
      await writeFile(path.join(project,'.env'),'JMAKE_CTEST_KERNEL_SRC="../linux"\nJMAKE_CTEST_BUSYBOX_SRC="../busybox"\n');
      const resolved=await build(project,undefined,{});
      assert(resolved.calls.every(call=>call.source===linux||call.source===busybox));
    }
    await writeFile(path.join(projectA,'.env'),'JMAKE_CTEST_KERNEL_SRC=/invalid-linux\nJMAKE_CTEST_BUSYBOX_SRC=/invalid-busybox\n');
    process.env.JMAKE_CTEST_KERNEL_SRC=linux;
    process.env.JMAKE_CTEST_BUSYBOX_SRC=busybox;
    await build(projectA,undefined,{});
    process.env.JMAKE_CTEST_KERNEL_SRC='/invalid-process-linux';
    process.env.JMAKE_CTEST_BUSYBOX_SRC='/invalid-process-busybox';
    await build(projectA);
    process.env.JMAKE_CTEST_KERNEL_SRC='';
    process.env.JMAKE_CTEST_BUSYBOX_SRC='';
    await assert.rejects(buildKernel({kernel:{},busybox:{}},context(projectA),'missing'),/JMAKE_CTEST_KERNEL_SRC/);
    await assert.rejects(buildBusyBox({},context(projectA)),/JMAKE_CTEST_BUSYBOX_SRC/);
    delete process.env.JMAKE_CTEST_KERNEL_SRC;
    delete process.env.JMAKE_CTEST_BUSYBOX_SRC;
    await rm(path.join(projectA,'.env'));
    await assert.rejects(buildKernel({kernel:{},busybox:{}},context(projectA),'missing'),/JMAKE_CTEST_KERNEL_SRC/);
    await assert.rejects(buildBusyBox({},context(projectA)),/JMAKE_CTEST_BUSYBOX_SRC/);
    await mkdir(path.join(projectA,'.env'));
    await assert.rejects(buildKernel({kernel:{},busybox:{}},context(projectA),'unreadable'),/无法读取工程环境配置/);
    await rm(path.join(projectA,'.env'),{recursive:true});
    await writeFile(path.join(projectA,'.env'),'JMAKE_CTEST_KERNEL_SRC=\nJMAKE_CTEST_BUSYBOX_SRC=   \n');
    await assert.rejects(buildKernel({kernel:{},busybox:{}},context(projectA),'empty'),/JMAKE_CTEST_KERNEL_SRC/);
    await assert.rejects(buildBusyBox({},context(projectA)),/JMAKE_CTEST_BUSYBOX_SRC/);

    // 从其他工作目录通过 -P 进入真实 CLI，执行前两个受管构建步骤。
    const repo=fileURLToPath(new URL('../',import.meta.url));
    const cli=path.join(process.env.JMAKE_ROOT??path.resolve(repo,'../jmake'),'bin/jmake.mjs');
    const packed=spawnSync('npm',['pack','--ignore-scripts','--json','--pack-destination',root],{cwd:repo,encoding:'utf8'});
    assert.equal(packed.status,0,packed.stderr);
    const packageFile=path.join(root,JSON.parse(packed.stdout)[0].filename);
    await writeFile(path.join(projectB,'jmake.js'),`export const install={modules:{'@wmem/jmake-ctest':${JSON.stringify(packageFile)}}};
export const ctest={jobs:factory=>{
 const environment=factory.umlKernelEnvironment({kernel:{make:${JSON.stringify(make)}},busybox:{make:${JSON.stringify(make)}}});
 const original=factory.kernel({id:'environment',kernelEnvironment: environment,tests:['unused.c'],env:{CAUTEST_FAKE_MAKE_LOG:${JSON.stringify(path.join(projectB,'cli-make.log'))}}});
 return [factory.testJob({id:'environment-build',scope: 'regression',env:{CAUTEST_FAKE_MAKE_LOG:${JSON.stringify(path.join(projectB,'cli-make.log'))}},policy:{resultMode:'steps'},workflow:original.workflow.slice(0,2)})];
}};`);
    for(const args of [['install'],['ctest','environment-build','-j2','--json']]){
      const result=spawnSync(process.execPath,[cli,'-P',projectB,...args],{cwd:root,env:{...process.env,JMAKE_JOBS:'invalid',JMAKE_CTEST_JOBS:'invalid'},encoding:'utf8'});
      assert.equal(result.status,0,result.stdout+result.stderr);
      if(args[0]==='ctest'){assert.equal(JSON.parse(result.stdout).status,'SUCCESS');const calls=(await readFile(path.join(projectB,'cli-make.log'),'utf8')).trim().split('\n').map(JSON.parse);assert(scheduled({calls}).every(call=>call.args.includes('-j2')));}
    }
  } finally {
    if(originalKernel===undefined)delete process.env.JMAKE_CTEST_KERNEL_SRC;else process.env.JMAKE_CTEST_KERNEL_SRC=originalKernel;
    if(originalBusybox===undefined)delete process.env.JMAKE_CTEST_BUSYBOX_SRC;else process.env.JMAKE_CTEST_BUSYBOX_SRC=originalBusybox;
  }

});
