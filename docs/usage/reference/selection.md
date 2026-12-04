{% section id="jmake-ctest:use:reference:selection" title="Job 分类与筛选" %}

Job 是最小独立调度单位，内部可以包含多个 Suite/Case。分类只决定选中哪些 Job，不拆分 Workflow、不选择执行器，也不改变 Job 内部的测试与失败判定。

## 三个分类字段

所有标准 Factory、Artifact Factory 和 `testJob()` 使用同一组字段：

| 字段 | 类型和默认值 | 作用 |
| --- | --- | --- |
| `scope` | 单值，默认 `regression` | 执行范围，按 `smoke → regression → release → full` 逐级包含 |
| `tags` | 字符串数组，默认 `[]` | 精确标签；Factory 不自动加入类型标签 |
| `environment` | 可省略的单值字符串 | 逻辑环境名；省略表示适用于所有环境 |

`environment` 不是进程环境变量 `env`，也不是 UML 构建配置。Kernel/Driver 的 UML 构建对象放在 `kernelEnvironment`，仍由 `umlKernelEnvironment()` 创建。

```js {% process=false %}
export const ctest = {
  selection: {defaultEnvironment: 'host'},
  jobs: factory => [
    factory.native({id: 'math', scope: 'smoke', tags: ['fast', 'math'], tests: ['math_test.c'], suites: ['math']}),
    factory.mcu({id: 'board.spi', scope: 'release', tags: ['hardware', 'spi'], environment: 'board', firmware: {kind: 'existing', file: 'build/firmware.elf'}})
  ]
}
```

这里 `math` 没有声明环境，在任何环境中都可匹配；`board.spi` 仅在选择 `board` 或选择全部环境时匹配。环境名使用字母或数字开头，可包含字母、数字、点、下划线和连字符；`*` 保留给环境选择表达式的全选，不是 Job 环境名。

## CLI 的组合规则

不同维度之间使用 AND。每个 Job 按配置顺序最多选中一次，重叠的 ID/Glob 不会造成重复执行。

| 维度 | 选项与规则 |
| --- | --- |
| Job ID/Glob | 多个位置参数之间 OR，支持 `*`、`?`、字符组和花括号 |
| 范围 | `--scope regression` 包含 smoke、regression；只能指定一次 |
| 标签 | `--tags 'aaa|bbb' --tags ccc` 表示 `(aaa OR bbb) AND ccc`；重复参数之间 AND |
| 环境 | `--env 'A|B'` 表示 A OR B；只能指定一次，`--env '*'` 选择全部环境 |

Tag 精确匹配、区分大小写，不解释 Glob，也不拆分逗号。`--tags 'fast,math'` 匹配名为 `fast,math` 的单个 Tag。OR 表达式两侧必须有值；空值、`aaa||bbb`、无效 scope、重复 `--scope/--env` 都是配置错误，返回 3。`*` 作为环境选择时必须单独使用。

```sh {% process=false %}
jmake ctest --scope regression --tags 'fast|math' --tags portable
jmake ctest 'math.*' 'driver.*' --scope release --env 'host|uml'
jmake ctest --scope full --env '*'
```

未指定 Job ID/Glob 时，隐式范围为 `regression`。显式指定 Job ID/Glob 后，不再施加隐式 scope：例如 `jmake ctest 'board.*'` 可以选中 release/full Job，但仍受环境规则保护；显式 `--scope` 始终生效。

## 默认环境与资源保护

没有 `--env` 时使用 `ctest.selection.defaultEnvironment`。项目也没有默认环境时，只匹配未声明 `environment` 的通用 Job。Job ID/Glob、scope、tags 都不能绕过这个保护；指定硬件 Job 的 ID 仍需选中它的环境。

`defaultEnvironment` 与 `--env` 使用同一套选择语法：单个名称、`a|b` 表示 OR，单独的 `*` 表示全部环境。CLI `--env` 替换整个默认表达式，不与默认值合并。例如默认同时选择 Host 和 UML：

```js {% process=false %}
export const ctest = {
  selection: {defaultEnvironment: 'host|uml'},
  jobs: factory => [/* 项目的 Job 声明 */]
}
```

