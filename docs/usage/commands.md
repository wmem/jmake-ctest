{% section id="jmake-ctest:use:commands" title="命令" %}

`jmake ctest [Job glob ...]` 默认运行所选 Job。先用 list/plan 查询，再执行；查询构造描述，不构建或打开资源。

## 查询、运行和清理

| 任务 | 命令 |
| --- | --- |
| 列举 Job | `jmake ctest --list` 或 `jmake ctest list` |
| 查看步骤 | `jmake ctest --plan` 或 `jmake ctest plan` |
| 查看描述或静态诊断 | `jmake ctest --describe`、`jmake ctest --doctor` |
| 执行 | `jmake ctest run 'unit.*'`，也可省略 run |
| 清测试目录 | `jmake ctest clean --results`；也可选择 --cache、--work、--generated 或 --all |
| 直接协议诊断 | `jmake ctest session` 下选择 process、attach 或 serial，参数见下文 |
| 帮助 | `jmake ctest help` 或 `jmake ctest --help` |

clean 在工程共锁内清理配置的测试目录，不删除 Core 所有权索引；已登记 Core 产物用普通 `jmake clean` 清理。

## 选择与报告选项

| 对象 | 选项与规则 |
| --- | --- |
| 构建并行度 | `-j8`、`-j 8` 或 `--jobs 8`，覆盖本次 CTest 全部内置编译，规则见下文 |
| 提前准备的 Job 数 | `-p3`、`-p 3`、`--prepare-jobs 3` 或 `--prepare-jobs=3`，默认 3，只作用于声明了 `prepareThrough` 的 Job |
| Job | 位置参数是 ID/Glob；`--scope`、`--env` 只能指定一次，`--tags` 可重复，组合规则见[选择参考](reference/selection.md) |
| Reporter | `--reporter` 可重复，支持 json/junit/html/console；显式值可覆盖 Job profile 的默认 Reporter |
| 运行配置与目录 | `--profile` 选择测试配置，`--output-dir` 覆盖结果根 |
| 进度与失败策略 | 默认进度及失败摘要，完整编译日志落盘；`--verbose` 展开日志，`--fail-fast` 在首个 Job 问题后停止后续 Job |
| C Test 选择 | `--include/--exclude/--suite/--case/--parameter` 可重复；`--step` 与 `--case` 同用，限定一个 Run Step |
| C 会话 | `--case-timeout/--run-timeout`，`--suite-policy CONTINUE`，也可选 STOP_ON_FAIL 或 STOP_ON_ERROR |
| 结构化 stdout | `--json` 只在 stdout 输出最终数据，构建和进度在 stderr |

Suite/Case/parameter 按 CTP 目录身份和匹配规则选择；显式空选择返回 4。运行超时不延长构建步骤预算，准确参数与 Direct Session 细节见[命令参考](reference/cli.md)。

process 的 `--target` 是 Core 目标引用，`--role` 默认为 executable；先完成本次完整构建并检查协议身份。attach 使用 `--socket`，serial 使用 `--device/--baud`，外部端点可给 `--build-id`。普通 API `executeDirectSession`/process transport 可用于显式诊断。

## 构建并行度

CTest 的 Native C、MCU 内置模拟固件、UML Guest/Agent、内核、BusyBox 和内核模块编译均默认使用当前进程全部可用 CPU（Node `availableParallelism()`）。通过 Core 构建的产品 Target 也使用 CTest 的并行度。可临时覆盖本次命令：

```sh
jmake ctest -j8
JMAKE_CTEST_JOBS=4 jmake ctest
```

也可在所选工程根 `.env` 配置：

```dotenv
JMAKE_JOBS=8
JMAKE_CTEST_JOBS=4
```

前者用于普通 `jmake build` 和 Linux 模块构建，后者用于 CTest 编译，两者互不回退。CTest 内置构建器按本次 `-j/--jobs`、已有构建器局部 `jobs`、进程环境 `JMAKE_CTEST_JOBS`、工程 `.env`、自动检测的顺序选择。引用 Core Target 时，CTest 将有效并行度作为该构建请求的 `BuildOptions.jobs` 传入，同时覆盖它的外层 Ninja 和 Linux 内部 Make。

