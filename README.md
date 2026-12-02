# jmake-ctest

Jmake 的 C 测试插件：在 `jmake.js` 声明 Native、Kernel/UML、Driver、MCU、System 或自定义 Workflow，通过同一命令查询、构建和运行，输出 JSON/JUnit/HTML。需要 Node.js 24；下面的安全本机示例还需要 GCC 和 Ninja，不访问探针、串口或设备。

## 快速配置

先取得 Jmake 与本包的发行 tgz。以下从本插件源码仓根执行，使用相邻Core构建的本地发行目录；换到其它机器时，把 `JMAKE_RELEASE` 改成自己已取得文件的绝对目录。安装源码也应提供真实源码绝对路径，不依赖父目录的 Node 模块解析。

```sh
export JMAKE_RELEASE="${JMAKE_RELEASE:-$(pwd)/../jmake-core/.cache/clean-release}"
export JMAKE_CTEST_TGZ="$(realpath "$JMAKE_RELEASE/jmake-ctest-0.1.2.tgz")"
test -f "$JMAKE_CTEST_TGZ"
export DemoRoot="$(mktemp -d /tmp/jmake-ctest-start.XXXXXX)"
export npm_config_cache="$DemoRoot/npm-cache"
mkdir -p "$DemoRoot/project"
cd "$DemoRoot"
npm install --prefix "$PWD/tools" --cache "$PWD/npm-cache" --no-audit --no-fund \
  "$JMAKE_RELEASE/jmake-0.1.0-dev.5.tgz"
export PATH="$PWD/tools/node_modules/.bin:$PATH"
cd project
printf '{"type":"module"}\n' > package.json
```

创建 `jmake.js`。`jobs(f)` 在模块安装后取得公开 API；列举和计划只创建测试描述。

```js
export const install = {
  modules: {'jmake-ctest': process.env.JMAKE_CTEST_TGZ}
}
export const ctest = {
  jobs: f => [f.native({id: 'math', tests: ['math_test.c'], suites: ['math']})]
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

## API 与限制

从[任务入口](docs/usage/index.md)选择需要的场景；[配置 API](docs/usage/reference/config.md)查询构造器和类型，[构建交接](docs/usage/build-provider.md)说明静态 Target 与源码 Job。

运行只接受当前完整 Core 构建请求确认的产物。请求总体失败、目标 after 失败、角色缺失或取消时，历史 ELF/receipt 不能授权运行；本次 no-op 经确认后可以运行。C API、Fixture/参数、CTP3、GCOV 和资源清理规则分别在完整参考中查询。

MCU Host 模拟和 ARM 编译不能证明真实板卡通过；真实编程、读回和串口验收仍为 **E BLOCKED**。Kernel/Driver 使用匹配 ABI 的 UML 客体；本机示例不需要这些环境。

## 排障

安装报路径错误时先确认 `JMAKE_CTEST_TGZ` 是存在的绝对路径。编译失败先看失败 Build Step 的 stderr；握手错误再核对生产者的 protocolBuildId。不要用旧输出或启动进程退出 0 替代 CTP3 成功。更多处理见[故障排查](docs/usage/troubleshooting.md)。

退出码为成功 0、测试 FAIL 1、基础设施 ERROR 2、CTest 配置错误 3、空选择 4、取消 130；纯空 Case 的旧 2→新 4 兼容调整见[命令](docs/usage/commands.md)。

## 测试与文档

文档整改的实际空工程安装、list/plan 和 Native CTP 记录在 `docs/quality/reader/`，新版离线手册为 `docs/preview/index.html`。维护者按[任务路由](docs/agent/routes.md)选择定点测试；完整开发回归命令为 `npm test`，真实 UML 为 `npm run test:uml`，两者需要相应依赖和环境。

本包独立 Git/版本管理，当前版本 0.1.2。C 运行时授权见 `LICENSE`；来源与兼容历史见[导入记录](docs/development/source-origin.md)，不是当前配置入口。

维护任务从[任务路线](docs/agent/routes.md)进入；仓库约定和使用文档均归入 docs/。
