{% section id="jmake-ctest:use:scenarios:linux-machine" title="在 Linux 机器上运行测试" %}

Linux 机器测试把程序和模块编译在开发机上，再部署到已经启动的 Linux 上运行。连接可以是本机 `local` 或 SSH `remote`。它适用于驱动并发、负载、硬件接口和普通交叉编译程序；无需为测试另外声明 Target，也不需要先执行 `jmake build`。

`linuxProcess()` 运行用户态程序，按需加载产品模块和 Probe；`linuxKernel()` 构建并加载 Kernel Runtime 和源码测试模块。二者共用 `linuxMachineEnvironment()` 和结果报告。UML 的入口及隔离方式保持独立，见 [Kernel UML](kernel-uml.md) 和 [Driver ABI](linux-driver-abi.md)。

## 先运行一个无模块的程序测试

按 [README](../../../README.md)安装插件后，在 `jmake.js` 中声明：

```js
export const ctest = {
  jobs: factory => {
    const machine = factory.linuxMachineEnvironment({
      connection: {type: 'remote', host: 'test-board'},
      userspace: {compiler: 'aarch64-linux-gnu-gcc'},
    })
    return [factory.linuxProcess({
      id: 'algorithm.arm', environment: 'phy-linux', machine,
      tests: ['test/algorithm_test.c'], suites: ['algorithm'],
    })]
  },
}
```

`host` 接受 SSH config 的 Host 名或 `user@host`。本机运行改为 `connection: {type: 'local'}`。用户态编译器必须与目标机架构一致；程序和 Agent 默认静态链接，需要对应工具链的静态开发库。动态链接可配置 `userspace.static: false`，目标机需自行具备兼容的解释器和动态库。

创建测试源码：

```c
#include <cautest/cautest.h>
CAUTEST_CASE(add) { CAUTEST_EXPECT_EQ_INT(4, 2 + 2); }
CAUTEST_SUITE(algorithm, CAUTEST_CASE_ENTRY(add));
```

然后执行：

```sh
jmake ctest --list --env phy-linux
jmake ctest --plan --env phy-linux
jmake ctest --env phy-linux --reporter json --reporter junit --reporter html
```

list 和 plan 只读取配置，不连接机器或构建。实际运行会预检架构、编译 Agent 与测试程序，部署后通过 CTP3 实时回传 Case、断言和日志。报告保存在开发机现有的 `build/.ctest/results/<run-id>/` 目录。纯用户态测试不需要内核目录，也不装载 Kernel Runtime 或 Probe。

完整示例在 `examples/linux-machine/`。示例通过进程环境变量 `JMAKE_CTEST_MACHINE_HOST`、`JMAKE_CTEST_MACHINE_CC` 等读取机器配置；没有 Host 时使用本机。它们是示例配置约定，不是 CLI 隐式读取的全局变量。

## 准备匹配的内核目录

内核态测试或用户态 Job 的模块依赖要求开发机持有目标机对应的已准备内核目录。目标机不需要编译器或内核源码。

例如，测试机运行 Ubuntu `6.8.0-100-generic` 时，在同发行版开发机安装相应 headers，版本也应匹配测试机：

```sh
sudo apt update
sudo apt install linux-headers-6.8.0-100-generic build-essential gcc-13
cat /usr/src/linux-headers-6.8.0-100-generic/include/config/kernel.release
```

这里安装编译模块所需的文件，不要求开发机启动同版本内核。交叉编译时，目录应来自实际板端内核构建或匹配的开发包，不能替换为开发机自己的 headers。

在机器环境增加：

```js {% process=false %}
kernel: {
  buildDir: '/path/to/prepared-target-kernel',
  arch: 'arm64',
  crossCompile: 'aarch64-linux-gnu-',
}
```

检查包括 `Makefile`、`.config`、`Module.symvers`、生成配置头及 `kernel.release`；模块支持必须开启。开发机输入与机器的架构、release 要一致，编译期间这些输入改变会拒绝部署。真正的符号版本和模块签名仍由目标内核的装载检查决定，版本号相同不能代替 ABI 匹配。

## 内核态测试与驱动接口测试

下面片段放在 `ctest.jobs(factory)` 内，`machine` 已配置上述 kernel。

