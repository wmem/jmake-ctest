{% section id="jmake-ctest:use:index" title="jmake-ctest 使用" %}

在 `jmake.js` 静态导出普通 `ctest` 对象，以 `jobs(factory)` 延迟构造原 TestJob/Workflow。模块由 `install.modules` 安装，命令为 `jmake ctest`。本地分发先在包源码运行 `npm run build && npm pack`，将生成 tarball 的绝对路径写入安装声明；Git 分发使用明确 Git URL/commit 的 npm 安装来源。Core 把模块安装到工程私有 `.jmake/modules`，工程无需偶然从 Node 的父目录找到 Jmake 或本包。

可复制的 Native 示例见 [README](../../README.md) 和 [完整示例](../../examples/c-lib/README.md)。先执行 `jmake install`；`jmake ctest --list` 和 `--plan` 不构建或启动资源。API 与结果语义保留在生成的 TypeScript 声明和 [完整基线映射](../development/jmake-migration.md) 中。

整体边界与集合/环境的精确选择规则见[测试组织模型](overview.md)。

## 五类 Job

`factory` 包含完整原普通 API：`testJob`、`defineStep`、`defineFragment`、`composeJobWorkflows`、`standardJobFragment`、`withJobDefaults`、`jobNamespace`、`runCollector`、全部五类构造函数、资源/协议/报告函数。`native/kernel/driver/mcu/system` 是方便入口。直接导入的标准构造器及其 Factory、组合后的标准 build Step 也会在 Jmake 命令执行时绑定完整 Core 构建。

```js
export const ctest = {
  profiles: [{id: 'ci', reporters: ['json', 'junit'], env: {MODE: 'ci'}}],
  jobs(f) {
    const environment = f.umlKernelEnvironment({
      kernel: {sourceDir: process.env.KERNEL_SRC, preparedOutput: process.env.KERNEL_OUTPUT, arch: 'um'},
      busybox: {sourceDir: process.env.BUSYBOX_SRC, preparedBinary: process.env.BUSYBOX_BINARY},
      moduleDefaults: {jobs: 1}
    })
    return [
      f.native({id: 'math', tests: ['tests/math.c'], sources: ['src/math.c'], suites: ['math'], coverage: {}}),
      f.kernel({id: 'kernel', environment, tests: ['tests/kernel.c'], suites: ['kernel']}),
      f.driver({id: 'driver', environment, probe: {},
        drivers: [{name: 'product', sourceDir: 'driver', output: 'product.ko'}],
        guest: {tests: ['tests/driver.c'], suites: ['driver_api']}}),
      f.mcu({id: 'mcu-model', firmware: {kind: 'host-simulated', output: 'build/firmware', sources: ['tests/firmware.c']}}),
      f.system({id: 'check', steps: [{program: 'node', args: ['check.mjs']}]})
    ]
  }
}
```

Kernel 使用实际 `ARCH=um` 的 Linux、静态 BusyBox、原 guestagent/rootfs/CTP3 算法。preparedOutput 必须是已真实构建的 O= 输出树，preparedBinary 必须是静态 ELF；两者作为输入复制到当前请求受管角色。prepared 输入与 configFragments 不同时配置，应先准备匹配的输入或使用原源码构建分支。完整原源码构建、Kconfig fragments、额外模块符号、覆盖率与日志算法仍可使用。固定内层 make 并行度由 Job 明确指定。客体 `.ko` ABI 需匹配真实 kernel.release/config/symbols，不能将 UML 6.8.12 称为发行版另一 ABI。

Driver 保留多个模块/extraModules 符号依赖、可选 probe 和静态用户态 guest 程序。实际 read/ioctl Case 在客体内执行。普通 `@jmake/linux` Target 的 `ko/symvers/abi` 也可由 artifact Driver Job 消费；`drivers:[{target:'probe',role:'ko'},{target:'driver',role:'ko'}]` 和 `guest:{target:'guest',role:'executable'}` 显式给出加载顺序，Core 的 symbolDeps 仍须在生产目标声明。legacy 普通 BuildProvider 的严格 kernel-context/symbols/order 合同也保留。

