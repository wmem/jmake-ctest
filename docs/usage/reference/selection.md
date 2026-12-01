{% section id="jmake-ctest:use:reference:selection" title="选择 Job、集合与执行环境" %}

本页用于查询选择的精确组合规则。先由 `ctest.jobs(f)` 登记稳定的 Job，再由命令筛选执行范围；Suite/Case 的选择在 Job 内另行进行。

## Job 选择

同一维度内，多个 Job ID Pattern 为 OR，多个 Level 为 OR，多个 Tag 为 AND；三个维度之间为 AND。Level 是类别，选择 `integration` 不会包含 `unit`。重复 Pattern 不重复执行 Job，结果保持配置顺序。

| 条件 | 语义 |
| --- | --- |
| ID `unit.*`、`component.*` | 匹配任意一个 ID Pattern |
| Level `unit`、`component` | Level 为其中一个 |
| Tag `native`、`fast` | 同时包含两个 Tag |
| 无筛选条件的 run | 所有 enabled Job，可能包括真实硬件测试 |
| 显式指定 disabled Job 的 ID | run 仍不执行；无匹配时 CLI 退出 4 |
| list / plan / doctor | 可选择 disabled Job；不会执行其 Workflow Step |

当前命令可重复 --level/--tag；共享 selectJobs(jobs,options) 接收数组，不替调用者拆分字符串。

`selectJobs()` 返回原 Job 对象组成的只读数组，不加载配置、构建或运行 Step。检查用途需要显式传 `includeDisabled: true`，默认按执行语义排除 disabled Job。

一个 Job 可以包含多个测试源码、产品源码和 Suite。何时合并或拆分见[组织典型项目](../writing/project-organization.md)。

## 集合与环境

`TestJobCommonInput.collections` 声明项目执行集合，`testEnvironment` 声明本执行实例的逻辑条件；两者不改变 C Test 的 `--suite`。同一语义测试在不同环境中需要分别登记执行实例，稳定 ID 区分实例，共用断言即可。

项目可通过 `selection` 定义集合继承及默认环境，例如：

```js {% process=false %}
export const ctest = {selection: {
  defaultEnvironments: ["host"],
  collections: {quick: [], smoke: [], regression: ["quick", "smoke"], release: ["regression"], all: ["*"]},
}}
```

集合先确定执行范围，再与已有筛选条件组合：

| 条件 | 组合规则 |
| --- | --- |
| 同一 collection 的子集合 | 父集合递归包含子集合 |
| 多个 --collection | OR |
| 多个 --environment | OR |
| collection / environment 与 ID、level、tag | 各维度之间 AND；Tag 的既有 AND 不变 |
| ["*"] | 包含当前范围全部测试，执行时仍排除 disabled |

集合声明直接归属；循环、未知集合和错误登记会报配置错误。默认环境的应用条件是：

- 无显式 ID/环境时应用 defaultEnvironments；单独指定 level 或 collection 不解除默认环境。
- 显式 ID/Glob 或环境后才扩大范围。
- 未设置 selection 的工程保持原来的默认行为。

list/plan 应用同一选择，不执行 Workflow，也不获取资源锁。

jmake ctest 可重复 --collection/--environment，也支持这两个选项的逗号列表；共享 `selectJobs()` API 接收数组和可选 policy，不替调用者拆分字符串。环境和直接集合会保留在计划及实际 Job 报告中。

需要在构建前独占共享工作区时，将 physicalResourceStep 放在 prepare 阶段。不同逻辑环境对同一设备应使用相同物理 resourceId；多个锁按一致顺序声明以避免循环等待。

自定义工作流也可使用 `physicalResourceStep({phase: "prepare", ...})`，默认仍为 provision。



`--profile` 选择测试 env/Reporter；产物构建 Profile 在 artifact 的 target/profile 声明。两者不互相替代。命令拼写见[命令](../commands.md)。

{% /section %}
