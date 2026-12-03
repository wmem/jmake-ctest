{% section id="jmake-ctest:use:scenarios:linux-driver-abi" title="运行 Linux Driver ABI 与 Probe 测试" %}

Driver ABI Test 会真实构建并加载产品 Driver，在 UML Guest Userspace 运行 C Test，通过设备节点验证公开 ABI。需要观察 Driver 内部事件时，可以同时启用 jmake-ctest test-only Probe。它适合接口集成测试，不替代只针对内部算法的 [Driver Unit Test](linux-driver-unit.md)。

最小 Job 需要 UML Environment、至少一个 Driver Module 和一个 Guest 测试源码：

| 参数 | 用途与查询位置 |
| --- | --- |
| `kernelEnvironment` | 必填共享 UML 环境，源码、缓存、并行度和超时见[Kernel 参数](kernel-uml.md#环境和-job-参数速查) |
| `drivers` | 非空数组，支持 Target 引用或已有 Makefile/Kbuild 模块，可混用；两种形式见下文 |
| `guest` | tests 必填；可提供 sources/headers/suites、includeDirs/defines/cflags/ldflags、compiler/static/name/endpoint/timeoutMs/cache；默认静态链接 |
| `probe` | 可选，启用 test-only Probe；makeVariables 仅追加给 Makefile 驱动 |
| `run` | Guest C Test 选择、策略和超时，见[公共参数](../reference/config.md#公共-c-test-运行参数) |

Driver Module 的 output 相对其构建目录，sourceDir 指向包含 Makefile/Kbuild 的源码目录。drivers 可直接使用 `{target: 'device'}`，guest 继续提供测试源码。guest 改为 Target 引用时，使用完整 artifact 路线；两种 Guest 形式不能写在同一个对象里。产物及 ABI 检查见[角色参考](../reference/kernel-driver-artifacts.md)。通用 scope/tags/environment、enabled 和 Job 超时见[配置参考](../reference/config.md)。

下列 Job 片段放在 `ctest.jobs(factory)` 中，从 `factory` 取得同名构造器。安装与完整空工程入口见[README](../../../README.md)。

```js {% process=false %}
driverAbiCTestJob({
  id: "integration.driver",
  kernelEnvironment: environment,
  drivers: [{ name: "driver", sourceDir: "driver", output: "driver.ko" }],
  guest: { tests: ["test/driver_abi_test.c"] },
});
```

## 用 Target 编译驱动，用源码编写接口测试

产品驱动已由 Jmake 管理时，测试只引用它的 Target，不需要额外维护测试用的驱动 Makefile。guest 的 sources、headers、includeDirs、defines、cflags 和 ldflags 仍用于编译 Guest 测试程序，不会覆盖内核驱动的编译配置。

```js
export default async ({use, target}) => {
  const {kernelModule} = await use('@jmake/linux')
  target('foundation', kernelModule({default: false, files: ['src/foundation.c']}))
  target('device', kernelModule({
    default: false, files: ['src/device.c'],
    includes: ['include'], symbolDeps: ['foundation']
  }))
}
export const ctest = {
  jobs: factory => {
    const kernelEnvironment = factory.umlKernelEnvironment({kernel: {}, busybox: {}})
    return [factory.driver({
      id: 'driver.api', kernelEnvironment,
      drivers: [{target: 'device'}],
      guest: {
        tests: ['guest/driver_test.c'], sources: ['guest/helper.c'],
        includeDirs: ['include'], suites: ['driver_abi'],
        cflags: ['-Wall'], ldflags: []
      }
    })]
  }
}
```

这是配置片段，需按 README 安装插件并准备相应 C 文件。完整可运行工程在 `examples/linux-driver-target/`，包含基础驱动、设备驱动、公开 Header、Guest 辅助源码与 read/ioctl Case。配置 Linux/BusyBox 源码后执行 `jmake install`、`jmake ctest driver.api`，应得到 PASS；本地插件包可通过 JMAKE_CTEST_PACKAGE 指定。

CTest 自动用当前 UML 内核构建 device 及其显式 symbolDeps，先加载 foundation，再加载 device，最后运行 Guest。每个 Job 使用独立的模块构建目录，同一 Job 重复执行可增量复用；无需复制基础驱动源码或重复声明 Target。普通 deps 仍只构建，不自动加载。Target 引用需要 Jmake 执行上下文和配套的 Core 变体支持，当前限原生 x86_64 UML。

| drivers 项的形式 | 用法 |
| --- | --- |
| Target | `{target: 'device', profile: 'probe', role: 'ko'}`；profile 可省略或 null，role 默认 ko，驱动编译配置由 Target/Profile 决定 |
| Makefile 模块 | `{name: 'legacy', sourceDir: 'driver', output: 'legacy.ko'}`；保留 sandboxRoot、inputs/inputRoots、extraSymbols/extraModules、makeVariables/makeArgs、make/jobs/timeoutMs/cache |

可以混用这两种声明，依赖应排在使用者前面，名称不能重复。额外符号表传给后续 Target；Target 的 symbolDeps 递归加载并按产物路径去重。构建、after 或 ABI 校验失败时，不启动 UML。

Probe 是可选的：省略 probe 时不构建 Probe，也不要求 Kernel CTest Runtime。提供 `probe: {}` 时，工具构建并先加载 cautest_probe，将它的符号表传给 Target。驱动使用 Probe 所需的 CONFIG_CAUTEST 宏和头路径应在 Target/Profile 中明确配置；完整示例的 device:probe Profile 展示了这些参数，Guest 可用 defines 开启其 Probe 检查。

probe.makeVariables 仍只追加到 Makefile 模块，不隐式覆盖 Target 的编译设置。全部 drivers 都是 Target 时，非空 probe.makeVariables 会报错并提示迁移到 Target/Profile；混用时该配置只作用于 Makefile 项。

`factory.driver()` 根据 Guest 选择路线：guest.tests 使用上述源码构建，guest.target 使用原有 Driver artifact 路线。完整 artifact 路线要求 drivers 和 guest 都是角色引用，不再由 drivers 中是否出现 target 来决定 Guest 的构建方式。

## 使用已有 Makefile 的驱动

小而典型的多文件示例位于 `examples/linux-driver/`：

```text {% process=false %}
examples/linux-driver/
├── jmake.js
├── jobs.mjs
├── driver/
│   ├── Makefile
│   ├── example_driver_internal.h
│   ├── example_driver_main.c
│   └── example_driver_value.c
├── guest/
│   ├── driver_abi_test.c
│   └── driver_contract_test.c
└── include/example_driver_abi.h
```

配置声明被测 Module、Guest C Test 和 Probe：

```js
// jmake.js
import {driverAbiJob} from './jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_TGZ}};
export const ctest={jobs:factory=>[driverAbiJob(factory)]};
export default()=>{};
```

Job 声明保存在 `jobs.mjs`：

```js


export function driverAbiJob(factory, baseDir = ".") {
  const {driverAbiCTestJob, testConfig, umlKernelEnvironment}=factory;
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
  });

  return driverAbiCTestJob({
    id: "integration.example-driver",
    kernelEnvironment: environment,
    probe: {},
    drivers: [{ name: "example_driver", sourceDir: fromExample("driver"), sandboxRoot: baseDir, output: "example_driver.ko" }],
    guest: {
      tests: [fromExample("guest/**/*_test.c")],
      headers: [fromExample("include/**/*.h")],
      suites: ["driver_api", "driver_contract"],
    },
  });
}

```

对于 Makefile 模块，`probe: {}` 让 jmake-ctest 构建 Probe Module，并向 Driver Kbuild 注入 `CONFIG_CAUTEST=y` 和 `CAUTEST_C_ROOT`。示例 Makefile 只在该开关启用时包含 Probe Header，因此正常产品构建不依赖 jmake-ctest。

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
cd examples/linux-driver
jmake ctest doctor
jmake ctest --list
jmake ctest --plan integration.example-driver
jmake ctest integration.example-driver
```

成功结果包含 Kernel、Probe Module、多源码产品 Driver、Guest Program、Rootfs、UML 日志，以及 `driver_api/read_reaches_driver_boundary`、`driver_contract/rejects_short_read_buffer`。Guest Test 的 Registry 和 `main()` 由 jmake-ctest 生成，不需要 Guest Makefile。

同一个 Driver ABI 和 Guest 生命周期下可以继续增加 Driver Kbuild 源码、Guest 测试文件和 Suite；设备、Kernel 配置、加载顺序或 CI 选择边界不同时再拆 Job。通用规则见[组织典型项目](../writing/project-organization.md)。

`kernel.timeoutMs` 和 `busybox.timeoutMs` 分别控制对应 Build Step；示例为首次构建预留 20 分钟和 10 分钟，应根据机器性能和源码配置调整。

CLI 的 `--run-timeout` 只控制 Guest 中的 C Test Run，不能解决 Kernel、BusyBox、Probe 或 Driver Module 的构建 Step 超时；这些 Step 需要在对应配置字段上单独设置 `timeoutMs`。

如果 Driver Module 构建失败，先确认 `sourceDir`、`sandboxRoot`、`output` 与实际 Kbuild 一致。

使用 Probe 时，Driver Makefile 必须包含 `$(CAUTEST_C_ROOT)/include` 和 `$(CAUTEST_C_ROOT)/platform/linux-kernel/include`。

`driverAbiCTestJob()` → `DriverAbiCTestJobInput` → `dist/config/schema/driver.d.ts`；公共 UML Environment 位于 `kernel.d.ts`。

Probe ABI 以 `assets/cautest-c/platform/linux-kernel/include/cautest/probe.h` 和 `assets/cautest-c/agent/uml-guest-agent/probe_client.h` 为准，完整映射见[配置 API 索引](../reference/config.md)。


{% /section %}