```js {% process=false %}
factory.linuxKernel({
  id: 'driver.core', environment: 'phy-linux', machine,
  tests: ['test/kernel/core_test.c'],
  sources: ['driver/core.c'],
  suites: ['driver_core'],
})

factory.linuxProcess({
  id: 'driver.abi', environment: 'phy-linux', machine,
  modules: [{name: 'device', sourceDir: 'driver', output: 'device.ko'}],
  tests: ['test/userspace/driver_test.c'], suites: ['driver_api'],
  load: {
    parameters: {device: ['queue_size=64']},
    readyPaths: ['/dev/my-device'],
  },
})
```

内核态入口沿用 `tests/sources/headers/suites/module/extraModules/run`。Runtime、额外模块、生成测试模块按依赖顺序加载。产品源码可直接编入测试模块，或通过 `extraModules` 引用独立模块。

用户态入口的 `modules` 是可选项，支持与 UML 相同的 Makefile 模块声明或 `{target: 'device', profile: 'probe'}`；Target 构建仍通过 Jmake 当前完整请求确认。显式 `symbolDeps` 的模块先构建、先加载。同一个 Job 中不允许加载两个实际名称相同的模块。

提供 `probe: {}` 会先构建并加载 Probe。Makefile 模块获得现有 Probe 构建变量；Target 的 Probe 宏和头路径应由 Target/Profile 明确声明。`probe.makeVariables` 只追加给 Makefile 项。

内核态 Agent 与 Kernel Runtime 统一使用 `/dev/jmake-ctest`；Probe 是独立的 `/dev/jmake-ctest-probe`。UML 也使用这两个新路径。原来的 `/dev/cautest`、`/dev/cautest-probe` 路径需要更新，ioctl 数据结构和 CTP3 格式保持不变。产品驱动自身的设备路径由产品 ABI 决定。

## 运行已有程序并返回结果

`linuxProcess` 的 `tests`、`artifact`、`program` 必须且只能配置一种。

| 输入 | 构建和结果要求 |
| --- | --- |
| `tests` | 自动生成 Registry/入口，编译 CTP3 测试程序；支持 sources、headers、suites 和 build |
| `artifact: {target, profile?, role?}` | 请求现有 Jmake Target；默认按 CTP3 连接，普通程序须显式选择其它结果 adapter |
| `program: {file, protocolBuildId?}` | 将已准备的 ELF 作为输入，通过当前受管构建发布后部署；默认按退出码判断，CTP3 方式须显式提供协议 ID |

例如部署已有交叉编译程序：

```js {% process=false %}
factory.linuxProcess({
  id: 'tool.smoke', environment: 'phy-linux', machine,
  program: {file: 'output/arm-tool'},
  args: ['--self-test'],
  result: {adapter: 'exit-code', acceptExitCodes: [0], stdoutIncludes: ['PASS']},
  run: {runTimeoutMs: 30_000},
})
```

| result.adapter | 结果返回方式 |
| --- | --- |
| `ctp3` | 通过 Agent 连接程序 FD3/FD4，实时回传 Case、断言和日志，核对协议 Build ID |
| `exit-code` | 退出码和可选 stdoutIncludes 形成一个进程检查 Case；默认接受 0，不满足预期为 FAIL |
| `json` | 解析既有 `{groups: [...]}` 结果，见[System 测试](system-script.md)的结果适配 |
| `junit` | 解析程序输出的 JUnit，保留其中 Case 的 PASS/FAIL/ERROR/SKIP |
| `custom` | 在开发机调用 result.parse(raw, {exitCode, stdout, stderr})，返回现有 TestSuiteResult 数组 |

JSON/JUnit/custom 默认读取 stdout，也可用 `result.file: 'results.xml'` 回收本次工作目录内的相对文件；默认允许外部测试退出 0 或 1。启动、连接、协议或解析异常属于 ERROR。普通程序不支持 CTP3 Case 选择参数，只有 CTP3 程序可以使用 `--case/--suite` 等筛选。结果文本解析上限为 32 MiB，stdout/stderr 文件仍作为日志回收。

## 连接、超时与清理约定

