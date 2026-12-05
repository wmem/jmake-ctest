{% section id="jmake-ctest:use:writing:workflow" title="Workflow、扩展 Step 与资源清理" %}


## 固定阶段与失败策略

阶段顺序为 `prepare → build → provision → run → collect`。Step 描述含 `kind`、`name`（默认 kind）、`phase`、`runWhen`（默认 on-success）、`timeoutMs`、只读 `details` 与 `execute(ctx)`。描述在 list/plan 时构造，execute 仅运行时调用。普通对象不能冒充 Step，阶段逆序会拒绝。`always` 与 `on-failure` 仅用于 collect。

异常、基础设施错误和超时会跳过后续普通 Step，always/on-failure Collect 继续。Case FAIL 默认保留失败但允许后续 Run Step；`policy.stopOnTestFailure:true` 可停止后续普通 Step。Job 默认 `resultMode:'cases'`，无用例 ERROR；显式 allowEmpty 为 SKIP。没有 Case 的任务用 `resultMode:'steps'`，不会伪造 Suite/Case。

```js
export const ctest={jobs(factory){
  return [factory.testJob({id:'system.check',scope: 'regression',policy:{resultMode:'steps'},workflow:[
    factory.execStep({name:'node',program:process.execPath,args:['--version']}),
    factory.defineStep({kind:'evidence',phase:'collect',runWhen:'always',execute(ctx){
      ctx.output('stderr','collected\n');
    }})
  ]})];
}};
export default()=>{};
```

## 跨 Job 提前准备

构建耗时较长、各 Job 准备工作互不依赖时，可以声明允许提前执行的阶段前缀。下面两个 Job 的源码构建可同时推进，第一个 Job 开始测试后，第二个仍可继续构建；测试及后续清理保持 math、queue 的顺序。

```js
export const ctest = {
  defaults: {prepareJobs: 3},
  jobs: factory => [
    factory.native({id: 'math', prepareThrough: 'build', tests: ['math_test.c'], suites: ['math']}),
    factory.native({id: 'queue', prepareThrough: 'build', tests: ['queue_test.c'], suites: ['queue']}),
  ],
}
export default () => {}
```

声明 `prepareThrough: 'prepare'` 只提前执行 prepare；`'build'` 包含 prepare 和 build。一个 Job 内的步骤始终串行，保留同一个 state、Artifact/Resource Store 和 LIFO 清理栈。声明表示作者确认前缀可独立执行，框架不会根据步骤名称推测依赖。未声明的 Job 是顺序屏障；不要在允许提前的前缀中部署设备、启动测试服务，或依赖前一个 Job 的测试结果。

提前准备的运行规则如下：