此时省略 `--env` 等价于 `--env 'host|uml'`；加上 `--env board` 则只选择 board 和通用 Job。默认表达式也可写为 `'*'`。空值、`a||b`、`*|a`、数组和非法环境名均报配置错误。每个 Job 的 `environment` 仍只能是单个环境名，不接受表达式；同一个 Job 即使被重复环境或 ID 命中，也最多执行一次。

此前 `defaultEnvironment` 仅接受单个名称，现在放宽为上述字符串选择表达式；旧的数组字段 `defaultEnvironments` 仍不支持。未配置默认环境时的行为保持不变。

```sh {% process=false %}
# 默认 host 环境下选不到 board Job，返回 4。
jmake ctest board.spi
# 显式 ID 解除隐式 scope，环境也明确授权匹配。
jmake ctest board.spi --env board
```

环境名无需在额外注册表中登记。合法名称没有对应的专用 Job 时，仍会匹配通用 Job；若所有维度组合后没有选中 Job，则返回 4。环境选择只筛选声明，不替代设备连接、资源锁或 Adapter 的检查。

`list`、`plan`、`describe` 使用同一个选择器，不构建产物或启动 Workflow；它们可以显示 disabled Job，运行始终排除 disabled。没有显式筛选的空 `list` 保留成功查询空清单的行为；显式空选择和运行时空选择返回 4。

## Suite/Case 与编程接口

`--suite`、`--case`、`--parameter`、`--include`、`--exclude` 仍用于已选中 Job 内的 C Test 调试，不参与 Job 分类。它们的匹配、空选择、协议错误和失败判定保持原有约定，见[命令参考](cli.md)。

`selectJobs(jobs, {selectors, scope, tags, environment, policy})` 返回原 Job 对象组成的只读数组。`tags` 中每个字符串对应一次 `--tags`，`environment` 对应一个 `--env` 表达式，`policy` 可提供 `defaultEnvironment`。检查用途可显式传 `includeDisabled: true`；执行不能据此启用 disabled Job。

`--profile` 覆盖测试进程的 `env` 和 Reporter，产物构建 Profile 由 Target 引用声明；两者都不改变 Job 分类。物理资源互斥仍由 `physicalResourceStep()` 管理。

## 从旧配置迁移

这是不兼容变更，不读取旧分类，也不提供 CLI 别名。按实际执行目的设置 scope，不能把原来的测试层级机械映射为范围。

| 原行为 | 新行为 | 对配置和自动化的影响 |
| --- | --- | --- |
| `level` 为 unit/component/integration/system；各 Factory 有不同默认值 | `scope` 为四级包含范围，统一默认 regression | 删除 `level`；需要保留 unit/driver 等描述时显式写入 tags |
| Factory 自动生成类型 tags | 统一默认 `[]` | 依赖自动标签的筛选需为 Job 显式声明标签 |
| `collections` 和 `selection.collections` 支持继承图 | 删除集合分类 | 根据执行目的改为 scope 或 tags，删除继承图 |
| `testEnvironment`、多值 `defaultEnvironments` | 单值 Job `environment`、字符串表达式 `selection.defaultEnvironment` | 修改字段名；默认值可写 `host`、`host|uml` 或 `*`，不再使用数组 |
| 显式 ID/Glob 绕过默认环境；无配置时不限制环境 | ID/Glob 始终受默认环境保护；没有默认值时只匹配通用 Job | 运行专用环境需显式 `--env`，避免仅凭 ID 启动硬件 |
| 显式环境排除未声明环境的 Job；未知环境名报错 | 未声明环境始终匹配；合法环境名无需注册 | 通用测试可以与各环境实例一同执行；无匹配实例并不等于非法参数 |
| `--tag` 重复/逗号拆分，`--level/--collection/--environment` 可重复 | `--tags` OR/AND、单次 `--scope/--env` | 更新 CI 命令，管道表达式须用 Shell 引号包围 |
| Kernel/Driver 的 `environment` 是 UML 配置对象 | UML 对象改为 `kernelEnvironment` | 同时更新直接 Factory、绑定 Factory、Artifact Job 和示例 |

Config Schema 从 2 升为 3、Result 从 1 升为 2、CLI 从 1 升为 2；计划和 Job 结果记录 scope、tags、environment，删除旧分类字段。CTP、C API、Kernel/Probe ABI 和事件协议没有变化。

{% /section %}
