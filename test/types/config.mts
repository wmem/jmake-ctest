import {
  selectJobs,
  type JobSelectionInput,
  defineStep,
  defineFragment,
  standardJobFragment,
  defineScriptTest,
  externalTest,
  jobNamespace,
  nativeCTestJob,
  nativeCTestJobFactory,
  processStart,
  kernelCTestJobFactory,
  driverAbiCTestJobFactory,
  mcuCTestJob,
  scriptSystemTestJob,
  umlKernelEnvironment,
  testJob,
  withJobDefaults,
  type TestJobCommonInput,
  type TestJobFactory,
  type WorkflowStep,
} from "../../dist/config/index.js";

interface FixtureInput extends TestJobCommonInput {
  readonly source: string;
  readonly scope: 'regression';
  readonly workflow: readonly WorkflowStep[];
}

const run = defineStep({ kind: "typeFixture", phase: "run", execute() {} });
testJob({id: "system.generic", scope: 'regression', policy: {resultMode: "steps"}, workflow: [run]});
// @ts-expect-error resultMode 只有 cases 和 steps 两种。
testJob({id: "system.invalid", scope: 'regression', policy: {resultMode: "automatic"}, workflow: [run]});
const fixture: TestJobFactory<FixtureInput> = (input) => testJob({
  id: input.id,
  scope: input.scope,
  workflow: input.workflow,
});
const configured = withJobDefaults(fixture, { scope: 'regression', workflow: [run] });

configured({ id: "unit.direct", source: "direct.c" });
testJob({ id: "unit.fragment", scope: 'regression', workflow: [standardJobFragment(nativeCTestJob({ id: "unit.fragment.source", tests: ["source.c"] }), { phases: ["build"] }), defineFragment(run)] });
jobNamespace({
  namespace: "unit.utils",
  source: import.meta.url,
  factory: configured,
  definitions: [{ name: "queue", source: "queue.c" }],
});

nativeCTestJob({ id: "unit.native.smoke", tests: ["test/**/*_test.c"] });
nativeCTestJobFactory({ defaults: { build: { compiler: "clang" } } })({
  id: "unit.native.clang",
  tests: ["test/clang_test.c"],
});

const uml = umlKernelEnvironment({ kernel: { sourceDir: "vendor/linux" }, busybox: { sourceDir: "vendor/busybox" } });
kernelCTestJobFactory({ kernelEnvironment: uml })({ id: "unit.kernel.queue", tests: ["test/queue_test.c"] });
driverAbiCTestJobFactory({ kernelEnvironment: uml })({ id: "integration.driver", drivers: [{ name: "driver", sourceDir: "driver", output: "driver.ko" }], guest: { tests: ["test/driver.c"] } });
mcuCTestJob({ id: "component.mcu", firmware: { kind: "existing", file: "build/firmware" }, board: { kind: "simulated", maxReadSize: 3, maxWriteSize: 2, disconnectOnce: 20 }, reconnects: 1, recoverTimeouts: true });
scriptSystemTestJob({ id: "system.api", file: "test/api.test.mjs" });
defineScriptTest(async ({ test, exec, signal, env }) => {
  await exec({ program: "true" });
  signal.throwIfAborted();
  await test.case("typed", async (context) => {
    context.expectEqual(env.VALUE, "expected");
    context.assertEqual({ value: 1 }, { value: 1 });
    context.fail("typed failure");
    context.attach("evidence", { value: 1 });
    await context.wait(1);
  }, { timeoutMs: 100 });
});
processStart({ program: "node", args: ["server.mjs"], ready: { kind: "http", url: "http://127.0.0.1:3000/health" } });
externalTest({ program: "tool", resultAdapter: "junit" });

// @ts-expect-error Native C Test 的 tests 是非空必填字段。
nativeCTestJob({ id: "unit.native.missing" });

// @ts-expect-error 绑定公共默认值后，未提供默认值的 source 仍然必填。
configured({ id: "unit.missing" });

// @ts-expect-error definitions 的 Schema 必须与 factory 输入一致。
jobNamespace({ namespace: "unit.invalid", source: import.meta.url, factory: configured, definitions: [{ name: "bad" }] });

const selection: JobSelectionInput = { selectors: ["unit.*"], scope: "regression", tags: ["native"], includeDisabled: true };
const selected = selectJobs([configured({ id: "unit.selection", source: "selection.c" })], selection);
// @ts-expect-error The public selector returns an immutable collection.
selected.push(configured({ id: "unit.invalid.push", source: "selection.c" }));
// @ts-expect-error Scalar tags are not silently converted into a list.
selectJobs([], { tags: "native" });

// npm self-reference resolves the same public declarations as the standalone API.
import { selectJobs as npmSelectJobs } from "@wmem/jmake-ctest";
npmSelectJobs([], { tags: ["native"] });

