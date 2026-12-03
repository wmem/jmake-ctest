{% section id="jmake-ctest:use:scenarios:mcu-simulated" title="使用主机模拟运行 MCU C 测试" %}

MCU Host Simulation 用本机进程模拟 Firmware 与 Board Transport，适合先验证 Freestanding C Test、CTP3 分片、筛选和重连行为。它不验证真实编译器、Flash、串口或硬件外设；接入真实 Board 时需要项目实现 `McuBoardAdapter`。

最小 Host 模拟 Job 只要求输出路径和至少一个 Firmware 源码：

下列 Job 片段放在 `ctest.jobs(factory)` 中，从 `factory` 取得同名构造器。安装与完整空工程入口见[README](../../../README.md)。

```js {% process=false %}
mcuCTestJob({
  id: "component.mcu",
  firmware: {
    kind: "host-simulated",
    output: "build/.ctest/generated/mcu-target",
    sources: ["test/firmware_test.c"],
  },
});
```

小而典型的多文件示例位于 `examples/mcu-sim/`：

```text {% process=false %}
examples/mcu-sim/
├── jmake.js
├── jobs.mjs
├── include/mcu_math.h
├── src/mcu_math.c
└── test/
    ├── mcu_limits_test.c
    ├── mcu_math_test.c
    └── registry.c
```

配置让 jmake-ctest 构建 Host 模拟 Firmware，并运行两个 Case：

```js
// jmake.js
import {mcuSimJob} from './jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_TGZ}};
export const ctest={jobs:factory=>[mcuSimJob(factory)]};
export default()=>{};
```

Job 声明保存在 `jobs.mjs`：

```js


export function mcuSimJob(factory, baseDir = ".") {
  const {mcuCTestJob, testConfig}=factory;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  return mcuCTestJob({
    id: "component.mcu-sim",
    firmware: {
      kind: "host-simulated",
      output: "build/.ctest/generated/mcu-sim-target",
      sources: [fromExample("src/**/*.c"), fromExample("test/**/*.c")],
      headers: [fromExample("include/**/*.h")],
    },
  });
}

```

Freestanding 模型没有自动扫描 Registry，因此示例用独立 `registry.c` 汇总多个翻译单元中的 Suite：

```c {% process=false %}
CAUTEST_SUITE_DECLARE(mcu_math);
CAUTEST_SUITE_DECLARE(mcu_limits);

CAUTEST_REGISTRY(cautest_mcu_registry,
    CAUTEST_SUITE_REF(mcu_math),
    CAUTEST_SUITE_REF(mcu_limits));
```

运行示例：

下面命令中的 `examples/...` 相对本插件源码仓库根目录；使用发行包创建自己的工程时，按[README](../../../README.md)放置文件和安装模块。

```bash {% process=false %}
cd examples/mcu-sim
jmake ctest doctor
jmake ctest list
jmake ctest plan component.mcu-sim
jmake ctest run component.mcu-sim
```

成功时 `mcu_math/adds_values` 和 `mcu_limits/clamps_values` 为 PASS，结果中还包含 Firmware Artifact 和 Board 生命周期。

同一个 Firmware、Board 和启动生命周期内可以继续增加产品源码、测试文件和 Registry Suite；工具链、硬件或独立 CI 选择不同时再拆 Job。通用规则见[组织典型项目](../writing/project-organization.md)。

需要模拟分片、断线或损坏 Frame 时配置 `board: { kind: "simulated", ... }`；接真实硬件时使用 `firmware.kind: "existing"` 或 `"command"` 并提供 External Adapter 和与固件 HELLO 一致的 `firmware.buildId`（或 `run.expectedBuildId`）。

Build ID 独立于固件内容，Host 模拟构建通过 Make/depfile 判断增量。

`mcuCTestJob()` → `McuCTestJobInput` → `dist/config/schema/mcu.d.ts`，Board Adapter 也定义在同一文件；完整映射见[配置 API 索引](../reference/config.md)。


{% /section %}
