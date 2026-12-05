{% section id="jmake-ctest:agent:routes" title="维护任务路由" %}

# 按任务定位文档、源码和测试

先读当前用户文档，再看对应源码和回归；路径均相对本仓根。源码/测试路径用代码列出，便于编辑器定位，不把源码伪装成 edoc 页面。公共入口是 `src/index.ts`；运行时类型与包内声明一一生成。

| 任务 | 先读文档 | 源码 | 准确回归 |
| --- | --- | --- | --- |
| 安装、延迟 jobs、list/plan/参数/退出码 | [README](../../README.md)、[命令](../usage/commands.md) | `src/jmake/command.ts`、`src/runtime/cli.ts` | `test/jmake-command.test.js`、`test/jmake-delivery.test.js` |
| 当前请求/角色/after/取消/旧 ELF 门禁 | [构建交接](../usage/build-provider.md) | `src/jmake/provider.ts`、`src/jmake/bridge.ts`、`src/jmake/scope.ts`、`src/jmake/types.ts` | `test/jmake-provider.test.js`、`test/jmake-command.test.js` |
| 源码 Native、自有 Target、增量 | [Native](../usage/scenarios/native-c.md) | `src/jmake/targets.ts`、`src/jmake/build-worker.ts`、`src/jobs/native.ts` | `test/native.test.js`、`test/build-incremental.test.js`、`test/jmake-command.test.js` |
| 编译器包装命令、查询和增量 Make | [Native 参数](../usage/reference/native.md) | `src/build/compiler-command.ts`、`src/build/incremental.ts` | `test/build-incremental.test.js` |
| C 宏、参数、Fixture | [C API](../usage/reference/c-test-api.md) | `assets/cautest-c/include/cautest/cautest.h`、`assets/cautest-c/core/cautest.c` | `test/c-runtime/test_cautest.c`、`scripts/test-c-runtime.sh` |
| CTP3、身份、超时与重连 | [CTP3](../usage/reference/ctp3.md) | `src/protocol`、`src/protocol/session.ts`、`assets/cautest-c/protocol/ctp3.c` | `test/protocol.test.js`、`test/session.test.js`、`test/c-runtime/test_ctp3.c` |
| Kernel/Driver/UML、drivers Target + Guest 源码、extraModules、符号与 ABI | [Kernel](../usage/scenarios/kernel-uml.md)、[Driver](../usage/scenarios/linux-driver-abi.md)、[角色](../usage/reference/kernel-driver-artifacts.md) | `src/kernel/target-module.ts`、`src/jobs/kernel.ts`、`src/jmake/provider.ts`、`src/jobs/driver.ts`、`src/uml` | `test/kernel-artifact.test.js`、`test/driver.test.js`、`test/jmake-uml.test.js` |
| Linux 机器 local/SSH、进程/Kernel、模块与结果回收 | [Linux 机器](../usage/scenarios/linux-machine.md) | `src/jobs/linux-machine.ts`、`src/linux-machine`、`src/protocol/agent-channel.ts`、`assets/cautest-c/agent/linux-machine` | `test/linux-machine.test.js`、`test/integration/linux-machine.test.mjs` |
| MCU 应用 Runtime、Board、SPI 模型 | [MCU 模拟](../usage/scenarios/mcu-simulated.md)、[实机边界](../usage/scenarios/mcu-real.md) | `src/jmake/mcu-runtime.ts`、`src/jobs/mcu.ts`、`src/integration/mcu-provider.ts`、`assets/cautest-c/target/mcu` | `test/mcu.test.js`、`test/mcu-failure-matrix.test.js`、`test/mcu-board-lifecycle.test.js`、`test/jmake-parity.test.js` |
| System、组合、资源与 cleanup | [System](../usage/scenarios/system-script.md)、[Workflow](../usage/writing/workflow.md) | `src/system`、`src/workflow`、`src/integration/resource-lock.ts` | `test/system-steps.test.js`、`test/workflow.test.js`、`test/resource-lock.test.js`、`test/run-collector.test.js` |
| 提前准备、-p、Job 串行边界与取消 | [Workflow](../usage/writing/workflow.md)、[命令](../usage/commands.md) | `src/workflow/scheduler.ts`、`src/workflow/engine.ts`、`src/runtime/prepare-jobs.ts`、`src/runtime/progress.ts` | `test/prepare-jobs.test.js`、`test/progress.test.js`、`test/jmake-command.test.js` |
| 进度/Core 编译日志、JSON/JUnit/HTML、首因、GCOV | [结果](../usage/reference/results.md)、[GCOV](../usage/reference/coverage.md) | `src/runtime/progress.ts`、`src/jmake/build-output.ts`、`src/reporters`、`src/result`、`src/jobs/native-coverage.ts` | `test/reporters.test.js`、`test/schema.test.js`、`test/jmake-command.test.js` |
| Job 范围/标签/环境/Profile | [选择规则](../usage/reference/selection.md)、[配置 API](../usage/reference/config.md) | `src/config/select.ts`、`src/config` | `test/selection.test.js`、`test/config.test.js`、`test/factory.test.js` |

## 选择验证范围

已有依赖与 dist 时，命令/门禁定点验证可用 `node --test --test-concurrency=2 test/jmake-provider.test.js test/jmake-command.test.js`。C Runtime 用 `npm run test:c`。UML 用 `npm run test:uml`，通过本仓 `.env` 或进程环境变量 `JMAKE_CTEST_KERNEL_SRC`、`JMAKE_CTEST_BUSYBOX_SRC` 提供完整源码，直接构建并执行；`npm run test:driver:uml` 只运行 Driver 部分。构建输出位于 `build/.ctest/`，无需预编译客体；`JMAKE_ROOT` 可指定 Core 源码目录。真实设备验收需独立授权，MCU 模型和 ARM 编译不能替代实机。

仅改文档运行 `node --test test/docs.test.js` 与 `edoc validate`、`edoc`；不要为链接改动重跑全库或封存发行。新版预览为 `docs/preview/index.html`，质量任务记录在 `docs/quality/`。旧接口迁移与断言出处只查 `docs/development/`，不把它们当当前配置。

完整工作区的 Core 当前参考为 `../jmake/docs/reference/core.md`，公开类型源码为 `../jmake/src/core/types.ts`；路径相对本插件仓根；Core与本插件各自生成独立预览。独立包不要求父工程目录存在。

当前文档的检查方式及历史基线说明见[文档检查](../quality/README.md)；旧基线脚本不作为当前通用验证。

{% /section %}