值必须是正安全整数，空值及非法值报错；`-P` 以所选工程根读取 `.env`，不修改全局进程环境。并行度控制编译，不改变 Job、Workflow Step 或设备操作的顺序，也不限制嵌套总并发。MCU 自定义固件编译命令通过子进程环境的 `JMAKE_CTEST_JOBS` 接收当前有效值；命令自行将该值转换为对应工具的参数。

## 跨 Job 提前准备

Job 显式配置 `prepareThrough: 'build'` 后，CTest 可以提前执行该 Job 从开头到 build 结束的连续步骤；`'prepare'` 则只允许 prepare 阶段。每个 Job 内部仍逐步串行，后续部署、测试、收集和清理按所选 Job 顺序执行。未声明的 Job 保持原行为，并作为顺序屏障，后面的 Job 不会越过它提前准备。完整状态和清理边界见 [Workflow](writing/workflow.md#跨-job-提前准备)。

```sh
jmake ctest -p3 -j4
JMAKE_CTEST_PREPARE_JOBS=2 jmake ctest
```

准备并发数按以下优先级选择，值必须是正安全整数；空值或非法值直接报配置错误，不回退：

1. 本次 `-p/--prepare-jobs`；程序化 `executeRun` 对应 `prepareJobs`。
2. 进程环境变量 `JMAKE_CTEST_PREPARE_JOBS`。
3. 所选工程根 `.env` 中的同名变量。
4. `ctest.defaults.prepareJobs`。
5. 默认值 3。

名额只计算正在准备的 Job，准备完成后等待测试不占名额，因此 `-p1` 仍允许下一 Job 的准备与当前测试重叠。`-p` 和编译 `-j` 独立，不提供总 CPU 或内存预算；例如 `-p3 -j4` 允许三个 Job 各自使用四路编译。负载或性能测试需要避免后台编译干扰时，不声明提前准备，或将测试放在未声明的顺序屏障 Job 中。

Core 0.9.0 提供的 `Context.isolateBuild` 可以让独立源码编译真正重叠：CTest 为声明了提前准备的 Job 使用独立构建根和图状态，同一缓存或同名构建根仍受锁保护。共享的静态 Target 保留现有工程互斥；旧 Core 缺少该能力时，调度和构建与测试的重叠仍生效，多次标准编译会排队。`list/plan/describe` 只展示声明，不读取准备并发环境配置，也不启动准备工作。

## 退出码

| 码 | 含义 |
| --- | --- |
| 0 | 成功或仅 SKIP |
| 1 | 测试 FAIL |
| 2 | 构建、运行、协议或资源基础设施 ERROR |
| 3 | 已选中 CTest 后的配置/参数错误 |
| 4 | 未选择 Job/Case |
| 130 | 取消 |

Core 未找到工程、命令注册冲突等全局错误遵守 Core 的退出约定。

兼容调整（I023）：旧 Cautest b9cce34 对真实 CTP 目录完成后的显式空 Case 选择返回 2，空 Job 返回 4。本包将前一种纯空选择、零执行 Case 且没有其它运行/cleanup/collector 故障的结果调整为 4，便于脚本区分未选择与真实 ERROR。报告仍保留 selection_error；构建、协议、运行或清理故障继续为 2。

System Workflow 没有标准 C Test Run Step 时，在 Session 建立前拒绝 C Test 筛选/覆盖，保持 selection_error 文案且不执行步骤。0.1.1曾将这类预检恢复为旧2；用户最新明确选择（MCU009）接受显式 `--case` 的旧2→新4，因此0.1.2仅将带 `--case` 的此类拒绝映射为4，不再声称旧新同码。没有 `--case` 的其它不支持覆盖（如 `--suite`、`--case-timeout`）仍为2。

{% /section %}
