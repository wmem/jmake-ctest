{% section id="jmake-ctest:use:writing:workflow" title="Workflow、扩展 Step 与资源清理" %}

来源适配：保留上游 b9cce34 / 导入 106f3f2 的 Workflow 技术语义；示例改为 `jmake.js` 的延迟 `ctest.jobs(f)`。普通项目先声明多个独立 Job，再用 ID/level/tag/collection/environment 选择；多个能力确实共享状态、超时和失败传播时再组合。

## 固定阶段与失败策略

阶段顺序为 `prepare → build → provision → run → collect`。Step 描述含 `kind`、`name`（默认 kind）、`phase`、`runWhen`（默认 on-success）、`timeoutMs`、只读 `details` 与 `execute(ctx)`。描述在 list/plan 时构造，execute 仅运行时调用。普通对象不能冒充 Step，阶段逆序会拒绝。`always` 与 `on-failure` 仅用于 collect。

异常、基础设施错误和超时会跳过后续普通 Step，always/on-failure Collect 继续。Case FAIL 默认保留失败但允许后续 Run Step；`policy.stopOnTestFailure:true` 可停止后续普通 Step。Job 默认 `resultMode:'cases'`，无用例 ERROR；显式 allowEmpty 为 SKIP。没有 Case 的任务用 `resultMode:'steps'`，不会伪造 Suite/Case。

```js
export const ctest={jobs(f){
  return [f.testJob({id:'system.check',level:'system',policy:{resultMode:'steps'},workflow:[
    f.execStep({name:'node',program:process.execPath,args:['--version']}),
    f.defineStep({kind:'evidence',phase:'collect',runWhen:'always',execute(ctx){
      ctx.output('stderr','collected\n');
    }})
  ]})];
}};
export default()=>{};
```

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

通用受管产物可通过 `f.artifactBuildStep({name:'app',ref:{target:'app',role:'primary'},protocolRequired:false})` 构建，后续用 `f.getArtifact(ctx,'app')`。它绑定当前 Core Context，完整请求和实例生命周期成功才提供角色。普通非 CTP 产物无需编造协议身份。

## 组合标准 Workflow

完整可执行示例为 `examples/workflow/jmake.js`、`jobs.mjs`：一个 Job 组合真实 Native C 与服务启动后的 Script Case。核心写法：

```js
export const ctest={jobs(f){
  const native=f.nativeCTestJob({id:'source.math',tests:['math_test.c'],suites:['math']});
  const script=f.scriptSystemTestJob({id:'source.api',file:'api.test.mjs'});
  const service=f.testJob({...script,workflow:[
    f.processStart({name:'server',program:process.execPath,args:['server.mjs'],ready:{kind:'file',path:'ready'}}),
    ...script.workflow,f.collectLogs({from:'server'})
  ]});
  return [f.testJob({id:'system.composed',level:'system',workflow:[f.composeJobWorkflows(native,service)]})];
}};
export default()=>{};
```

composeJobWorkflows 按阶段合并，保留各来源同阶段顺序及原 env；标准 build Step 即使经 Fragment 克隆也继承来源，由当前完整 Core 请求确认。standardJobFragment 可用 phases/kinds/names 选择，defineFragment 可递归嵌套数组。两个完整 Kernel/UML Backbone 会有 Artifact/Resource/State 名称冲突，应选择可复用部分或保持独立 Job。

## Run Collector

`ctest.collectors` 放置 `f.runCollector({id,timeoutMs?,details?,collect})` 描述；可在 jobs(f) 构造时把已创建的 collector 放到共享声明对象，或在普通 API 先创建 TestConfig。collector 的 `collect({run,resultDir,signal,output,exec})` 在所有已执行 Job 后运行，含失败和取消后的收集；list/plan/doctor 不执行。collector 结果独立于测试 Job/Case 计数，首个 collector 失败不阻止后续收集。不要在 collector 中重新打开已经清理的 borrowed 资源。

[结果结构](../reference/results.md) · [API 表](../reference/config.md) · [项目组织](project-organization.md)

Collector 延迟构造示例（每次调用先重置数组，避免程序化重复运行累积描述符）：

```js
const collectors=[];
export const ctest={collectors,jobs(f){
  collectors.length=0;
  collectors.push(f.runCollector({id:'summary',collect({run,output}){
    output('stderr','executed jobs: '+run.jobs.length+'\n');
  }}));
  return [f.system({id:'check',steps:[{program:'node',args:['check.mjs']}]})];
}};
export default()=>{};
```

{% /section %}
