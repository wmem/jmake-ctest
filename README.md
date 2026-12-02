# jmake-ctest

Jmake 的 C 测试插件：在 `jmake.js` 声明 Native、Kernel/UML、Driver、MCU、System 或自定义 Workflow，通过同一命令查询、构建和运行，输出 JSON/JUnit/HTML。需要 Node.js 24；下面的安全本机示例还需要 GCC 和 Ninja，不访问探针、串口或设备。

## 快速配置

先安装 [Jmake CLI](https://github.com/wmem/jmake#readme)。下面的配置从 npm 安装。如需从 Git 安装，将版本值 `'0.2.0'` 换成 `'git+ssh://git@github.com/wmem/jmake-ctest.git'`。SSH 需要仓库读取权限，可在 URL 后加 `#<提交号>` 固定版本。

可以新建一个空目录试跑示例，也可以在已有 Jmake 工程中接入。工程根目录无需 `package.json` 或 `npm init`。运行 `jmake install` 时，Jmake 会在 `.jmake/modules/` 下管理插件依赖。

在空目录中创建下面的 `jmake.js`。已有 `jmake.js` 时，将插件加入现有的 `install.modules`，并把示例任务加入 `ctest.jobs`。已有本地 tgz 时可用其绝对路径代替版本号。

```js
export const install = {
  modules: {'@wmem/jmake-ctest': '0.2.0'}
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

## Job 分类与筛选

Job 是最小独立调度单位，分类只使用 `scope`、`tags`、`environment`。scope 默认 regression，按 smoke → regression → release → full 包含；tags 默认空数组，显式声明用于精确筛选；没有 environment 的 Job 适用于所有环境。

```sh
jmake ctest --scope regression --tags 'aaa|bbb' --tags ccc
jmake ctest 'driver.*' --env 'host|uml'
jmake ctest --scope full --env '*'
```

ID/Glob 多项 OR；Tag 同一参数内 OR、重复参数之间 AND；不同维度之间 AND。scope 和 env 只能指定一次。无 ID 时隐式 scope 为 regression，显式 ID 不施加隐式 scope。项目默认环境使用 `ctest.selection.defaultEnvironment`；未传 `--env` 且未配置默认环境时，只匹配未声明环境的 Job，显式 ID 也不绕过此保护。`--suite/--case` 仍用于 Job 内部调试。

旧 level、collections、testEnvironment 和对应 CLI 参数已移除，不做兼容。配置示例、精确规则及行为变化见[分类与迁移](docs/usage/reference/selection.md)。Kernel/Driver 的 UML 构建对象参数改名为 `kernelEnvironment`。

## Kernel 与 Driver 测试的源码配置

运行 UML 内核或驱动测试时，在工程根目录的 `.env` 中指定源码位置：

```dotenv
JMAKE_CTEST_KERNEL_SRC=/path/to/linux
JMAKE_CTEST_BUSYBOX_SRC=/path/to/busybox
```

在 `ctest.jobs(factory)` 中创建环境时，可以省略源码路径：

```js
const environment = factory.umlKernelEnvironment({
  kernel: {timeoutMs: 20 * 60_000},
  busybox: {timeoutMs: 10 * 60_000}
})
```

每个源码路径按接口 `sourceDir`、同名进程环境变量、工程 `.env` 的顺序选择。相对路径以工程根目录为基准，使用 `jmake -P` 时读取所选工程的 `.env`。显式空字符串会报配置错误；缺少配置时，在实际构建内核或 BusyBox 时报告对应变量名。显式指定 `preparedOutput` 或 `preparedBinary` 时可以直接复用已准备的产物。

默认构建产物与报告位于 `build/.ctest/`。完整配置见[Kernel UML](docs/usage/scenarios/kernel-uml.md)和[Driver ABI](docs/usage/scenarios/linux-driver-abi.md)。

## API 与限制

从[任务入口](docs/usage/index.md)选择需要的场景；[配置 API](docs/usage/reference/config.md)查询构造器和类型，[构建交接](docs/usage/build-provider.md)说明静态 Target 与源码 Job。

运行只接受当前完整 Core 构建请求确认的产物。请求总体失败、目标 after 失败、角色缺失或取消时，历史 ELF/receipt 不能授权运行；本次 no-op 经确认后可以运行。C API、Fixture/参数、CTP3、GCOV 和资源清理规则分别在完整参考中查询。

MCU Host 模拟和 ARM 编译不能证明真实板卡通过；真实编程、读回和串口验收仍为 **E BLOCKED**。Kernel/Driver 使用匹配 ABI 的 UML 客体；本机示例不需要这些环境。

## 排障

Git 安装失败时先确认 SSH 可以读取插件仓库；使用 tgz 时检查文件的绝对路径。编译失败先看失败 Build Step 的 stderr；握手错误再核对生产者的 protocolBuildId。不要用旧输出或启动进程退出 0 替代 CTP3 成功。更多处理见[故障排查](docs/usage/troubleshooting.md)。

退出码为成功 0、测试 FAIL 1、基础设施 ERROR 2、CTest 配置错误 3、空选择 4、取消 130；纯空 Case 的旧 2→新 4 兼容调整见[命令](docs/usage/commands.md)。

## 测试与文档

文档整改的实际空工程安装、list/plan 和 Native CTP 记录在 `docs/quality/reader/`，新版离线手册为 `docs/preview/index.html`。维护者按[任务路由](docs/agent/routes.md)选择定点测试；完整开发回归命令为 `npm test`，真实 UML 为 `npm run test:uml`，两者需要相应依赖和环境。

`npm test` 包含插件与 Core 的软件集成回归，也可用 `npm run test:core-integration` 单独运行这部分。默认使用相邻的 `../jmake`，其他位置通过 `JMAKE_ROOT` 指定。

本包独立 Git/版本管理，当前版本 0.2.0。C 运行时授权见 `LICENSE`；来源与兼容历史见[导入记录](docs/development/source-origin.md)，不是当前配置入口。

维护任务从[任务路线](docs/agent/routes.md)进入；仓库约定和使用文档均归入 docs/。

真实 UML 回归直接使用本仓根目录 `.env` 中的 `JMAKE_CTEST_KERNEL_SRC` 和 `JMAKE_CTEST_BUSYBOX_SRC`，同名进程环境变量优先。不要求源码是 Git 仓，也不需要预先编译客体。执行 `npm run test:uml` 会从源码构建 Linux、BusyBox、测试模块和 Rootfs，再运行 Kernel 与 Driver 的 CLI 正常、失败和恢复场景，以及公开 JS API 的示例回归；`npm run test:driver:uml` 只运行 Driver 部分。需要 GCC、Make、Flex、Bison、bc、cpio 和静态链接所需的宿主开发库。

测试生成的缓存与构建产物位于本仓和临时消费工程的 `build/.ctest/`，临时工程在结束后删除。源码目录保持不变；源码不存在或结构不正确时，入口返回 `BLOCKED` 和退出码 77，该结果不表示测试通过。
