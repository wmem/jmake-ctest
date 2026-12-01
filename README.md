# jmake-ctest

Jmake 的 CTest 插件，保留 Cautest 的 Native C、Kernel/UML、Driver、MCU、System、Workflow、CTP3、GCOV 和报告能力。包版本为 0.1.0，独立 Git 与版本管理；C 运行时及协议许可证见 [LICENSE](LICENSE) 和 [导入记录](COPY-BASELINE.md)。需要 Node.js 24、Jmake 和相应目标工具链。

在 `jmake.js` 中声明模块安装来源和测试：

```js
export const install = {
  modules: {'jmake-ctest': '/absolute/path/jmake-ctest-0.1.0.tgz'}
}
export const ctest = {
  jobs: f => [f.native({id: 'math', tests: ['math_test.c'], suites: ['math']})]
}
export default () => {}
```

`math_test.c`：

```c
#include <cautest/cautest.h>
CAUTEST_CASE(add) { CAUTEST_EXPECT_EQ_INT(4, 2 + 2); }
CAUTEST_SUITE(math, CAUTEST_CASE_ENTRY(add));
```

```sh
jmake install
jmake ctest --list
jmake ctest math --reporter json --reporter junit --reporter html
```

`jobs(f)` 延迟取得已安装模块 API。列举和计划只构造描述；执行时完整 Core 构建请求确认产物与生命周期，再运行 CTP 会话。默认结果位于 `build/.ctest/results/<run-id>/`。

[使用与全部能力](docs/usage/index.md) · [构建与角色交接](docs/usage/build-provider.md) · [命令和退出码](docs/usage/commands.md) · [迁移与原测试映射](docs/development/jmake-migration.md)

本地开发：`npm ci && npm test`。真实 UML 验证：`npm run test:uml`，环境准备与命令见使用文档。MCU 模拟会明确标为模拟；真实编程和通信需要授权设备。
