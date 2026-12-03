import assert from "node:assert/strict";
import { access, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { driverAbiCTestJobFactory, testConfig, umlKernelEnvironment } from "../dist/config/index.js";
import { planConfig } from "../dist/config/plan.js";
import { runNativeSession } from "../dist/protocol/native-session.js";
import { buildDriverGuestCTest } from "../dist/uml/runtime.js";

test("Driver ABI Job 使用唯一 Schema 展开 Driver、Guest 和 UML Workflow", () => {
  const environment = umlKernelEnvironment({
    kernel: { sourceDir: "linux", timeoutMs: 20 * 60_000 },
    busybox: { sourceDir: "busybox", timeoutMs: 10 * 60_000 },
  });
  const job = driverAbiCTestJobFactory({ kernelEnvironment: environment })({ id: "integration.driver.demo", drivers: [{ name: "demo", sourceDir: "driver", output: "demo.ko" }], guest: { tests: ["test/driver_test.c"] } });
  const plan = planConfig(testConfig({ jobs: [job] }))[0];
  assert.deepEqual(plan.workflow.map((step) => step.kind), ["kernelBuild", "busyboxBuild", "kernelModuleBuild", "driverGuestCTestBuild", "umlRootfsBuild", "umlStart", "cTestRun", "umlLogs"]);
  assert.equal(plan.workflow[0].timeoutMs, 20 * 60_000);
  assert.equal(plan.workflow[1].timeoutMs, 10 * 60_000);
});

test("Linux Driver 示例同时引入公共版本与 Kernel Probe Header", async () => {
  const project = path.resolve(new URL("..", import.meta.url).pathname);
  const makefile = await readFile(path.join(project, "examples/linux-driver/driver/Makefile"), "utf8");
  assert.match(makefile, /-I\$\(CAUTEST_C_ROOT\)\/include/u);
  assert.match(makefile, /-I\$\(CAUTEST_C_ROOT\)\/platform\/linux-kernel\/include/u);
  assert.match(makefile, /example_driver-y := example_driver_main\.o example_driver_value\.o/u);
});

test("Driver Guest C Test 自动生成 Registry 和入口并可执行 CTP3", async () => {
  const project = path.resolve(new URL("..", import.meta.url).pathname);
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cautest-v2-driver-guest-"));
  const signal = new AbortController().signal;
  const artifact = await buildDriverGuestCTest("integration.driver.smoke", { tests: ["test/fixtures/native/smoke_test.c"], suites: ["smoke"] }, {
    job: { id: "integration.driver.smoke", env: {} }, signal, state: new Map(), output() {},
    project: { configDir: project, resultDir: path.join(temporary, "results"), cacheDir: path.join(temporary, "cache"), generatedDir: path.join(temporary, "generated"), workDir: path.join(temporary, "work") },
  });
  const session = await runNativeSession({ program: artifact.path, cwd: project, env: process.env, expectedBuildId: artifact.buildId, run: { include: ["smoke/passes"] }, signal });
  assert.equal(session.groups[0].cases[0].status, "PASS");
  assert.equal(session.selection[0].name, "smoke/passes");
});

test("Linux Driver 典型示例的多个 Guest 测试文件可以共同构建", async () => {
  const project = path.resolve(new URL("..", import.meta.url).pathname);
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cautest-v2-driver-example-"));
  const artifact = await buildDriverGuestCTest("integration.driver.example", {
    tests: ["examples/linux-driver/guest/**/*_test.c"],
    headers: ["examples/linux-driver/include/**/*.h"],
    suites: ["driver_api", "driver_contract"],
  }, {
    job: { id: "integration.driver.example", env: {} }, signal: new AbortController().signal, state: new Map(), output() {},
    project: { configDir: project, resultDir: path.join(temporary, "results"), cacheDir: path.join(temporary, "cache"), generatedDir: path.join(temporary, "generated"), workDir: path.join(temporary, "work") },
  });
  await assert.doesNotReject(access(artifact.path));
});

test("Driver Guest 构建兑现自定义缓存目录、禁用缓存和 fingerprintEnv", async () => {
  const project = path.resolve(new URL("..", import.meta.url).pathname);
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cautest-v2-driver-cache-"));
  const context = {
    job: { id: "integration.driver.cache", env: {} }, signal: new AbortController().signal, state: new Map(), output() {},
    project: { configDir: project, resultDir: path.join(temporary, "results"), cacheDir: path.join(temporary, "cache"), generatedDir: path.join(temporary, "generated"), workDir: path.join(temporary, "work") },
  };
  const environmentName = `CAUTEST_CACHE_TEST_${process.pid}`;
  const previous = process.env[environmentName];
  try {
    process.env[environmentName] = "first";
    const first = await buildDriverGuestCTest("integration.driver.cache", {
      tests: ["test/fixtures/native/smoke_test.c"], suites: ["smoke"],
      cache: { directory: path.join(temporary, "custom"), fingerprintEnv: [environmentName] },
    }, context);
    assert.equal(first.path.startsWith(path.join(temporary, "custom", "driver-guest")), true);
    process.env[environmentName] = "second";
    const second = await buildDriverGuestCTest("integration.driver.cache", {
      tests: ["test/fixtures/native/smoke_test.c"], suites: ["smoke"],
      cache: { directory: path.join(temporary, "custom"), fingerprintEnv: [environmentName] },
    }, context);
    assert.notEqual(first.buildId, second.buildId);

    const profileInput = { tests: ["test/fixtures/native/smoke_test.c"], suites: ["smoke"] };
    const profileOne = await buildDriverGuestCTest("integration.driver.profile", profileInput, { ...context, job: { ...context.job, env: { CAUTEST_PROFILE_ENV: "profile-one" } } });
    const profileTwo = await buildDriverGuestCTest("integration.driver.profile", profileInput, { ...context, job: { ...context.job, env: { CAUTEST_PROFILE_ENV: "profile-two" } } });
    assert.notEqual(profileOne.buildId, profileTwo.buildId);

    const disabledInput = { tests: ["test/fixtures/native/smoke_test.c"], suites: ["smoke"], cache: { enabled: false } };
    const disabled = await buildDriverGuestCTest("integration.driver.no-cache", disabledInput, context);
    assert.equal(disabled.path.startsWith(path.join(temporary, "work", "driver-guest")), true);
    const marker = path.join(path.dirname(disabled.path), "stale-marker");
    await writeFile(marker, "stale");
    await buildDriverGuestCTest("integration.driver.no-cache", disabledInput, context);
    await assert.rejects(access(marker));
  } finally {
    if (previous === undefined) delete process.env[environmentName];
    else process.env[environmentName] = previous;
  }
});

test('Driver 源码 Guest 支持 Target、Makefile 和混用，按 Guest 模式分派且不构建',async()=>{
 const {driverAbiCTestJob}=await import('../dist/config/index.js');const {jobFactory}=await import('../dist/jmake/command.js');
 let builds=0;const factory=jobFactory({paths:{projectDir:process.cwd(),buildRoot:process.cwd()+'/build'},async build(){builds++;throw Error('query must not build');}});
 const kernelEnvironment=umlKernelEnvironment({kernel:{},busybox:{}}),guest={tests:['guest_test.c'],sources:['helper.c'],headers:['api.h'],includeDirs:['include'],defines:{TESTING:1},cflags:['-Wall'],ldflags:['-lm']};
 for(const probe of [undefined,{}])for(const drivers of [[{target:'consumer'}],[{name:'legacy',sourceDir:'driver',output:'legacy.ko'},{target:'consumer'}]]){
  for(const make of [input=>driverAbiCTestJob(input),input=>factory.driver(input)]){
   const job=make({id:'driver.targets',kernelEnvironment,drivers,guest,...(probe===undefined?{}:{probe})});
   assert(job.workflow.some(step=>step.kind==='kernelTargetModule'));assert(!job.workflow.some(step=>step.name==='cautest_kernel'));
   const step=job.workflow.find(step=>step.kind==='driverGuestCTestBuild');const {provider,...details}=step.details;assert.deepEqual(details,guest);assert.equal(job.workflow.filter(step=>step.name==='cautest_probe').length,probe===undefined?0:1);
  }
 }
 assert.equal(builds,0);
 assert.throws(()=>factory.driver({id:'bad',kernelEnvironment,drivers:[{target:'consumer'}],guest:{target:'guest',tests:['test.c']}}),/不能同时/);
 assert.throws(()=>driverAbiCTestJob({id:'bad',kernelEnvironment,drivers:[{target:'same'},{target:'same'}],guest}),/重复/);
 assert.throws(()=>driverAbiCTestJob({id:'bad',kernelEnvironment,drivers:[{target:'consumer',sourceDir:'bad'}],guest}),/unknown fields/);
 assert.throws(()=>driverAbiCTestJob({id:'bad',kernelEnvironment,drivers:[{target:'consumer'}],guest,probe:{makeVariables:{CUSTOM:1}}}),/仅适用于 Makefile/);
 const artifact=factory.driver({id:'artifact',kernelEnvironment,drivers:[{target:'consumer'}],guest:{target:'guest'}});assert(artifact.workflow.some(step=>step.kind==='artifactBuild'));assert(!artifact.workflow.some(step=>step.kind==='driverGuestCTestBuild'));
});
