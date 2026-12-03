{% section id="jmake-ctest:use:scenarios:kernel-uml" title="在 Kernel UML 中运行 C 测试" %}

Kernel UML Test 用于必须在 Linux Kernel 上下文中执行的源码。

jmake-ctest 构建 UML Kernel 和 BusyBox，把产品源码与测试源码编入自动生成的 Test Module，构建 Rootfs 后启动 UML，并通过 Guest Agent 收集结构化结果。

测试作者不需要编写 Kbuild、`module_init()`、Registry 或 jmake-ctest Runtime 注册代码。

最小 Job 需要可复用的 UML Environment 和至少一个测试源码：

下列 Job 片段放在 `ctest.jobs(factory)` 中，从 `factory` 取得同名构造器。安装与完整空工程入口见[README](../../../README.md)。

```js {% process=false %}
const environment = umlKernelEnvironment({
  kernel: { timeoutMs: 20 * 60_000 },
  busybox: { timeoutMs: 10 * 60_000 },
});

kernelCTestJob({
  id: "unit.kernel-math",
  kernelEnvironment: environment,
  tests: ["test/kernel_math_test.c"],
});
```

小而典型的多文件示例位于 `examples/kernel-lib/`：

```text {% process=false %}
examples/kernel-lib/
├── jmake.js
├── jobs.mjs
├── include/
│   ├── kernel_counter.h
│   └── kernel_counter_limits.h
├── src/
│   ├── kernel_counter.c
│   └── kernel_counter_limits.c
└── test/
    ├── kernel_counter_limits_test.c
    └── kernel_counter_test.c
```

配置通过环境变量接收可复用的 Kernel 和 BusyBox 源码树：

```js
// jmake.js
import {kernelCounterJob} from './jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_TGZ}};
export const ctest={jobs:factory=>[kernelCounterJob(factory)]};
export default()=>{};
```

Job 声明保存在 `jobs.mjs`：

```js


export function kernelCounterJob(factory, baseDir = ".") {
  const {kernelCTestJob, testConfig, umlKernelEnvironment}=factory;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  const environment = umlKernelEnvironment({
    kernel: {
      preparedOutput: process.env.KERNEL_OUTPUT,
      timeoutMs: 20 * 60_000,
    },
    busybox: {
      preparedBinary: process.env.BUSYBOX_BINARY,
      timeoutMs: 10 * 60_000,
    },
    moduleDefaults: {
      defines: { EXAMPLE_TEST: 1 },
      timeoutMs: 5 * 60_000,
    },
  });

  return kernelCTestJob({
    id: "component.kernel-counter",
    scope: 'regression',
    kernelEnvironment: environment,
    tests: [fromExample("test/**/*_test.c")],
    sources: [fromExample("src/**/*.c")],
    headers: [fromExample("include/**/*.h")],
    suites: ["kernel_counter", "kernel_counter_limits"],
  });
}

```

源码路径可以写入当前测试工程根目录的 `.env`：

```dotenv
JMAKE_CTEST_KERNEL_SRC=/path/to/linux
JMAKE_CTEST_BUSYBOX_SRC=/path/to/busybox
```

接口中的 `kernel.sourceDir`、`busybox.sourceDir` 优先于同名进程环境变量，进程环境变量优先于 `.env`。相对路径以工程根目录为基准。以下也可用环境变量指定源码后执行：

下面命令中的 `examples/...` 相对本插件源码仓库根目录；使用发行包创建自己的工程时，按[README](../../../README.md)放置文件和安装模块。

```bash {% process=false %}
export JMAKE_CTEST_KERNEL_SRC=/path/to/linux
export JMAKE_CTEST_BUSYBOX_SRC=/path/to/busybox
cd examples/kernel-lib
jmake ctest doctor
jmake ctest --list
jmake ctest --plan component.kernel-counter
jmake ctest component.kernel-counter
```

第一次执行会构建 Kernel 和 BusyBox，耗时明显高于 Native；后续运行会按输入指纹复用缓存。

