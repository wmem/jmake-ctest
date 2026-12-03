{% section id="jmake-ctest:use:overview" title="理解 Job、Workflow 和 Case" %}

jmake-ctest 用 Job 隔离构建、运行环境、超时和结果。一个 Job 可以编译多份产品与测试源码；需要不同编译选项、设备或生命周期时才拆成不同 Job。文件数增加本身不要求拆分。

## 从配置到结果

在 `jmake.js` 导出 `ctest`，用 `jobs(factory)` 构造普通 TestJob。`list` 展示 Job，`plan` 展示 Workflow；`run` 才执行并产生 Result。查询不会构建或取得探针、串口、UML 等资源。

```text
ctest.jobs(factory)
  → TestJob
    → prepare → build → provision → run → collect
      → JobResult → Suite/Group → Case → Assertion/Diagnostic
```

标准构造器 `factory.native/kernel/driver/mcu/system` 展开为相同的 Step 执行模型。只有需要共享一次状态、生命周期和失败传播时才组合 Workflow；独立测试直接登记多个 Job 即可。详细构造器与多文件声明见[配置 API](reference/config.md)和[项目组织](writing/project-organization.md)。

## Step 的失败和资源归属

Phase 顺序固定。普通 Step 失败后不再启动后续普通 Step；`runWhen: 'always'` 或 `'on-failure'` 的 Collect Step 仍可收集诊断。已登记的 Cleanup 按 LIFO 执行，主失败与清理故障同时进入结果。自定义 Step、状态和资源接口见[Workflow](writing/workflow.md)。

源码 Job 的 build Step 使用完整 Core 请求确认产物和生命周期，随后才运行。共享构建文件不表示共享进程或 UML 会话；每个 Job 仍负责自己的运行资源。消费已有 Target 的条件见[构建与角色](build-provider.md)。

## Suite、Case 与两类选择

C 源码用 `CAUTEST_CASE`/`CAUTEST_PARAM_CASE` 定义 Case，用 `CAUTEST_SUITE` 组合。Native、Kernel Test Module 与 Driver Guest 根据 `suites` 生成 Registry；MCU 固件可显式提供 Registry。`suites` 是合法 C 符号，运行时 `run.suite` 才用于筛选。

Job 的 ID/Glob、scope、tags、environment 先决定运行哪些环境；Suite/Case/parameter 再决定该 Job 内执行什么断言。精确 AND/OR 与默认环境规则集中在[选择参考](reference/selection.md)。Script System Test 使用 `defineScriptTest()`，结果仍是 PASS/FAIL/SKIP/ERROR Case。

## 配置和结果的边界

`ctest.defaults` 保存项目级目录及通用超时；`ctest.profiles` 覆盖运行 env/Reporter，不创建 Job、不改变 Workflow。产物的 Core Profile 则显式写在 artifact 引用中。

每次 Run 有独立的 Job/Step/Case、事件、诊断和 Artifact。如何定位主错误、cleanup 错误和具体生产请求见[结果参考](reference/results.md)；如何开始各场景见[任务入口](index.md)。

{% /section %}
