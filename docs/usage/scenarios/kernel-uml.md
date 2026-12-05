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
| `kernel` | sourceDir 或 preparedOutput；arch 默认 um，make 默认 make，configTarget 默认 x86_64_defconfig，target 默认 linux，prepareModules 默认 true，jobs 默认 JMAKE_CTEST_JOBS 或全部可用 CPU；可设 configFragments、makeArgs、env、cache、timeoutMs |
| `busybox` | sourceDir 或 preparedBinary；static 默认 true，make 默认 make，jobs 默认 JMAKE_CTEST_JOBS 或全部可用 CPU；可设 configFragments、makeArgs、env、cache、timeoutMs |
| `moduleDefaults` | 自动 Test Module 和 CTest Kernel Runtime 的公共 headers/includeDirs/defines/cflags，以及 make/jobs/cache/timeoutMs；jobs 默认 JMAKE_CTEST_JOBS 或全部可用 CPU |
| `runtime` | maxRegistries 默认 16，eventCapacity 默认 128，workspaceSize 默认 16384 字节 |
| `rootfs` | overlays 数组及 cpio（默认 cpio）、cache、timeoutMs |
| `machine` | UML memory 字符串、kernelArgs，以及 readyTimeoutMs/startTimeoutMs/collectTimeoutMs |
| `tests/sources/headers/suites` | tests 至少一个测试文件；源码和头文件支持 Glob，suites 省略时从 Job ID 推导 |
| `module` | 当前自动 Test Module 的配置，可覆盖 includeDirs/defines/cflags/make/jobs/cache/timeoutMs 等，license 默认 GPL |
| `extraModules` | 按装载顺序声明 Jmake Target 引用或已有 Makefile 模块，详见下文 |
| `run` | C Test 选择、超时和 suitePolicy，见[公共运行参数](../reference/config.md#公共-c-test-运行参数) |

上述 timeoutMs 字段均为毫秒，只约束各自 Step；jobs 是该构建器内部并行度，本次 `jmake ctest -jN` 优先覆盖。统一环境配置与默认值见[构建并行度](../commands.md#构建并行度)。显式 sourceDir 空字符串会报错；源码未配置时，在需要构建对应产物的阶段提示 JMAKE_CTEST_KERNEL_SRC 或 JMAKE_CTEST_BUSYBOX_SRC。

自动生成测试模块并复用独立产品模块时，用下文的 extraModules 目标引用；整个测试模块已经是现成 Target 时，仍使用 artifact 形式。两者都校验当前构建成功状态和匹配的内核 ABI，见[构建交接](../build-provider.md)和[产物角色](../reference/kernel-driver-artifacts.md)。

## 直接测试已声明的内核模块

产品已经用 Jmake 声明了 CMOE 等模块时，不需要再为测试复制一套 Makefile 或手动绑定内核目录。目标声明保留源码、头文件路径和编译配置，测试仅声明依赖：

```js
export const install = {
  modules: {'@wmem/jmake-ctest': process.env.JMAKE_CTEST_PACKAGE ?? '0.6.0'}
}
export default async ({use, target}) => {
  const {kernelModule} = await use('@jmake/linux')
  target('cmoe', kernelModule({
    default: false, files: ['src/cmoe.c'], includes: ['include']
  }))
}
export const ctest = {
  jobs: factory => {
    const environment = factory.umlKernelEnvironment({kernel: {}, busybox: {}})
    return [factory.kernel({
      id: 'cmoe.kernel', kernelEnvironment: environment,
      tests: ['test/cmoe_test.c'], suites: ['cmoe'],
      module: {includeDirs: ['include']},
      extraModules: [{target: 'cmoe'}]
    })]
  }
}
```

这是工程配置片段，需要实际产品和测试 C 文件及前述 `.env`。可直接运行的完整文件在 `examples/kernel-module-target/`，从该目录执行 `jmake install` 和 `jmake ctest cmoe.kernel`；Case 应为 PASS。使用本地插件包时，先设置 `JMAKE_CTEST_PACKAGE` 为 tgz 的绝对路径。

执行顺序为准备共享 UML Kernel 和 BusyBox、构建 CTest Runtime、依次构建 extraModules、生成测试模块、制作 Rootfs、装载 Runtime/额外模块/测试模块，最后执行 Case。每个目标都取得当前测试内核；前面模块的符号表传给后面的目标，全部额外符号表也传给自动测试模块。测试源码自己的头文件目录、宏等仍通过 module 配置，不继承产品的私有编译参数。目标内部已有的 `symbolDeps/extraSymbols` 继续生效。显式 symbolDeps 指向的模块递归校验并先装载，同一路径只装载一次；普通 deps 只构建，不自动装载。测试模块同时取得这些模块的符号表。

`extraModules` 支持两种声明，可混用并按数组顺序装载：

| 形式 | 配置与边界 |
| --- | --- |
| Jmake 目标 | `{target: 'cmoe', profile: 'test', role: 'ko'}`；profile 可省略或 null，role 默认 ko；目标应提供 Core Linux 的 ko/symvers/abi 角色 |
| 已有 Makefile 模块 | `{name: 'driver', sourceDir: 'driver', output: 'driver.ko'}`；保持原来的 Sandbox 构建配置和 extraModules 名称依赖 |

目标引用在父 Jmake 执行器中构建，单纯 list/plan 不构建或启动 UML。需要前置依赖的模块放在前面；名称不能重复或占用 Runtime/测试模块名称。目标引用的状态名由 target 和 profile 生成，Makefile 模块用自己的 name。

构建请求通过 `parameters.linux` 提供内核路径、架构、交叉前缀和额外符号表，不修改全局环境。请求内核优先于目标声明中的 kernelDir；没有请求时，普通 `jmake build cmoe` 仍需目标自己配置实际内核。目标的编译配置继续由目标控制，moduleDefaults 不覆盖它们；并行度由 CTest 作为本次 Core 构建请求的 jobs 传入，使用 `-j`、JMAKE_CTEST_JOBS 或全部可用 CPU。

当前目标桥接适用于 Linux x86_64 上的原生 64-bit UML。错内核 ABI、缺失符号、构建或 after 失败会阻止 Rootfs 和执行；文件存在不能替代本次请求成功。跨架构和真实宿主加载不由这条链路提供。

## 多个 Job 引用同一个模块

基础驱动的源码和 Target 只需声明一次，多个源码 Kernel Job 可以在 extraModules 中引用它。CTest 自动为每个 Job 传入稳定的 `parameters.linux.variant = 'ctest.' + Job ID`，该 Job 的直接目标与递归 symbolDeps 都使用同一变体。

例如 first 和 second 都引用 provider/consumer 时，会分别生成：

```text
build/provider/base/kernels/<内核标识>/variants/ctest.first/kbuild/provider.ko
build/provider/base/kernels/<内核标识>/variants/ctest.second/kbuild/provider.ko
```

各 Job 首次执行独立编译，不共享同一份模块产物；重复运行同一 Job 时，输入未变则增量复用原目录。修改基础驱动源码后，执行哪个 Job 就更新哪个 Job 的产物，其他 Job 的文件不被覆盖；其他 Job 下次执行时按自己的依赖重建。这会增加首次编译和磁盘开销，但允许不同 Job 独立维护编译上下文。

此行为替代先前按内核路径共用模块目录的方式，工程配置无需修改。旧目录不再作为本入口的运行产物，消费者应使用当前回执中的角色路径。已有 Makefile 的内部输出仍需通过其 outputDir/makeVars 隔离；普通 artifact Job 的显式构建路线保持不变。

本功能需要配套使用包含 variant 支持的 Core 和 CTest。真实多 Job、重复运行和源码变化回归位于 `test/jmake-uml.test.js` 的 CT6；查询仍不构建模块或启动 UML。

`umlKernelEnvironment()` → `UmlKernelEnvironmentInput`、`kernelCTestJob()` → `KernelCTestJobInput`，均位于 `dist/config/schema/kernel.d.ts`；完整映射见[配置 API 索引](../reference/config.md)。


{% /section %}