成功结果包含 Kernel、Test Module、Rootfs、UML 日志，以及 `kernel_counter/increments`、`kernel_counter_limits/limits_counter_value` 两个 Case，保存在示例目录的 `build/.ctest/results/<run-id>/`。

这里的产品源码和测试源码共同编入一个 Test Module，因此使用一个 Job；需要不同 Kernel 配置、宏、加载边界或独立 CI 选择时再拆 Job。通用规则见[组织典型项目](../writing/project-organization.md)。

`kernel.timeoutMs` 和 `busybox.timeoutMs` 分别控制对应 Build Step；示例为首次构建预留 20 分钟和 10 分钟，`moduleDefaults.timeoutMs` 为 jmake-ctest Kernel Runtime 和自动 Test Module 预留 5 分钟。

应根据机器性能和源码配置调整。CLI 的 `--run-timeout` 只控制 C Test Run，不能延长 Kernel、BusyBox 或 Module 的构建时间。

`doctor` 报 Kernel 源码污染时，不要让 jmake-ctest 清理源码树；换用未进行 in-tree 构建的源码树。缺少 `cpio`、静态链接能力或 UML ptrace 支持时，按诊断补齐宿主环境。

## 环境和 Job 参数速查

`factory.kernel()` 接源码时使用下列配置；环境可在多个 Job 之间复用，分类 environment 与构建对象 kernelEnvironment 是不同字段。

| 配置 | 常用字段、默认值和作用 |
| --- | --- |
| `kernelEnvironment` | 必填，由 factory.umlKernelEnvironment() 创建，包含 kernel、busybox 及可选的下列配置 |
| `kernel` | sourceDir 或 preparedOutput；arch 默认 um，make 默认 make，configTarget 默认 x86_64_defconfig，target 默认 linux，prepareModules 默认 true，jobs 默认 4；可设 configFragments、makeArgs、env、cache、timeoutMs |
| `busybox` | sourceDir 或 preparedBinary；static 默认 true，make 默认 make，jobs 默认 4；可设 configFragments、makeArgs、env、cache、timeoutMs |
| `moduleDefaults` | 自动 Test Module 和 CTest Kernel Runtime 的公共 headers/includeDirs/defines/cflags，以及 make/jobs/cache/timeoutMs；jobs 默认 4 |
| `runtime` | maxRegistries 默认 16，eventCapacity 默认 128，workspaceSize 默认 16384 字节 |
| `rootfs` | overlays 数组及 cpio（默认 cpio）、cache、timeoutMs |
| `machine` | UML memory 字符串、kernelArgs，以及 readyTimeoutMs/startTimeoutMs/collectTimeoutMs |
| `tests/sources/headers/suites` | tests 至少一个测试文件；源码和头文件支持 Glob，suites 省略时从 Job ID 推导 |
| `module` | 当前自动 Test Module 的配置，可覆盖 includeDirs/defines/cflags/make/jobs/cache/timeoutMs 等，license 默认 GPL |
| `run` | C Test 选择、超时和 suitePolicy，见[公共运行参数](../reference/config.md#公共-c-test-运行参数) |

上述 timeoutMs 字段均为毫秒，只约束各自 Step；jobs 是该构建器内部并行度，不是修改 Core 的公开默认值。显式 sourceDir 空字符串会报错；源码未配置时，在需要构建对应产物的阶段提示 JMAKE_CTEST_KERNEL_SRC 或 JMAKE_CTEST_BUSYBOX_SRC。

消费已有 Core 模块目标时，使用 factory.kernel 的 artifact 形式，仍需要共享 UML 环境并核对 kernel-context；见[构建交接](../build-provider.md)和[Kernel/Driver 产物角色](../reference/kernel-driver-artifacts.md)。

`umlKernelEnvironment()` → `UmlKernelEnvironmentInput`、`kernelCTestJob()` → `KernelCTestJobInput`，均位于 `dist/config/schema/kernel.d.ts`；完整映射见[配置 API 索引](../reference/config.md)。


{% /section %}
