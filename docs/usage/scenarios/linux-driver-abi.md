{% section id="jmake-ctest:use:scenarios:linux-driver-abi" title="运行 Linux Driver ABI 与 Probe 测试" %}

Driver ABI Test 会真实构建并加载产品 Driver，在 UML Guest Userspace 运行 C Test，通过设备节点验证公开 ABI。需要观察 Driver 内部事件时，可以同时启用 jmake-ctest test-only Probe。它适合接口集成测试，不替代只针对内部算法的 [Driver Unit Test](linux-driver-unit.md)。

最小 Job 需要 UML Environment、至少一个 Driver Module 和一个 Guest 测试源码：

| 参数 | 用途与查询位置 |
| --- | --- |
| `kernelEnvironment` | 必填共享 UML 环境，源码、缓存、并行度和超时见[Kernel 参数](kernel-uml.md#环境和-job-参数速查) |
| `drivers` | 非空 Module 对象数组；每项必填 name/sourceDir/output，可设 sandboxRoot、inputs/inputRoots、extraSymbols/extraModules、makeVariables/makeArgs、make/jobs/timeoutMs/cache |
| `guest` | tests 必填；可提供 sources/headers/suites、includeDirs/defines/cflags/ldflags、compiler/static/name/endpoint/timeoutMs/cache；默认静态链接 |
| `probe` | 可选的 makeVariables，用于 test-only Probe 构建 |
| `run` | Guest C Test 选择、策略和超时，见[公共参数](../reference/config.md#公共-c-test-运行参数) |

Driver Module 的 output 相对其构建目录，sourceDir 指向包含 Makefile/Kbuild 的源码目录。通过 factory.driver 消费已有目标时，drivers 和 guest 改为目标角色引用，不能混用源码字段；产物及 ABI 检查见[角色参考](../reference/kernel-driver-artifacts.md)。通用 scope/tags/environment、enabled 和 Job 超时见[配置参考](../reference/config.md)。

下列 Job 片段放在 `ctest.jobs(factory)` 中，从 `factory` 取得同名构造器。安装与完整空工程入口见[README](../../../README.md)。

```js {% process=false %}
driverAbiCTestJob({
  id: "integration.driver",
  kernelEnvironment: environment,
  drivers: [{ name: "driver", sourceDir: "driver", output: "driver.ko" }],
  guest: { tests: ["test/driver_abi_test.c"] },
});
```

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

`probe: {}` 让 jmake-ctest 构建 Probe Module，并向 Driver Kbuild 注入 `CONFIG_CAUTEST=y` 和 `CAUTEST_C_ROOT`。示例 Makefile 只在该开关启用时包含 Probe Header，因此正常产品构建不依赖 jmake-ctest。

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
