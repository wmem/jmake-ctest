# jmake-ctest

Jmake 的 C 测试插件：在 `jmake.js` 声明 Native、Kernel/UML、Driver、MCU、System 或自定义 Workflow，通过同一命令查询、构建和运行，输出 JSON/JUnit/HTML。需要 Node.js 24；下面的安全本机示例还需要 GCC 和 Ninja，不访问探针、串口或设备。

## 支持哪些测试

| 任务 | 入口和适用条件 | 详细说明 |
| --- | --- | --- |
| 本机 C 单测 | factory.native，自动生成 Registry 和入口 | [Native](docs/usage/scenarios/native-c.md)、[编译与运行参数](docs/usage/reference/native.md) |
| Kernel 上下文源码单测 | factory.kernel，需要 Linux 与 BusyBox；extraModules 可直接引用声明的内核模块 Target | [Kernel/UML](docs/usage/scenarios/kernel-uml.md) |
| 驱动逻辑或设备 ABI | 源码单测；Driver Target 或 Makefile + Guest 源码，支持可选 Probe | [驱动源码](docs/usage/scenarios/linux-driver-unit.md)、[Driver ABI](docs/usage/scenarios/linux-driver-abi.md) |
| Linux 本机或 SSH 机器 | 用户态、Kernel 源码、可选驱动/Probe 或已有程序 | [Linux 机器测试](docs/usage/scenarios/linux-machine.md) |
| MCU 协议和板卡接入 | factory.mcu、模拟 Board 或用户提供的硬件 Adapter | [MCU 模拟](docs/usage/scenarios/mcu-simulated.md)、[实机接入](docs/usage/scenarios/mcu-real.md) |
| JS、进程、服务和 CLI | factory.system，或组合 prepare/build/run/collect Step | [System](docs/usage/scenarios/system-script.md)、[Workflow](docs/usage/writing/workflow.md) |
| 使用已有 Jmake Target | artifact 引用和当前请求 receipt | [构建交接](docs/usage/build-provider.md) |
| 分类筛选、报告与覆盖率 | scope/tags/environment，JSON/JUnit/HTML、事件和 Native GCOV | [选择规则](docs/usage/reference/selection.md)、[结果](docs/usage/reference/results.md)、[GCOV](docs/usage/reference/coverage.md) |

Job 是独立调度单位，内部可以有多个 Suite/Case。先用下面的 Native 示例跑通，再按表进入所需场景；根配置和所有 Job 的公共参数见[配置参考](docs/usage/reference/config.md)。

## 快速配置

