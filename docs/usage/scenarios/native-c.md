{% section id="jmake-ctest:use:scenarios:native-c" title="运行 Native C 测试" %}

Native C Test 适合在开发机直接编译和运行的 C 代码。jmake-ctest 会生成 Registry 和程序入口，把产品源码、测试源码及 C Runtime 编译为本机程序，再通过 CTP3 收集 Suite、Case、Assertion 和日志。它不适合必须依赖 Kernel API、真实 Driver 或硬件外设的代码。

查 tests、sources、headers、build、run 和覆盖率的默认值时，直接看[Native 参数参考](../reference/native.md)；本页按一个完整工程解释使用步骤。

最小 Job 只要求 ID 和至少一个测试源码：

下列 Job 片段放在 `ctest.jobs(factory)` 中，从 `factory` 取得同名构造器。安装与完整空工程入口见[README](../../../README.md)。

```js {% process=false %}
nativeCTestJob({
  id: "unit.math",
  tests: ["test/math_test.c"],
});
```

本包附带的 `examples/c-lib/` 是小而典型的多文件示例：

```text {% process=false %}
examples/c-lib/
├── jmake.js
├── jobs.mjs
├── include/
│   ├── example_limits.h
│   └── example_math.h
├── src/
│   ├── example_limits.c
│   └── example_math.c
└── test/
    ├── example_limits_test.c
    └── example_math_test.c
```

配置完整内容如下：

```js
// jmake.js
import {exampleMathJob} from './jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_TGZ}};
export const ctest={jobs:factory=>[exampleMathJob(factory)]};
export default()=>{};
```

Job 声明保存在 `jobs.mjs`：

```js


export function exampleMathJob(factory, baseDir = ".") {
  const {nativeCTestJob, testConfig}=factory;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  return nativeCTestJob({
    id: "unit.example-math",
    description: "验证数学接口的正常运算和边界行为",
    tests: [fromExample("test/**/*_test.c")],
    sources: [fromExample("src/**/*.c")],
    headers: [fromExample("include/**/*.h")],
    suites: ["example_math", "example_limits"],
  });
}

```

测试文件用 `CAUTEST_CASE` 声明 Case，用 `CAUTEST_SUITE` 组合 Case。jmake-ctest 根据 `suites` 自动生成 Registry，因此不需要手写 `main()`：

```c {% process=false %}
#include <cautest/cautest.h>
#include "example_math.h"

CAUTEST_CASE(adds_two_numbers)
{
    (void)suite_fixture;
    (void)case_fixture;
    (void)cautest_parameter;
    CAUTEST_EXPECT_EQ_INT(5, example_add(2, 3));
}

CAUTEST_SUITE(example_math, CAUTEST_CASE_ENTRY(adds_two_numbers));
```

安装本插件后运行示例：

下面命令中的 `examples/...` 相对本插件源码仓库根目录；使用发行包创建自己的工程时，按[README](../../../README.md)放置文件和安装模块。

```bash {% process=false %}
cd examples/c-lib
jmake ctest doctor
jmake ctest list
jmake ctest plan unit.example-math
jmake ctest run unit.example-math
```

成功时 Console 显示 `SUCCESS`，并包含 `example_math/adds_two_numbers` 和 `example_limits/clamps_to_range`。

完整结果位于 `examples/c-lib/build/.ctest/results/<run-id>/`。

如果 `doctor` 报 Compiler 或静态链接错误，先安装可用的 C99 Compiler；如果报告 Pattern 未匹配，确认命令在示例目录执行，或使用 `jmake -P /absolute/project ctest` 指定工程。

这里的两个测试文件共享 Compiler、构建产物和运行进程，因此属于同一个 Job；新增同边界测试时继续匹配相同 Glob，并把新 Suite 加入 `suites`。需要不同宏、执行范围、隔离或 CI 选择时再拆 Job，详见[组织典型项目](../writing/project-organization.md)。

组件测试仍使用 `nativeCTestJob()` 并增加相应产品输入；scope 按执行目的选择，组件层次可通过显式 `tags: ["component"]` 描述。`nativeCTestJob()` → `NativeCTestJobInput` → `dist/config/schema/native.d.ts`；公共 Job 字段位于 `common.d.ts`。完整索引见[配置 API 索引](../reference/config.md)。


{% /section %}