import {kernelArtifactJob, driverArtifactJob, nativeArtifactJob, type BuildProvider, type NativeArtifactJobInput} from "@wmem/jmake-ctest";
const artifactProvider: BuildProvider = {async build() { throw new Error("type-only fixture"); }};
const coveredArtifact: NativeArtifactJobInput = {id:"unit.native.covered",provider:artifactProvider,artifact:{target:"test.covered"},coverage:{tool:"gcov",timeoutMs:30000}};
nativeArtifactJob(coveredArtifact);
// @ts-expect-error 覆盖率只接受明确的收集参数。
nativeArtifactJob({...coveredArtifact,coverage:{unknown:true}});
const artifactEnvironment = umlKernelEnvironment({kernel:{sourceDir:"linux"},busybox:{sourceDir:"busybox"}});
kernelArtifactJob({id:"unit.kernel.artifact",kernelEnvironment:artifactEnvironment,provider:artifactProvider,artifact:{target:"kernel.test",output:"ko"}});
driverArtifactJob({id:"integration.driver.artifact",kernelEnvironment:artifactEnvironment,provider:artifactProvider,drivers:[{target:"driver",output:"ko"}],guest:{target:"guest"}});
// @ts-expect-error Driver artifacts always need a separate Guest reference.
driverArtifactJob({id:"integration.missing.guest",kernelEnvironment:artifactEnvironment,provider:artifactProvider,drivers:[{target:"driver"}]});

import {nativeTarget,mcuTarget,mcuRuntime,type JmakeTarget} from '@wmem/jmake-ctest';
const nativeSpec:JmakeTarget=nativeTarget({tests:['test.c'],suites:['sample']});
const firmwareSpec=mcuTarget({firmware:{kind:'existing',file:'build/firmware.elf',buildId:'app-v1'}});
const runtime=await mcuRuntime({paths:{targetDir:'/tmp/compile-only'}},{suites:['sample']});
// @ts-expect-error Explicit C symbols, not numeric suite IDs.
await mcuRuntime({paths:{targetDir:'/tmp/compile-only'}},{suites:[1]});

// 源码路径允许由运行工程的环境变量或 .env 提供。
umlKernelEnvironment({kernel: {}, busybox: {}});

// @ts-expect-error level 已移除，不能与新分类共存。
testJob({id:'old-level',level:'unit',workflow:[run]});
// @ts-expect-error collections 已移除。
nativeCTestJob({id:'old-collection',tests:['test.c'],collections:['smoke']});
// @ts-expect-error testEnvironment 已移除。
nativeCTestJob({id:'old-env',tests:['test.c'],testEnvironment:'board'});
// @ts-expect-error environment 是字符串分类，UML 对象必须写在 kernelEnvironment。
kernelCTestJobFactory({environment:uml});
// @ts-expect-error scope 是单值。
selectJobs([], {scope:['smoke','regression']});
// @ts-expect-error environment 是单个环境表达式。
selectJobs([], {environment:['host','board']});

driverAbiCTestJobFactory({kernelEnvironment:uml})({
 id:'integration.target-driver',drivers:[{target:'consumer',profile:'test',role:'ko'},{name:'legacy',sourceDir:'driver',output:'legacy.ko'}],
 guest:{tests:['guest_test.c'],sources:['helper.c'],headers:['api.h'],includeDirs:['include'],defines:{TESTING:1},cflags:['-Wall'],ldflags:[]}
});
// @ts-expect-error 源码 Guest 入口不能使用 Guest Target。
driverAbiCTestJobFactory({kernelEnvironment:uml})({id:'invalid.guest',drivers:[{target:'driver'}],guest:{target:'guest'}});

import {linuxMachineEnvironment,linuxProcess,linuxKernel,testConfig} from '@wmem/jmake-ctest';
const linuxMachine=linuxMachineEnvironment({connection:{type:'remote',host:'board'},kernel:{buildDir:'kernel',arch:'arm64',crossCompile:'aarch64-linux-gnu-'}});
linuxProcess({id:'machine.source',machine:linuxMachine,tests:['case.c']});
linuxProcess({id:'machine.external',machine:linuxMachine,program:{file:'program'},result:{adapter:'junit',file:'result.xml'}});
linuxKernel({id:'machine.kernel',machine:linuxMachine,tests:['case.c']});
nativeCTestJob({id:'prepared.native',tests:['test.c'],prepareThrough:'build'});
linuxProcess({id:'prepared.machine',machine:linuxMachine,tests:['case.c'],prepareThrough:'prepare'});
testConfig({defaults:{prepareJobs:3},jobs:[]});
// @ts-expect-error 提前准备只能覆盖 prepare 或 build 前缀。
testJob({id:'prepared.invalid',prepareThrough:'run',workflow:[run]});
// @ts-expect-error Linux 机器不接受 UML 架构。
linuxMachineEnvironment({connection:{type:'local'},kernel:{buildDir:'kernel',arch:'um'}});
// @ts-expect-error Linux 机器 Kernel 不支持 GCOV 收集。
linuxKernel({id:'machine.coverage',machine:linuxMachine,tests:['case.c'],coverage:{}});
