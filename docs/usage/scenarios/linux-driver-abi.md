{% section id="jmake-ctest:use:scenarios:linux-driver-abi" title="运行 Linux Driver ABI 与 Probe 测试" %}

来源适配：保留上游 Cautest b9cce34、导入提交 106f3f2 的 `docs/usage/scenarios/linux-driver-abi.md` 技术内容；配置/分发入口已按 jmake-ctest 0.1.0 适配，C Runtime/CTP3 语义保持。
Driver ABI Test 会真实构建并加载产品 Driver，在 UML Guest Userspace 运行 C Test，通过设备节点验证公开 ABI。需要观察 Driver 内部事件时，可以同时启用 Cautest test-only Probe。它适合接口集成测试，不替代只针对内部算法的 [Driver Unit Test](linux-driver-unit.md)。

最小 Job 需要 UML Environment、至少一个 Driver Module 和一个 Guest 测试源码：

```js {% process=false %}
driverAbiCTestJob({
  id: "integration.driver",
  environment,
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
export const install={modules:{'jmake-ctest':process.env.JMAKE_CTEST_PACKAGE??'file:../..'}};
export const ctest={jobs:f=>[driverAbiJob(f)]};
export default()=>{};
```

Job 声明保存在 `jobs.mjs`：

```js


export function driverAbiJob(f, baseDir = ".") {
  const {driverAbiCTestJob, testConfig, umlKernelEnvironment}=f;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  const environment = umlKernelEnvironment({
    kernel: {
      preparedOutput: process.env.KERNEL_OUTPUT,
      sourceDir: process.env.KERNEL_SRC ?? fromExample("vendor/linux"),
      timeoutMs: 20 * 60_000,
    },
    busybox: {
      preparedBinary: process.env.BUSYBOX_BINARY,
      sourceDir: process.env.BUSYBOX_SRC ?? fromExample("vendor/busybox"),
      timeoutMs: 10 * 60_000,
    },
  });

  return driverAbiCTestJob({
    id: "integration.example-driver",
    environment,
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

`probe: {}` 让 Cautest 构建 Probe Module，并向 Driver Kbuild 注入 `CONFIG_CAUTEST=y` 和 `CAUTEST_C_ROOT`。示例 Makefile 只在该开关启用时包含 Probe Header，因此正常产品构建不依赖 Cautest。

设置源码树并执行：

```bash {% process=false %}
export KERNEL_SRC=/path/to/linux
export BUSYBOX_SRC=/path/to/busybox
cd examples/linux-driver
jmake ctest doctor
jmake ctest list
jmake ctest plan integration.example-driver
jmake ctest run integration.example-driver
```

成功结果包含 Kernel、Probe Module、多源码产品 Driver、Guest Program、Rootfs、UML 日志，以及 `driver_api/read_reaches_driver_boundary`、`driver_contract/rejects_short_read_buffer`。Guest Test 的 Registry 和 `main()` 由 Cautest 生成，不需要 Guest Makefile。

同一个 Driver ABI 和 Guest 生命周期下可以继续增加 Driver Kbuild 源码、Guest 测试文件和 Suite；设备、Kernel 配置、加载顺序或 CI 选择边界不同时再拆 Job。通用规则见[组织典型项目](../writing/project-organization.md)。

`kernel.timeoutMs` 和 `busybox.timeoutMs` 分别控制对应 Build Step；示例为首次构建预留 20 分钟和 10 分钟，应根据机器性能和源码配置调整。

CLI 的 `--run-timeout` 只控制 Guest 中的 C Test Run，不能解决 Kernel、BusyBox、Probe 或 Driver Module 的构建 Step 超时；这些 Step 需要在对应配置字段上单独设置 `timeoutMs`。

如果 Driver Module 构建失败，先确认 `sourceDir`、`sandboxRoot`、`output` 与实际 Kbuild 一致。

使用 Probe 时，Driver Makefile 必须包含 `$(CAUTEST_C_ROOT)/include` 和 `$(CAUTEST_C_ROOT)/platform/linux-kernel/include`。

`driverAbiCTestJob()` → `DriverAbiCTestJobInput` → `dist/config/schema/driver.d.ts`；公共 UML Environment 位于 `kernel.d.ts`。

Probe ABI 以 `assets/cautest-c/platform/linux-kernel/include/cautest/probe.h` 和 `assets/cautest-c/agent/uml-guest-agent/probe_client.h` 为准，完整映射见[配置 API 索引](../reference/config.md)。



本页简短构造器片段在 `ctest.jobs(f)` 中使用，先从 `f` 取得同名函数；完整工程入口见对应 `examples/` 的 `jmake.js`。源码 build Step 经过完整 Core 请求确认后运行，详情见[产物交接](../build-provider.md)。

{% /section %}
