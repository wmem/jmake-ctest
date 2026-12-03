import assert from "node:assert/strict";
import test from "node:test";
import { kernelCTestJob, kernelCTestJobFactory, testConfig, umlKernelEnvironment } from "../dist/config/index.js";
import { planConfig } from "../dist/config/plan.js";

test("Kernel Environment 独立复用并展开自动 Test Module Workflow", () => {
  const environment = umlKernelEnvironment({
    kernel: { sourceDir: "vendor/linux", arch: "um", timeoutMs: 20 * 60_000 },
    busybox: { sourceDir: "vendor/busybox", timeoutMs: 10 * 60_000 },
    moduleDefaults: { headers: ["include/**/*.h"], defines: { DRIVER_TEST: 1 }, timeoutMs: 5 * 60_000 },
    runtime: { maxRegistries: 64, eventCapacity: 512 },
  });
  const factory = kernelCTestJobFactory({ kernelEnvironment: environment, defaults: { tags: ["kernel-unit"] } });
  const job = factory({ id: "unit.utils.queue", tests: ["test/unit/queue_test.c"], sources: ["src/queue.c"], headers: ["src/queue.h"], module: { timeoutMs: 7 * 60_000 }, guestPrograms: [{ name: "fixture", sources: ["test/guest.c"] }] });
  const plan = planConfig(testConfig({ jobs: [job] }))[0];
  assert.equal(plan.id, "unit.utils.queue");
  assert.deepEqual(plan.workflow.map((step) => step.kind), ["kernelBuild", "busyboxBuild", "kernelModuleBuild", "generatedKernelTestModule", "umlGuestProgramBuild", "umlRootfsBuild", "umlStart", "cTestRun", "umlLogs"]);
  assert.deepEqual(plan.workflow[3].details.suites, ["queue"]);
  assert.deepEqual(plan.workflow[3].details.headers, ["include/**/*.h", "src/queue.h"]);
  assert.deepEqual(plan.workflow[4].details.sources, ["test/guest.c"]);
  assert.equal(plan.workflow[0].timeoutMs, 20 * 60_000);
  assert.equal(plan.workflow[1].timeoutMs, 10 * 60_000);
  assert.equal(plan.workflow[2].timeoutMs, 5 * 60_000);
  assert.equal(plan.workflow[3].timeoutMs, 7 * 60_000);
  assert.deepEqual(job.tags, ["kernel-unit"]);

  const defaultPlan = planConfig(testConfig({ jobs: [factory({ id: "unit.utils.stack", tests: ["test/unit/stack_test.c"] })] }))[0];
  assert.equal(defaultPlan.workflow[2].timeoutMs, 5 * 60_000);
  assert.equal(defaultPlan.workflow[3].timeoutMs, 5 * 60_000);
});

test("Kernel Job 拒绝手写 Environment", () => {
  assert.throws(() => kernelCTestJob({ id: "unit.invalid", kernelEnvironment: {}, tests: ["test.c"] }), /umlKernelEnvironment/u);
});


test("UML 环境允许省略源码目录，并拒绝显式空路径", () => {
  assert.doesNotThrow(() => umlKernelEnvironment({kernel:{},busybox:{}}));
  assert.throws(() => umlKernelEnvironment({kernel:{sourceDir:""},busybox:{}}), /kernel.sourceDir/);
  assert.throws(() => umlKernelEnvironment({kernel:{},busybox:{sourceDir:"   "}}), /busybox.sourceDir/);
});

test('源码 Kernel extraModules 的目标引用可查询，名称重复、混用字段和跨架构明确诊断',()=>{
 const kernelEnvironment=umlKernelEnvironment({kernel:{},busybox:{}});
 const job=kernelCTestJob({id:'declared',kernelEnvironment,tests:['test.c'],extraModules:[{target:'cmoe'},{name:'helper',sourceDir:'driver',output:'helper.ko'}]});
 assert.deepEqual(job.workflow.filter(step=>step.kind==='kernelTargetModule').map(step=>step.name),['cmoe']);
 assert.deepEqual(job.workflow.find(step=>step.kind==='umlRootfsBuild').details.modules,['cautest_kernel','cmoe','helper','declared']);
 for(const extraModules of [[{target:'cmoe'},{target:'cmoe'}],[{target:'declared'}],[{target:'cautest_kernel'}]])assert.throws(()=>kernelCTestJob({id:'declared',kernelEnvironment,tests:['test.c'],extraModules}),/重复|保留/);
 assert.throws(()=>kernelCTestJob({id:'declared',kernelEnvironment,tests:['test.c'],extraModules:[{target:'cmoe',sourceDir:'wrong'}]}),/unknown fields/);
 assert.throws(()=>kernelCTestJob({id:'declared',kernelEnvironment:umlKernelEnvironment({kernel:{arch:'arm'},busybox:{}}),tests:['test.c'],extraModules:[{target:'cmoe'}]}),/x86_64 UML/);
});
