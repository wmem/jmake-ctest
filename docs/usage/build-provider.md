{% section id="jmake-ctest:use:build-provider" title="当前构建请求与产物角色" %}

`JmakeBuildProvider` 在工程共锁内用公开 Context 发起 `ctx.build`，把本次构建结果交给后续 Runtime。它只在下面条件全部成立时签发 receipt：

- 整体请求为 success；独立分支成功不能抵消其它分支失败。
- 被选实例的 files 与 lifecycle 均为 success，after 失败或取消不能签发。
- 所需角色属于本次可达、成功的生产边，Profile 和工程匹配。
- 每个角色是 buildRoot 内规范绝对路径上的可访问常规文件；缺角色、路径别名或旧 ELF 不能替代。

本次 no-op 经完整确认也可以取得新的 request receipt。receipt 记录 requestId、instanceKey、Profile、角色/path/size、上下文和生产者 metadata。`protocolBuildId` 则由生产者给出，独立于文件内容 hash、路径和 requestId。

Jmake 命令还检查当前执行 scope 的内存签发记录，因此给历史 JSON 补 success 字段无法重新授权运行。普通 `executeWorkflow` 可使用自定义 BuildProvider；在 Jmake 命令里，自定义 provider 应调用 `JmakeBuildProvider/receiptFor` 并返回原确认对象。

## 共享静态 Target

先按[README](../../README.md)将 `JMAKE_CTEST_TGZ` 设为已取得 tgz 的绝对路径，再声明共享测试程序：

```js
export const install = {modules: {'@wmem/jmake-ctest': process.env.JMAKE_CTEST_TGZ}}
export default async api => {
  const {nativeTarget} = await api.use('@wmem/jmake-ctest')
  api.target('math-tests', nativeTarget({tests: ['math_test.c'], suites: ['math']}))
}
export const ctest = {jobs: factory => [
  factory.native({id: 'math', artifact: {target: 'math-tests', role: 'executable'}}),
  factory.native({id: 'math-add', artifact: {target: 'math-tests', role: 'executable'}, run: {case: ['add']}})
]}
```

`nativeTarget` 使用 Registry/entry/compiler/depfile/GCOV 算法，由普通 Target/Rule 发布 primary/executable、ctest-info、state/log 及 coverage note 角色。同批次相同目标/Profile/环境复用一个请求。配置的构建环境应进入目标 Profile；同批次对同一目标给出冲突 Job env 会拒绝共享。所有者名字与 producerKey 稳定。`mcuTarget` 同样把 Firmware builder 接入普通 Target；它不打开 Board。

## 源码 Job 的临时构建

源码 Job 的标准 build Step 显式创建临时 Target，经公开 ctx.buildTransient 执行完整 Project/Target 生命周期。构建缓存保留自己的业务 key 与元数据增量；这些 key 不替代 Core 默认文件语义。临时目标不永久加入工程 Registry。准备好的外部文件是输入，复制后的真实受管角色由当前请求确认。子 worker 在 Rule 内执行构建算法，并在中断后使被写过的私有 scratch 失效；Core pending/确认负责最终产物组。源码构建写入路径应位于 buildRoot 或显式测试 cache/work/generated 目录，固件 output 推荐 build 下的路径。

## 构建日志交接

普通 Target 的 provider 和源码临时 Target 的 bridge 都将 Core onOutput 接入当前 Step.output，并把完整输出保存为当前 Job 的 log Artifact。界面显示策略由 CTest 决定，Core 保持通用构建层；日志回调不会替代 BuildResult/receipt 成功校验。日志位置、默认显示及 verbose 行为见[进度与构建日志](reference/results.md#进度与构建日志)。单独执行 jmake build 继续使用 Core 原有终端输出。

## MCU/RTOS 的公共 Runtime 片段

真实应用保留自己的入口，以下片段只生成测试 Runtime 所需文件；它不打开 Board，也不代表实机验收：

```js
const {mcuRuntime} = await api.use('@wmem/jmake-ctest')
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

mcuRuntime 只生成稳定 identity、cautest_config.h 和 cautest_mcu_registry，并提供公共 C 源码/头路径。应用负责 main、启动文件、链接脚本、时钟/RTOS/驱动和 Board transport；runtime 不生成另一应用入口。明确的 protocolBuildId、workspaceSize 可覆盖默认值。查询仅读旧 identity 或构造待生成内容；普通 Rule 执行时才写文件。

## 非 CTP 产物

通用 Workflow 可直接使用 `factory.artifactBuildStep({name:'app',ref:{target:'app',role:'primary'},protocolRequired:false})`，工厂自动绑定当前 Context 的 provider；后续 Step 通过 `factory.getArtifact(ctx,'app')` 读取当前角色。普通非 CTP 产物无需伪造 protocolBuildId。直接导入的普通 artifactBuildStep 仍接受显式 BuildProvider。

{% /section %}