先安装 [Jmake CLI](https://github.com/wmem/jmake#readme)。下面的配置从 npm 安装。如需从 Git 安装，将版本值 `'0.6.0'` 换成 `'git+ssh://git@github.com/wmem/jmake-ctest.git'`。SSH 需要仓库读取权限，可在 URL 后加 `#<提交号>` 固定版本。

可以新建一个空目录试跑示例，也可以在已有 Jmake 工程中接入。工程根目录无需 `package.json` 或 `npm init`。运行 `jmake install` 时，Jmake 会在 `.jmake/modules/` 下管理插件依赖。

在空目录中创建下面的 `jmake.js`。已有 `jmake.js` 时，将插件加入现有的 `install.modules`，并把示例任务加入 `ctest.jobs`。已有本地 tgz 时可用其绝对路径代替版本号。

```js
export const install = {
  modules: {'@wmem/jmake-ctest': '0.6.0'}
}
export const ctest = {
  jobs: factory => [factory.native({id: 'math', tests: ['math_test.c'], suites: ['math']})]
}
export default () => {}
```

创建 `math_test.c`。Suite 名称对应配置中的 `suites`，运行入口和 Registry 由插件生成。

```c
#include <cautest/cautest.h>
CAUTEST_CASE(add) { CAUTEST_EXPECT_EQ_INT(4, 2 + 2); }
CAUTEST_SUITE(math, CAUTEST_CASE_ENTRY(add));
```

## 执行命令

```sh
jmake install
jmake ctest --list --json
jmake ctest --plan --json
jmake ctest math --reporter json --reporter junit --reporter html --json
```

前两个查询不编译、不启动客体、不打开探针或串口。运行应返回 0，`math/add` 为 PASS。结果默认写到 `build/.ctest/results/<run-id>/`，包含 Result、事件、各 Job 的产物和报告；[结果参考](docs/usage/reference/results.md)说明具体结构。

所有内置编译默认使用全部可用 CPU。`jmake ctest -j8` 覆盖本次编译并行度；长期配置使用进程环境变量或工程 `.env` 中的 `JMAKE_CTEST_JOBS=8`。普通构建使用独立的 `JMAKE_JOBS`。优先级和适用范围见[构建并行度](docs/usage/commands.md#构建并行度)。

Job 可声明 `prepareThrough: 'build'`，允许提前准备源码构建，测试与清理仍按 Job 顺序执行；同一 Job 内所有步骤仍串行。`-p/--prepare-jobs` 控制同时准备的 Job 数，默认 3，长期配置使用 `JMAKE_CTEST_PREPARE_JOBS`。未声明的 Job 保持原顺序，范围和优先级见[提前准备](docs/usage/commands.md#跨-job-提前准备)。

## Job 分类与筛选

分类只使用 scope、tags、environment。默认执行 regression 及更小范围；显式 Job ID 不受隐式 scope 限制，但仍受环境保护。未声明 environment 的 Job 通用于各环境；没有默认环境时，仅选择这类 Job。

`selection.defaultEnvironment` 与 `--env` 使用相同的选择语法，可写 `'host'`、`'host|uml'` 或 `'*'`；显式 `--env` 替换默认选择。每个 Job 的 `environment` 仍是单个名称。

`--tags 'aaa|bbb' --tags ccc` 表示标签的 `(aaa OR bbb) AND ccc`。常见命令如下：

```sh
jmake ctest 'driver.*' --env 'host|uml'
jmake ctest --scope full --env '*'
```

完整 AND/OR、默认环境和非法参数规则见[分类与迁移](docs/usage/reference/selection.md)。旧 level、collections、testEnvironment 已移除；Kernel/Driver 的 UML 构建对象使用 kernelEnvironment。

## Kernel 与 Driver 测试的源码配置

运行 UML 内核或驱动测试时，在工程根目录的 `.env` 中指定源码位置：

```dotenv
JMAKE_CTEST_KERNEL_SRC=/path/to/linux
JMAKE_CTEST_BUSYBOX_SRC=/path/to/busybox
```

每个源码路径按接口 `sourceDir`、同名进程环境变量、工程 `.env` 的顺序选择。相对路径以工程根目录为基准，使用 `jmake -P` 时读取所选工程的 `.env`。显式空字符串会报配置错误；缺少配置时，在实际构建内核或 BusyBox 时报告对应变量名。显式指定 `preparedOutput` 或 `preparedBinary` 时可以直接复用已准备的产物。

测试独立产品模块时，`extraModules: [{target: 'cmoe'}]` 自动用测试内核构建目标、传递符号表并装载，再执行测试。完整声明和可运行例子见 [Kernel UML](docs/usage/scenarios/kernel-uml.md#直接测试已声明的内核模块)。

多个源码 Kernel Job 可引用同一 Target 声明；各 Job 独立编译和保存模块产物，同一 Job 重复运行增量复用。详见[多 Job 模块隔离](docs/usage/scenarios/kernel-uml.md#多个-job-引用同一个模块)。

默认构建产物与报告位于 `build/.ctest/`。完整配置见[Kernel UML](docs/usage/scenarios/kernel-uml.md)和[Driver ABI](docs/usage/scenarios/linux-driver-abi.md)。

Driver 接口测试也可写 `drivers: [{target: 'device'}]` 配合 `guest: {tests: ['guest_test.c']}`。驱动由 Target 编译，Guest 入口和 Registry 由插件生成；见 [Driver ABI](docs/usage/scenarios/linux-driver-abi.md)。

## API 与限制

从[任务入口](docs/usage/index.md)选择需要的场景；[配置 API](docs/usage/reference/config.md)查询构造器和类型，[构建交接](docs/usage/build-provider.md)说明静态 Target 与源码 Job。

运行时由 CTest 统一管理进度和编译日志：默认保留进度面板，完整 Core 构建输出写入当前 Job 结果目录；失败时显示末尾诊断及日志路径，`--verbose` 实时展开输出并重画进度。普通 Target 和源码临时 Target 都适用，`--json` stdout 保持纯 JSON。详情见[进度与日志](docs/usage/reference/results.md#进度与构建日志)。

运行只接受当前完整 Core 构建请求确认的产物。请求总体失败、目标 after 失败、角色缺失或取消时，历史 ELF/receipt 不能授权运行；本次 no-op 经确认后可以运行。C API、Fixture/参数、CTP3、GCOV 和资源清理规则分别在完整参考中查询。

Linux 机器使用 `factory.linuxMachineEnvironment()`、`factory.linuxProcess()` 和 `factory.linuxKernel()`，直接在 ctest 中声明源码或已有程序，自动构建、部署并返回现有格式的结果，无需额外声明 Target。模块 Runtime 节点统一为 `/dev/jmake-ctest`，Probe 为 `/dev/jmake-ctest-probe`，UML 也使用新路径。完整配置与权限、ABI、清理边界见 [Linux 机器测试](docs/usage/scenarios/linux-machine.md)。

MCU Host 模拟和 ARM 编译不能证明真实板卡通过；真实编程、读回和串口验收仍为 **E BLOCKED**。Kernel/Driver 使用匹配 ABI 的 UML 客体；本机示例不需要这些环境。

## 排障

Git 安装失败时先确认 SSH 可以读取插件仓库；使用 tgz 时检查文件的绝对路径。编译失败先看失败 Build Step 的 stderr；握手错误再核对生产者的 protocolBuildId。不要用旧输出或启动进程退出 0 替代 CTP3 成功。更多处理见[故障排查](docs/usage/troubleshooting.md)。

退出码为成功 0、测试 FAIL 1、基础设施 ERROR 2、CTest 配置错误 3、空选择 4、取消 130；纯空 Case 的旧 2→新 4 兼容调整见[命令](docs/usage/commands.md)。

## 测试与文档

文档整改的实际空工程安装、list/plan 和 Native CTP 记录在 `docs/quality/reader/`，新版离线手册为 `docs/preview/index.html`。维护者按[任务路由](docs/agent/routes.md)选择定点测试；完整开发回归命令为 `npm test`，真实 UML 为 `npm run test:uml`，两者需要相应依赖和环境。

`npm test` 包含插件与 Core 的软件集成回归，也可用 `npm run test:core-integration` 单独运行这部分。默认使用相邻的 `../jmake`，其他位置通过 `JMAKE_ROOT` 指定。

本包独立 Git/版本管理，当前版本 0.6.0。C 运行时授权见 `LICENSE`；来源与兼容历史见[导入记录](docs/development/source-origin.md)，不是当前配置入口。

维护任务从[任务路线](docs/agent/routes.md)进入；仓库约定和使用文档均归入 docs/。

真实 UML 回归直接使用本仓根目录 `.env` 中的 `JMAKE_CTEST_KERNEL_SRC` 和 `JMAKE_CTEST_BUSYBOX_SRC`，同名进程环境变量优先。不要求源码是 Git 仓，也不需要预先编译客体。执行 `npm run test:uml` 会从源码构建 Linux、BusyBox、测试模块和 Rootfs，再运行 Kernel 与 Driver 的 CLI 正常、失败和恢复场景，以及公开 JS API 的示例回归；`npm run test:driver:uml` 只运行 Driver 部分。需要 GCC、Make、Flex、Bison、bc、cpio 和静态链接所需的宿主开发库。

测试生成的缓存与构建产物位于本仓和临时消费工程的 `build/.ctest/`，临时工程在结束后删除。源码目录保持不变；源码不存在或结构不正确时，入口返回 `BLOCKED` 和退出码 77，该结果不表示测试通过。
