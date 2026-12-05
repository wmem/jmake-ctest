{% section id="jmake-ctest:use:reference:config" title="配置 API 索引" %}

工程在 jmake.js 导出 ctest 对象，Jmake 在需要时调用 `jobs(factory)`。factory 是插件传入的 API 对象，不是要由工程实现的回调；它包含标准构造器，以及绑定当前 Core Context 的便捷入口。先查本页常用配置，精确 TypeScript 声明由安装包 dist/index.d.ts 导出。

```js
export const ctest = {
  selection: {defaultEnvironment: 'host'},
  defaults: {stepTimeoutMs: 60000},
  profiles: [{id: 'ci', reporters: ['json', 'junit'], env: {MODE: 'ci'}}],
  jobs: factory => [factory.native({id: 'unit.math', tests: ['math_test.c'], suites: ['math']})]
}
export default () => {}
```

这是配置片段，安装和测试 C 文件见[完整 Native 示例](../../../README.md)。普通 Node 使用包入口导入标准构造器；工程中用 `await api.use('@wmem/jmake-ctest')` 获取公开 API，无需根目录 Node 解析碰巧找到私有模块。

## Jmake 绑定 Factory

| 入口 | 输入与作用 | 深入了解 |
| --- | --- | --- |
| `factory.native(input)` | tests 等源码参数，或 artifact 指向已有可执行目标；绑定当前构建上下文 | [Native 参数](native.md)、[构建交接](../build-provider.md) |
| `factory.kernel(input)` | kernelEnvironment 和测试源码，或 kernel-context 下的模块产物 | [Kernel/UML](../scenarios/kernel-uml.md) |
| `factory.driver(input)` | kernelEnvironment、drivers、guest；Guest 源码可配合 Driver Target/Makefile，Guest Target 使用完整 artifact 路线 | [Driver ABI](../scenarios/linux-driver-abi.md) |
| `factory.mcu(input)` | firmware 配置或 artifact，以及 Board/Transport | [MCU 模拟](../scenarios/mcu-simulated.md)、[实机接入](../scenarios/mcu-real.md) |
| `factory.system(input)` | file 加载 JS 测试；steps 则创建按步骤结果判定的通用 Job | [System](../scenarios/system-script.md)、[Workflow](../writing/workflow.md) |
| `factory.artifactBuildStep(input)` | 默认绑定当前 BuildProvider 的产物构建 Step | [构建交接](../build-provider.md) |

例如 nativeCTestJob 是标准源码构造器；factory.native 还负责将其接入当前 Core 的受管构建，或选择 artifact 形式。它们不是两个分类系统，创建的仍是同一种 Job/Workflow。

## 根配置与默认值

| 字段 | 类型和默认值 | 作用 |
| --- | --- | --- |
| `jobs` | Job 数组，或返回该数组的异步/同步 factory 函数 | Jmake 接入入口；普通 testConfig() 只接受数组 |
| `selection.defaultEnvironment` | 可选环境选择表达式，如 host、host\|uml 或 * | 未显式 --env 时使用；语法与 --env 相同，见[选择规则](selection.md) |
| `defaults` | 可选对象 | 目录、超时与准备并发默认项，见下表 |
| `profiles` | 默认空数组；每项含 id、可选 reporters/env | --profile 选择运行环境变量和 Reporter；不等于产物构建 Profile |
| `collectors` | 默认空数组，元素由 runCollector() 创建 | 所有选中 Job 后的收集，失败和取消后仍尝试，见[Workflow](../writing/workflow.md) |

Jmake 会注入以下目录。使用自定义 Core buildRoot 时，默认路径随之改变；显式 defaults 覆盖相应项。

