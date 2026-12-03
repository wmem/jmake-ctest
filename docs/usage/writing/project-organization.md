{% section id="jmake-ctest:use:writing:project-organization" title="多文件、Factory、命名空间与测试边界" %}


文件是编译输入，Suite 是 C Test 注册和筛选单位，Job 是构建、运行环境、缓存、超时和结果的隔离边界。共享 Compiler/宏/运行环境的多份产品与测试文件可放同一个 Job：

```js
export const ctest={jobs:factory=>[factory.native({
  id:'unit.math',tests:['test/unit/math/**/*_test.c'],
  sources:['src/math/**/*.c','!src/math/main.c'],headers:['include/math/**/*.h'],
  suites:['math_arithmetic','math_limits']
})]};
export default()=>{};
```

tests 与 sources 均编译；前者表达测试入口，后者表达产品实现。headers 不单独编译，但接受 doctor 检查、进入构建缓存输入并推导 include 目录。suites 是明确 C 标识符，不是文件名或运行时 Suite glob。Pattern 支持路径、`*`、`**`、`?`、字符组、花括号及 `!` 排除；正向必填项不得空匹配，结果排序去重。路径相对 jmake.js 工程根，与启动 Shell cwd 无关；外部工程用 `jmake -P DIR ctest`。

以下边界变化应拆 Job：scope 或 environment 不同；Compiler/宏/flags/Kernel/BusyBox/Board/服务不同；需要独立超时/失败策略/结果或 CI 分片；两组测试不能共享同一进程/固件/UML/服务。仅文件数量或目录层级增加无需创建空 Group。

## 可延迟拆分声明模块

```js
// test/config/native-jobs.mjs
export function nativeJobs(factory){
  const native=factory.nativeCTestJobFactory({defaults:{scope: 'regression',tags:['unit','native'],build:{cflags:['-Werror']}}});
  return factory.jobNamespace({namespace:'unit',source:import.meta.url,factory:native,definitions:[
    {name:'math',tests:['test/unit/math/*_test.c'],sources:['src/math/*.c'],suites:['math']},
    {name:'queue',tests:['test/unit/queue/*_test.c'],sources:['src/queue/*.c'],suites:['queue']}
  ]});
}
```

```js
// jmake.js
import {nativeJobs} from './test/config/native-jobs.mjs';
export const ctest={jobs:factory=>nativeJobs(factory)};
export default()=>{};
```

kernelCTestJobFactory/driverAbiCTestJobFactory 绑定公共 Environment；withJobDefaults 绑定通用默认项，公共默认值采用浅合并规则，显式 tags 替换 helper 默认 tags。jobNamespace 只展开普通 Job 和稳定 ID，保留 source/configPath 来源，不增加运行层级。

推荐 jmake.js 作为唯一根，test/config 存声明/Environment/Factory，test/unit、component、integration 存测试源码，src/include 保持产品边界。目录名不是协议的一部分。

## Job 分类、环境和两种 Profile

分类只有 scope、tags、environment，具体规则见[Job 分类与筛选](../reference/selection.md)。scope 表达 smoke 到 full 的逐级范围；tags 是显式的精确标签；environment 声明逻辑运行条件。默认只执行 regression 及更小范围，显式 Job ID 不施加隐式 scope，但始终受默认环境保护。这些条件只筛选 Job，不代替 C Suite/Case/parameter。

`ctest.profiles` 的 `--profile` 覆盖本次运行 env/Reporter。生产物 Profile 写在 artifact `{target:'tests:debug',role:'executable'}` 或独立 profile 字段；两个维度应明确区分。disabled Job 可查询但执行始终不启动。具体 flags 见[命令](../commands.md)，组合见[Workflow](workflow.md)。

{% /section %}