| 环境参数 | 默认值与行为 |
| --- | --- |
| connection | 必填；local 或 remote，remote 可指定 port、identityFile，私钥相对路径以工程根解释 |
| userspace | compiler 默认使用 kernel.crossCompile 前缀的 gcc，否则 cc；static 默认 true，cflags/ldflags 为公共参数 |
| kernel | 纯用户态可省略；buildDir 是开发机路径，arch 支持 x86_64、arm、arm64 |
| moduleDefaults/runtime | 沿用现有自动模块和 Kernel Runtime 容量配置 |
| directory | 目标机部署根目录，默认 /tmp，每个会话建立独立子目录 |
| timeoutMs | 目标机监督进程的会话硬超时，默认 300000 毫秒；Job 显式预算更小时采用较小值 |
| lockTimeoutMs | 目标机锁等待预算，默认 30000 毫秒 |
| readyTimeoutMs | Agent READY 及设备路径就绪预算，默认 30000 毫秒 |

源码 Job 的 build 支持 compiler、includeDirs、defines、cflags、ldflags、workspaceSize、timeoutMs、cache；具体值覆盖公共编译器，公共 flags 在前追加。全体编译继续使用 CTest 的并行度配置。见[命令](../commands.md)。

长时负载测试需要分别设置机器 `timeoutMs`、`run.runTimeoutMs` 和 `run.stepTimeoutMs`；Run Step 未覆盖时仍使用 Workflow 默认预算。CTP3 单个 Case 运行较久时还应设置 `run.caseTimeoutMs`。例如机器硬预算 360000 毫秒、Case 300000 毫秒、整次 Run 310000 毫秒、Step 320000 毫秒；扩大某一项不会自动扩大其它预算。

SSH 必须能非交互登录，服务器主机密钥须已在用户的 known_hosts 中；不会自动接受新主机密钥。文件传输使用 scp，需要对应 SSH/SFTP 支持。目标机需有 sh、mktemp、chmod 等基本工具；模块测试还需 insmod/rmmod，以及免密 `sudo -n`。没有模块的程序由登录用户执行，加载模块的 Agent 及程序使用 sudo 权限。

机器上的锁覆盖模块加载到执行和清理；不同开发机也不能同时占用。已有同名模块会报冲突，不替换它。结束、取消和连接 EOF 后，目标机监督进程停止本次进程组，逆序卸载本次成功加载的模块。模块装载中途失败也回滚已加载部分。

卸载失败会写入 `/tmp/jmake-ctest-machine.dirty` 并阻止后续会话。应先检查残留模块和设备状态，确认恢复后再手动移除该标记。SSH 异常退出后只重新连接确认本次清理完成记录，不重跑 Case；无法确认清理完成时会保留目标机目录并记录未关闭资源。监督超时或 SSH 失联会保留已收到的结果，整体记 ERROR；不可终止的内核路径、panic 或整机失联不能由 Agent 自动恢复。

Agent 日志、程序 stdout/stderr 和 CTP3 日志保存在本次 Job 结果目录的 `machine/` 及对应日志 Artifact 中。模块测试尽力从 `/dev/kmsg` 记录本次时间段的内核日志，不清空系统日志；读取被限制时在 Agent 日志中注明。

同机 Job 串行，线程、多进程或 kthread 的并发负载由 Case 自己组织，建议在线程汇合后集中断言。程序应遵守会话生命周期，避免自行脱离进程组守护运行。当前不支持 target-linux GCOV 自动采集，也不执行重启或关机。

## 维护验证

本地软件回归为 `node --test test/linux-machine.test.js`。需要真实 SSH 与模块装载的集成回归使用：

```sh
JMAKE_CTEST_MACHINE_HOST=user@test-board \
JMAKE_CTEST_MACHINE_KERNEL=/path/to/matching/kernel-build \
JMAKE_CTEST_MACHINE_CC=gcc-13 npm run test:linux-machine
```

其他架构另外指定 `JMAKE_CTEST_MACHINE_ARCH`、`JMAKE_CTEST_MACHINE_CROSS`。可用 `JMAKE_CTEST_MACHINE_EVIDENCE` 保存集成结果。未提供机器或内核目录时，实机测试明确 SKIP；编译、软件测试和某台机器通过都不能替代另一架构或真实硬件的验收。

{% /section %}