- 准备并发数仅限制正在准备的 Job，已准备等待执行的 Job 不占名额；配置优先级见[命令](../commands.md#跨-job-提前准备)。
- 单个 Job 的步骤、Step 超时和结果归属保持独立。Job 超时累计准备与后续执行时间，等待执行的时间不扣预算；报告中的 durationMs 仍包含这段等待的实际墙钟时间。
- 自定义准备 Executor 必须响应并向子进程传播 `ctx.signal`。超时或取消后，准备名额要等 Executor 停止写入才释放，不能自行留下后台任务。
- 准备失败时，该 Job 不进入后续普通步骤，失败路径 Collect 和清理仍执行。不启用 failFast 时，其他 Job 可以继续测试。
- 启用 failFast 后，失败被顺序执行段确认时停止后续准备，通知已启动的任务取消，并逐个等待受管进程停止、执行 Collect 和清理。只准备而未测试的 Job 标记 `preparationOnly: true`，没有实际故障时为 SKIP；已经发生的构建错误或清理错误仍保留 ERROR。
- Run Collector 在全部已启动 Job 收尾后执行，包含取消和 failFast 的提前准备任务。取消不能留下后台编译继续使用已结束的上下文。

标准源码 Job 声明 `prepareThrough: 'build'` 时，会通过 Core 0.9.0 提供的 `Context.isolateBuild` 使用独立构建根，产物位于 `build/.jmake/isolated/ctest.<job-id>/` 下，结果目录仍保持原配置。该上下文保留 Project/Target Hook 和完整成功确认；Hook 也必须遵守所声明的独立性，只写所属构建根或自行互斥的外部状态。隔离构建不能在 Hook 内升级为工程独占锁。需要这类全局准备的 Job 应保持未声明，或将其准备成前置顺序屏障。共享静态 Target 与共享构建缓存继续受原有互斥保护。

## Executor 上下文与返回值

| 成员 | 用途 |
| --- | --- |
| `job`, `signal` | 当前 Job 的有效 env/policy 与取消信号 |
| `project` | 绝对 configDir/resultDir/cacheDir/generatedDir/workDir |
| `state: Map<string,unknown>` | 同一 Job 中共享状态，可保留回调和非 JSON 句柄；框架的 native/module/guest/firmware/image/cautest/jmake 前缀用于标准能力 |
| `output(channel,text)` | stdout/stderr 实时日志；JSON 命令不污染最终 stdout |
| `artifacts` | publish/get/has/list；同 kind:name 不可重复发布 |
| `resources` | publish/get/has/ready/fail/close，按 owner 记录长生命周期资源 |
| `results` | 跨 Step 汇总结构化 Suite/Case 结果 |
| `events` | 生命周期与诊断事件 |
| `cTestRun` | 本次 CLI 对标准 C Test Step 的临时选择/超时覆盖 |
| `defer(callback,name?)` | Job 结束按 LIFO 执行一次清理 |

execute 返回 void 或 `{diagnostics?,outcome?:'SUCCESS'|'FAIL'|'ERROR',testResults?:TestSuiteResult[],error?}`，也可返回 Promise。已取得部分 Case 后发生 transport/Target 错误时，可同时保留 testResults 和 error。主失败与 cleanup 故障同时进入 Result，不用清理失败覆盖首因。

`ctx.defer` 应在成功取得句柄后立即注册；需处理“步骤已取消但异步创建句柄才返回”的情况，晚到的 owned 句柄应关闭。不要在后台继续使用已结束的 Step Context。

## 进程与外部结果

`processStart` 支持 process-alive、file、TCP、HTTP 和 custom Ready Probe，保存 stdout/stderr，owned 进程组在清理时终止。`processAttach` 默认 borrowed，仅明确 owned 才由指定 stop 释放。`waitReady`/`waitForReady` 可独立等待资源。`execStep`、`shellExec` 执行命令；`externalTest` 解析 JSON/JUnit 并保留外部 PASS/FAIL/ERROR/SKIP。`collectLogs` 和自定义 collectStep 可在失败路径收集。

通用受管产物可通过 `factory.artifactBuildStep({name:'app',ref:{target:'app',role:'primary'},protocolRequired:false})` 构建，后续用 `factory.getArtifact(ctx,'app')`。它绑定当前 Core Context，完整请求和实例生命周期成功才提供角色。普通非 CTP 产物无需编造协议身份。

## 组合标准 Workflow

完整可执行示例为 `examples/workflow/jmake.js`、`jobs.mjs`：一个 Job 组合真实 Native C 与服务启动后的 Script Case。核心写法：

```js
export const ctest={jobs(factory){
  const native=factory.nativeCTestJob({id:'source.math',tests:['math_test.c'],suites:['math']});
  const script=factory.scriptSystemTestJob({id:'source.api',file:'api.test.mjs'});
  const service=factory.testJob({...script,workflow:[
    factory.processStart({name:'server',program:process.execPath,args:['server.mjs'],ready:{kind:'file',path:'ready'}}),
    ...script.workflow,factory.collectLogs({from:'server'})
  ]});
  return [factory.testJob({id:'system.composed',scope: 'regression',workflow:[factory.composeJobWorkflows(native,service)]})];
}};
export default()=>{};
```

composeJobWorkflows 按阶段合并，保留各来源同阶段顺序及原 env；标准 build Step 即使经 Fragment 克隆也继承来源，由当前完整 Core 请求确认。standardJobFragment 可用 phases/kinds/names 选择，defineFragment 可递归嵌套数组。两个完整 Kernel/UML Backbone 会有 Artifact/Resource/State 名称冲突，应选择可复用部分或保持独立 Job。

## Run Collector

`ctest.collectors` 放置 `factory.runCollector({id,timeoutMs?,details?,collect})` 描述；可在 jobs(factory) 构造时把已创建的 collector 放到共享声明对象，或在普通 API 先创建 TestConfig。collector 的 `collect({run,resultDir,signal,output,exec})` 在所有已执行 Job 后运行，含失败和取消后的收集；list/plan/doctor 不执行。collector 结果独立于测试 Job/Case 计数，首个 collector 失败不阻止后续收集。不要在 collector 中重新打开已经清理的 borrowed 资源。

[结果结构](../reference/results.md) · [API 表](../reference/config.md) · [项目组织](project-organization.md)

Collector 延迟构造示例（每次调用先重置数组，避免程序化重复运行累积描述符）：

```js
const collectors=[];
export const ctest={collectors,jobs(factory){
  collectors.length=0;
  collectors.push(factory.runCollector({id:'summary',collect({run,output}){
    output('stderr','executed jobs: '+run.jobs.length+'\n');
  }}));
  return [factory.system({id:'check',steps:[{program:'node',args:['check.mjs']}]})];
}};
export default()=>{};
```

{% /section %}
