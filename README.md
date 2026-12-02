# jmake-ctest

Jmake 的 C 测试插件：在 `jmake.js` 声明 Native、Kernel/UML、Driver、MCU、System 或自定义 Workflow，通过同一命令查询、构建和运行，输出 JSON/JUnit/HTML。需要 Node.js 24；下面的安全本机示例还需要 GCC 和 Ninja，不访问探针、串口或设备。

## 快速配置

先安装 [Jmake CLI](https://github.com/wmem/jmake-core#readme)。下面的配置从 npm 安装。如需从 Git 安装，将版本值 `'0.1.4'` 换成 `'git+ssh://git@github.com/wmem/jmake-ctest.git'`。SSH 需要仓库读取权限，可在 URL 后加 `#<提交号>` 固定版本。

可以新建一个空目录试跑示例，也可以在已有 Jmake 工程中接入。工程根目录无需 `package.json` 或 `npm init`。运行 `jmake install` 时，Jmake 会在 `.jmake/modules/` 下管理插件依赖。

在空目录中创建下面的 `jmake.js`。已有 `jmake.js` 时，将插件加入现有的 `install.modules`，并把示例任务加入 `ctest.jobs`。已有本地 tgz 时可用其绝对路径代替版本号。

```js
export const install = {
  modules: {'@wmem/jmake-ctest': '0.1.4'}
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

在本仓运行 `npm run test:core-integration` 可验证插件与 Core 的互操作，包括真实 UML 内核和驱动用例。用 `JMAKE_ROOT` 指定 Core 源码目录，`JMAKE_GUEST_AREA` 指定已准备好的 UML/BusyBox 环境。

本包独立 Git/版本管理，当前版本 0.1.4。C 运行时授权见 `LICENSE`；来源与兼容历史见[导入记录](docs/development/source-origin.md)，不是当前配置入口。

维护任务从[任务路线](docs/agent/routes.md)进入；仓库约定和使用文档均归入 docs/。

五个包的联合发行验收在本仓运行 `npm run test:suite-release`，通过 `JMAKE_ROOT` 和 `JMAKE_RELEASE_DIR` 指定 Core 与联合发行目录。相关联合打包脚本位于 `test/integration/suite-release/`。

UML 测试环境在本仓准备。设置 `JMAKE_KERNEL_SOURCE` 和 `JMAKE_BUSYBOX_SOURCE` 为源码 Git 仓路径后，运行 `sh scripts/prepare-guest.sh` 编译，再运行 `sh scripts/guest-smoke.sh` 验证启动。默认产物位于本仓 `.cache/guest/`，可用 `JMAKE_GUEST_AREA` 指定位置。