MCU firmware 保留 `existing`、`command`、`host-simulated` 三种来源；生产目标可使用 `mcuTarget` 或 [mcuRuntime Rule 片段](build-provider.md)。Host-simulated 固件自己声明 `cautest_mcu_registry`；`mcuRuntime` 可为真实应用生成 Registry/config，应用保持自己的启动和 RTOS 入口。原拆帧、读写分片、断线重连、超时恢复、build/boot identity、日志和 owned/borrowed adapter 规则保持。`mcuProvider` 延迟加载 Board 模块、在 provision 取得物理资源锁，并向 `create({projectRoot,options,signal,api})` 传入普通 API；列举不会 import Board 模块或打开探针/串口。真实设备操作需单独授权；现有证据只有 host 模型及 Cortex-M 编译，实机为 E BLOCKED。

System 可使用 `scriptSystemTestJob({file:'api.test.mjs'})`，脚本默认导出 `async ({test,exec,signal,env}) => { ... }`，也支持原 `defineScriptTest` 对象和 legacy cases 数组。`test.case` 保留 EXPECT/ASSERT/SKIP、附件、日志、Case timeout、exec。Workflow 可组合原 processStart/processAttach、file/TCP/HTTP/custom ready、externalTest 的 JSON/JUnit 结果、collectLogs、自定义 Step 和 Run Collector。清理按 LIFO 运行，主失败与 cleanup 故障同时进入结果。

## 选择、协议和报告

Job ID glob/level/tag/collection/environment 与 C Suite/Case/parameter 选择分别保留。Job 维度组合采用 AND，重复 selector 是 OR，重复 tag 是 AND。disabled Job 可枚举，执行时不启动。`--profile` 选择测试运行/报告配置；产物 Profile 写在 artifact.target/profile。详见 [命令](commands.md)。

CTP3 使用原 C Runtime、HELLO build/boot identity、catalog 和 suiteId/caseId/paramId/executionId。启动零退出不能代替协议握手。Native 保留参数化、Suite/Case Fixture、崩溃隔离和 Case timeout；协议/target 错误保留阶段分类。

JSON 结果、`events.jsonl`、失败索引、各 Job/Step 快照、raw logs、receipt 和 artifacts 持久化到结果目录。JSON/JUnit/HTML/console 使用相同 Result；GCOV 保留 `.gcno/.gcda` 配对、源映射及失败后收集。人可从 Case/Step artifact 回到生产者协议身份和具体 Core request receipt。用 `clean` 的 results/cache/work/generated 范围清理测试目录；Core 已登记产物用普通 `jmake clean` 清理。

## 验证

`npm test` 运行保留和移植的 JS/TS/C 回归与实际安装 CLI 测试。`npm run test:uml` 使用 `JMAKE_GUEST_AREA`（默认主仓 `.cache/guest`）下的 kernel-src/kernel、busybox-src/busybox；`JMAKE_ROOT` 可指定 Core 仓根。它真启动 UML、执行 Kernel/Driver ABI Case、错误 ID/符号/endpoint/ABI、失败复跑并检查关闭资源。证据目录为 `evidence/jmake`。旧 Cautest 配置和 Xmake 语法仅在开发历史资料中保留，当前分发入口以本文和 TypeScript 声明为准。

## 完整参考与教程

[C 宏、Fixture、参数化](reference/c-test-api.md) · [逐步编写 C 测试](writing/c-tests.md) · [CTP3 完整字段与会话](reference/ctp3.md) · [Result/事件/receipt schema 与 Reporter](reference/results.md) · [GCOV](reference/coverage.md) · [配置 API](reference/config.md) · [Workflow/清理](writing/workflow.md) · [项目组织/集合/环境](writing/project-organization.md) · [全部场景](scenarios/index.mdoc) · [故障排查](troubleshooting.md)。这些正文保留并适配上游技术参考，不要求读者阅读 C 头或 TS 实现才能了解宏和协议字段。

{% /section %}