| defaults 字段 | Jmake 默认值 | 作用 |
| --- | --- | --- |
| `cacheDir` | build/.ctest/cache | 构建缓存 |
| `workDir` | build/.ctest/work | 工作目录 |
| `generatedDir` | build/.ctest/generated | 自动生成的源码和配置 |
| `resultDir` | build/.ctest/results | 本次运行报告的根目录 |
| `stepTimeoutMs` | 60000 | 无单独超时的 Step 预算，单位毫秒 |
| `jobTimeoutMs` | 未设置 | 可选的整个 Job 预算，单位毫秒 |
| `prepareJobs` | 3 | 同时准备的 Job 数，优先级低于 CLI、进程环境和工程 `.env`，见[命令](../commands.md#跨-job-提前准备) |

直接在普通 Node 程序调用 testConfig() 时，没有 Jmake 注入目录，目录默认位于 .cautest/{cache,work,generated,results}。两种接入不要混淆。

## 公共 Job 参数

所有标准构造器、Artifact Factory 和 testJob() 共用以下字段；未知分类字段会报配置错误。

| 字段 | 类型和默认值 | 作用 |
| --- | --- | --- |
| `id` | 必填字符串，整个工程唯一 | 稳定的调度和查询身份，点号可表达命名层级 |
| `description` | 字符串，默认空 | 人读用途说明 |
| `scope` | smoke/regression/release/full，默认 regression | 逐级包含的执行范围 |
| `tags` | 字符串数组，默认空 | 显式精确标签，不自动加入类型标签 |
| `environment` | 可省略的单值字符串 | 逻辑环境；省略表示通用，不是进程 env 或 UML 配置对象 |
| `enabled` | 布尔，默认 true | false 的 Job 可查询，运行始终排除 |
| `prepareThrough` | 可选 prepare/build | 允许提前串行执行的连续阶段前缀；省略则不提前准备，见[Workflow](../writing/workflow.md#跨-job-提前准备) |
| `timeoutMs` | 可选正数，毫秒 | Job 实际执行预算，优先于项目默认；准备和后续执行累计计时，准备完成后的调度等待不消耗预算 |
| `env` | 字符串映射，默认空 | 注入本 Job 的 Step 进程环境 |
| `policy` | 可选对象 | 结果和失败策略，见下表 |

| policy 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `resultMode` | cases | cases 要求 Case 结果；steps 允许按通用步骤结果判定 |
| `allowEmpty` | false | cases 模式无 Case 时，false 返回 ERROR，true 返回 SKIP |
| `stopOnTestFailure` | false | Case FAIL 后是否停止后续普通 Run Step |

steps 模式中，正常执行完的步骤返回 SUCCESS，显式 FAIL 保留 FAIL，异常、超时或清理失败返回 ERROR，全部步骤未执行时返回 SKIP。实际产生的 Case 结果仍保留自己的 FAIL/ERROR/SKIP 语义，无需为通用任务伪造 Suite 或 Case。

范围、OR/AND、默认环境与旧配置迁移见[分类与选择](selection.md)；Kernel/Driver 的 UML 构建对象使用 kernelEnvironment。

## 公共 C Test 运行参数

Native、Kernel、Driver 和 MCU 的 run 对象使用同一套 C Test 调试字段，筛选发生在选中 Job 内部，不改变 Job 分类。

| run 字段 | 类型和规则 |
| --- | --- |
| `include/exclude` | suite/case Pattern 数组 |
| `suite/case/parameter` | 单字符串或字符串数组，发现阶段筛选 |
| `suitePolicy` | CONTINUE（默认）、STOP_ON_FAIL 或 STOP_ON_ERROR |
| `caseTimeoutMs/runTimeoutMs` | 可选毫秒预算，分别作用于单 Case 和一次 C Test Run |
| `session` | connect/handshake/discovery/run/drain/close 到毫秒预算的可选映射 |
| `expectedBuildId` | 可选字符串，约束 HELLO 中的 Build ID |
| `stepTimeoutMs` | 整个 Run Step 的超时，不能延长前面的编译预算 |

具体协议选择和 CLI 临时覆盖见[命令参考](cli.md)，Native 的默认预算和编译参数见[Native 参数](native.md)。

Linux 本机/SSH 的 `linuxMachineEnvironment`、`linuxProcess` 和 `linuxKernel` 参数与两种结果模式见 [Linux 机器测试](../scenarios/linux-machine.md)，公开类型为 `LinuxMachineEnvironmentInput`、`LinuxProcessCTestJobInput`、`LinuxKernelCTestJobInput`。

## 标准构造器与类型入口

| 函数 | 主要 Interface | 声明文件 |
| --- | --- | --- |
| `testConfig()` | `TestConfigInput`、`TestConfigDefaultsInput`、`TestProfileInput` | `dist/config/schema/common.d.ts` |
| `testJob()` | `TestJobInput`、`TestJobCommonInput` | `dist/config/schema/common.d.ts` |
| `withJobDefaults()` | `TestJobFactory`、`JobInputWithDefaults` | `dist/config/schema/common.d.ts` |
| `jobNamespace()` | `JobNamespaceInput`、`NamedJobDefinition` | `dist/config/schema/common.d.ts` |

## 标准 Job Factory

| 场景函数 | 主要 Interface | 声明文件 |
| --- | --- | --- |
| `nativeCTestJob()` | `NativeCTestJobInput` | `dist/config/schema/native.d.ts` |
| `nativeCTestJobFactory()` | `NativeCTestJobFactoryInput` | `dist/config/schema/native.d.ts` |
| `umlKernelEnvironment()` | `UmlKernelEnvironmentInput` | `dist/config/schema/kernel.d.ts` |
| `kernelCTestJob()` | `KernelCTestJobInput` | `dist/config/schema/kernel.d.ts` |
| `kernelCTestJobFactory()` | `KernelCTestJobFactoryInput` | `dist/config/schema/kernel.d.ts` |
| `driverAbiCTestJob()` | `DriverAbiCTestJobInput` | `dist/config/schema/driver.d.ts` |
| `driverAbiCTestJobFactory()` | `DriverAbiCTestJobFactoryInput` | `dist/config/schema/driver.d.ts` |
| `mcuCTestJob()` | `McuCTestJobInput` | `dist/config/schema/mcu.d.ts` |
| `scriptSystemTestJob()` | `ScriptSystemTestJobInput` | `dist/config/schema/system.d.ts` |

公共 C Test 选择、Case/Run/Step 超时、Suite Policy 和 Session 参数由 `CTestRunInput` 定义，位于 `common.d.ts`。

## System Script 和标准 Step

`defineScriptTest()` 的上下文、断言与 `exec` 接口位于 `dist/system/script-test.d.ts`。进程、Ready Probe、外部结果和日志 Step 位于 `dist/steps/system.d.ts`：

| 能力 | 入口 |
| --- | --- |
| 启动或附加进程 | `processStart()`、`processAttach()` |
| 等待 Ready | `waitForReady()`、`waitReady()` |
| 执行命令 | `execStep()`、`shellExec()` |
| 接入已有测试结果 | `externalTest()`、`parseJsonResults()`、`parseJUnit()` |
| 收集日志或自定义 Collect | `collectLogs()`、`collectStep()` |
| 所有 Job 完成后的 Run 收集 | `runCollector()`、`testConfig.collectors` |

## Workflow 组合和扩展

配置入口还公开以下高级能力：

- `defineFragment()`、`standardJobFragment()`、`composeJobWorkflows()`：复用标准 Job 的 Workflow；
- `defineStep()`、`testJob()`：标准 Job 无法表达时创建自定义 Step；
- `SimulatedMcuBoard`、`McuBoardAdapter`、`McuCtpTransport`：实现或测试 MCU Board 接入；
- `ProcessTransport`、`StreamTransport`、`CTestSession`：程序化接入 CTP3 Target；
- `executeWorkflow()`、`executeRun()` 和 Reporter 函数：嵌入式调用执行与报告层。

这些入口的类型由 `dist/config/index.d.ts` 继续导出到相应声明文件。普通 `ctest.jobs(factory)` 不需要直接使用执行器、Cache、协议解析器或 Result Writer；它们属于扩展接口，不是生成标准 Job 的必读内容。

## C 测试与 Probe Header

| 用途 | 权威文件 |
| --- | --- |
| Case、Suite、Fixture、Assertion、日志 | `assets/cautest-c/include/cautest/cautest.h` |
| CTP3 协议常量和 Frame | `assets/cautest-c/include/cautest/ctp3.h` |
| MCU 收发回调、静态 Runtime 配置和轮询接口 | `assets/cautest-c/include/cautest/mcu.h` |
| Kernel Test Runtime | `assets/cautest-c/target/linux-kernel/include/cautest/kernel_runtime.h` |
| Driver Test-only Probe | `assets/cautest-c/platform/linux-kernel/include/cautest/probe.h` |
| UML Guest Probe Client | `assets/cautest-c/agent/uml-guest-agent/probe_client.h` |

常用 C 写法先读[编写 C 测试](../writing/c-tests.md)，只有实现 Platform Adapter 或协议接入时才需要继续阅读底层 Header。

MCU 接入、静态内存、RTOS 测试线程及板端/主机职责见[真实 MCU 接入](../scenarios/mcu-real.md)。



当前请求与角色接口另见[BuildProvider](../build-provider.md)：`JmakeBuildProvider`、`receiptFor`、`nativeTarget`、`mcuTarget`、`mcuRuntime`、`mcuProviderJob`、`lazyMcuBoard`；工厂 `factory.artifactBuildStep` 默认绑定当前 Context。

{% /section %}
