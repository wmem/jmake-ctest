{% section id="jmake-ctest:use:build-provider" title="当前构建请求与产物角色" %}

JmakeBuildProvider 使用传入的公开 Context，在同一工程锁内调用 ctx.build。只有请求总体 success、实例 files/lifecycle success、角色属于当前成功生产边、绝对规范路径位于 buildRoot 内且为可访问常规文件，才签发 receipt。失败的总体请求即使有独立成功分支也不签；after 失败、取消、缺角色、错 Profile/工程和旧 ELF 都阻止运行。no-op 当前成功可以签发新的 request receipt。

receipt 包括 requestId、instanceKey、Profile、角色/path/size、上下文及生产者 metadata。`protocolBuildId` 由生产者提供，独立于文件内容 hash、路径和 requestId。Jmake 命令还要求本次执行 scope 中的内存签发记录，历史 JSON 加上 success 字段也不能充当当前凭据。普通自定义 BuildProvider API 在普通 executeWorkflow 调用中保留；在 Jmake 命令内自定义 provider 应调用 JmakeBuildProvider/receiptFor 并返回原确认对象。

共享静态测试程序：

```js
export const install = {modules: {'jmake-ctest': '/absolute/path/jmake-ctest-0.1.0.tgz'}}
export default async api => {
  const {nativeTarget} = await api.use('jmake-ctest')
  api.target('math-tests', nativeTarget({tests: ['math_test.c'], suites: ['math']}))
}
export const ctest = {jobs: f => [
  f.native({id: 'math', artifact: {target: 'math-tests', role: 'executable'}}),
  f.native({id: 'math-add', artifact: {target: 'math-tests', role: 'executable'}, run: {case: ['add']}})
]}
```

nativeTarget 使用原 Registry/entry/compiler/depfile/GCOV 算法，由普通 Target/Rule 发布 primary/executable、ctest-info、state/log 及 coverage note 角色。同批次相同目标/Profile/环境复用一个请求。配置的构建环境应进入目标 Profile；同批次对同一目标给出冲突 Job env 会拒绝共享。所有者名字与 producerKey 稳定。mcuTarget 同样把原 Firmware builder 接入普通 Target；它不打开 Board。

源码 Job 的标准 build Step 显式创建临时 Target，经公开 ctx.buildTransient 执行完整 Project/Target 生命周期。原构建缓存保留自己的业务 key 与元数据增量；这些 key 不替代 Core 默认文件语义。临时目标不永久加入工程 Registry。准备好的外部文件是输入，复制后的真实受管角色由当前请求确认。子 worker 在 Rule 内执行原构建算法，并在中断后使被写过的私有 scratch 失效；Core pending/确认负责最终产物组。源码构建写入路径应位于 buildRoot 或显式测试 cache/work/generated 目录，固件 output 推荐 build 下的路径。

为真实 MCU/RTOS 工程生成公共 Runtime 片段：

```js
const {mcuRuntime} = await api.use('jmake-ctest')
const {binary, gcc} = await api.use('@jmake/c')
api.target('firmware', {resolve: async ctx => {
  const runtime = await mcuRuntime(ctx, {suites: ['sample']})
  const result = await binary({
    toolchain: gcc({prefix: 'arm-none-eabi-'}),
    files: ['app.c', ...runtime.sources], headers: runtime.headers,
    includes: runtime.includes,
    cflags: ['-mcpu=cortex-m4', '-mthumb', '-ffreestanding', '-fno-builtin'],
    ldflags: ['-mcpu=cortex-m4', '-mthumb', '-nostdlib', '-Wl,-e,main'], links: ['gcc']
  }).resolve(ctx)
  return {...result, rules: [...runtime.rules, ...result.rules],
    artifacts: {...result.artifacts, ...runtime.artifacts},
    metadata: {...result.metadata, ctest: runtime.metadata}}
}})
```

mcuRuntime 只生成稳定 identity、cautest_config.h 和 cautest_mcu_registry，并提供原公共 C 源码/头路径。应用负责 main、启动文件、链接脚本、时钟/RTOS/驱动和 Board transport；runtime 不生成另一应用入口。明确的 protocolBuildId、workspaceSize 可覆盖默认值。查询仅读旧 identity 或构造待生成内容；普通 Rule 执行时才写文件。

通用 Workflow 可直接使用 `f.artifactBuildStep({name:'app',ref:{target:'app',role:'primary'},protocolRequired:false})`，工厂自动绑定当前 Context 的 provider；后续 Step 通过 `f.getArtifact(ctx,'app')` 读取当前角色。普通非 CTP 产物无需伪造 protocolBuildId。直接导入的普通 artifactBuildStep 仍接受显式 BuildProvider。

{% /section %}
