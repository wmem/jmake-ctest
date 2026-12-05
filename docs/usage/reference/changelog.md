{% section id="jmake-ctest:use:reference:changelog" title="版本与兼容范围" %}

jmake-ctest 独立版本为 0.6.0，保持 C API 2.2、CTP 3.1、Kernel ABI 3.0、Probe ABI 1.0。机器可读版本见包内 `versions.json`。

## 0.6.0 — 2026-12-05

- Job 可显式声明 `prepareThrough: 'prepare' | 'build'`，允许跨 Job 提前准备，同一 Job 内的步骤始终串行，后续部署、测试、收集和清理保持所选顺序。未声明的 Job 保留原顺序并形成调度屏障。
- 新增 `-p/--prepare-jobs` 和 `JMAKE_CTEST_PREPARE_JOBS`，按命令参数、进程环境、工程 `.env`、`defaults.prepareJobs`、默认 3 的顺序控制同时准备的 Job 数，与编译 `-j` 独立。
- 标准源码 Job 通过 Core 0.9.0 提供的 `Context.isolateBuild` 使用独立构建根，允许真正并发编译；旧 Core 与共享静态 Target 保留原有构建互斥。完整生命周期和每个请求的成功确认保持独立。
- 准备等待不扣 Job 执行超时，提前启动的任务在 failFast 或取消时先停止写入者，再完成 Collect/清理和 Run Collector。日志与进度按 Job 隔离。用法和边界见[提前准备](../writing/workflow.md#跨-job-提前准备)。

## 0.5.0 — 2026-12-05

新增 Linux 机器测试，可在 `ctest` 中直接声明源码或已有程序，通过 local 或非交互 SSH 完成构建、部署、执行和结果回收：

- `linuxMachineEnvironment` 描述运行机器、开发机内核构建目录和用户态编译器，支持交叉编译。
- `linuxProcess` 运行用户态 CTP3 测试或已有 ELF，可选装载产品模块和 Probe；普通程序支持退出码、JSON、JUnit 和自定义结果解析。
- `linuxKernel` 自动构建并运行内核源码测试，复用现有 JSON/JUnit/HTML 报告。模块支持 Makefile 和 Jmake Target，按 `symbolDeps` 顺序装载。

模块测试需要匹配目标机运行内核的构建目录及目标机 `sudo -n` 免密。会话由机器锁与独立 Agent 监督，正常退出、取消和控制连接断开均回收本次模块；远程清理通过独立完成记录确认，无法确认或卸载失败时报告错误并保留现场。完整用法见 [Linux 机器测试](../scenarios/linux-machine.md)。

**设备节点迁移：** Runtime 从 `/dev/cautest` 改为 `/dev/jmake-ctest`，Probe 从 `/dev/cautest-probe` 改为 `/dev/jmake-ctest-probe`，UML 同时使用新路径。自行打开这些节点的测试程序须更新路径并重新构建；产品驱动自身的设备 ABI 路径由产品定义。

修复共享 Agent 通道在字节分片时损坏中文及多字节字符的问题。C API、CTP、Kernel/Probe ABI 的结构与版本保持不变。

## 0.4.0 — 2026-12-04

新增 `JMAKE_CTEST_JOBS`，支持进程环境、工程 `.env` 和本次 `-j/--jobs` 覆盖，统一配置 Native、MCU、UML Guest/Agent、内核、BusyBox 和模块编译。默认全部使用当前进程可用的 CPU 并行度，替代内核/BusyBox/模块原来的固定 4，以及普通 C 构建未显式配置并行度时通常串行的行为。

通过 Core 构建的产品 Target 也接收该并行度；要同时覆盖其外层 Ninja 和内部 Linux Make，应搭配 Core 0.8.0 或更新版本。普通构建使用独立的 `JMAKE_JOBS`，两变量互不回退。MCU 自定义编译命令从子进程环境接收有效的 `JMAKE_CTEST_JOBS`，自行转换为工具参数。

Job、Workflow Step 和设备操作的执行顺序不变，不引入嵌套总并发预算。完整优先级与用法见[构建并行度](../commands.md#构建并行度)。

## 0.3.1 — 2026-12-03

CTest 通过 Core 0.7.0 的构建输出回调统一显示进度。默认将完整编译输出保存为 Job 日志，失败时显示诊断和日志路径；`--verbose` 实时显示输出并重绘进度，`--json` 的标准输出保持纯 JSON。普通 Target 和临时 Target 构建采用相同方式，取消后的剩余输出仍写入原 Job 日志。

Job 分类、Suite/Case 筛选、失败判定、C API、CTP 和 Kernel/Probe ABI 保持不变。输出范围和日志位置见[构建提供者](../build-provider.md)。

## 0.3.0 — 2026-12-03

源码 Kernel Job 的 extraModules 可以直接引用 Jmake 模块目标，自动使用共享 UML 内核构建、传递符号表，并先装载显式 symbolDeps 后执行测试；普通 deps 仍只构建。这条组合入口需要 Core 0.5.0 或更新版本，配置和边界见[Kernel UML](../scenarios/kernel-uml.md)。原有 artifact 路线继续显式配置匹配内核。

修复 env cc 等包装命令的编译器查询，查询与真实编译保留完整 argv。公开并发默认值、Job 分类与 Suite/Case 选择规则保持不变，C API、CTP 和 Kernel/Probe ABI 不变。

## 0.2.0 — 2026-12-02

本版本不兼容地重构 Job 分类：移除 level、collections、testEnvironment，采用 scope、tags、environment；Kernel/Driver 的 UML 对象改为 kernelEnvironment。默认执行范围与环境保护有不兼容变化，原行为、新行为和操作影响见[迁移表](selection.md#jmake-ctest:use:reference:selection)。Config/Result/CLI Schema 分别为 3/2/2，C API、CTP、Kernel/Probe ABI 保持。

当前构建入口是 Jmake 的完整请求与角色确认；旧 Xmake adapter、独立 CLI 和 cautest.config 不是本包入口。真实 CTP 目录后的纯显式空 Case 选择从旧 2 调整为 4，真正运行/协议/清理 ERROR 仍为 2。0.1.1曾将无标准 C Test Run Step 的 System 预检拒绝恢复为旧2；0.1.2按用户最新明确选择MCU009，仅接受显式 `--case` 的拒绝返回4，其它无Case覆盖仍为2。selection_error与文案、已批准真实CTP空选择4均保留，详见[命令兼容说明](../commands.md)。

上游历史版本和逐项变更完整隔离在源码仓库的 `docs/development/history/upstream-changelog-import.md`，原始导入在 `docs/development/history/usage-cautest-baseline/reference/changelog.md`。它们记录来源事实，不作为当前配置或真实设备通过证明；本页不将历史验收重新计入当前结果。

{% /section %}
