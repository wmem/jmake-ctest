{% section id="jmake-ctest:use:reference:coverage" title="GCOV 覆盖率与源映射" %}

来源适配：保留上游 Native/Kernel GCOV collector、原 assets 与配置/结果语义；构建确认由当前 Core 请求提供。

## Native 源码 Job

```js
export const ctest={jobs:f=>[f.native({id:'math',tests:['math_test.c'],suites:['math'],coverage:{}})]};
export default()=>{};
```

coverage 只接受 `tool?:string`、`timeoutMs?:positive number`，默认 gcov；不是布尔开关。原编译器加入 coverage instrumentation，当前 nativeTarget/源码 build Step 把每个当前 `.gcno` 作为 `gcov-note-N` 角色。运行前清理本轮 raw 目录，设置 GCOV_PREFIX/GCOV_PREFIX_STRIP，让每次 Run 的 `.gcda` 与历史构建数据隔离。

静态产物形式使用 `nativeTarget({...coverage:{}})`，消费 Job 使用 `f.native({artifact:{target:'tests',role:'executable'},coverage:{}})`。消费外部 Target 时，生产者必须实际启用 GCC coverage 并声明当前 note 角色；仅写 `coverage:{}` 不能给一个未插桩 ELF 补出覆盖率。缺 note、工具不存在、gcov 失败或无报告均明确 ERROR，不拿历史 receipt 继续。

## 配对和输出

Native 收集位于 `resultDir/coverage/<artifactName>/`：raw 是本轮 gcda，objects 下为逐 note 的隔离副本，reports 下为 gcov 输出。原 Native 扁平布局可直接输出到该 coverage 目录；绝对布局保留源目录层次。每个 note 用独立 objects 子目录，同名 basename 不会共享文件；gcov 参数指向该 note 的对应目录。

collector 把当前 note 与本轮匹配 gcda 配对，缺 gcda 的未执行对象仍由 gcov 表达零命中；不读取构建目录中上次运行的 gcda。`.gcov` 报告文件和源映射路径记录在 coverage Artifact.metadata.reports 中。Case FAIL 后 always collect 仍运行；构建失败没有 Artifact 时记录 coverage_skipped，不消费历史输出。

## Kernel UML

kernelCTestJob 的 `coverage:{tool?,timeoutMs?}` 保留原 Kernel GCOV 支持：UML Kernel 必须启用相应 GCOV/hostfs/debugfs 支持；Test Module 构建 note，客体通过 debugfs 暴露实际数据并由 hostfs 收集到本轮目录，再按 note/source 对照生成报告。preparedOutput 必须事先具备 `CONFIG_GCOV_KERNEL=y`；缺支持会在启动前拒绝，prepared 输入不写配置。要应用 configFragments，请使用原源码构建分支或先准备匹配树。

Kernel 源码测试路径保留 coverage；通用 Artifact Kernel/Driver 路径没有因此自动得到 Kernel coverage 能力，生产者需提供其明确支持的 note/data/source 契约。真实 Kernel/Driver Case PASS 也不等同于已经验证 GCOV。

## 区分三种身份

Core 文件/角色成功状态决定本次可执行产物，producer protocolBuildId 决定 CTP HELLO 身份，原缓存 fingerprint 决定构建业务复用。它们都不是覆盖率命中数。没有执行、工具失败或缺来源时不得把旧 gcov 文件当本次报告。

[Result/Reporter](results.md) · [构建与 receipt](../build-provider.md)

{% /section %}
