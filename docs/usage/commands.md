{% section id="jmake-ctest:use:commands" title="命令" %}

`jmake ctest [Job glob ...]` 默认执行。`--list`、`--plan`、`--describe`、`--doctor` 选择查询，也保留 `list/plan/describe/doctor/run/clean/session/help` 操作名。

可重复选项：`--collection`、`--environment`、`--level`、`--tag`、`--reporter`、`--include`、`--exclude`、`--suite`、`--case`、`--parameter`。Reporter 支持 json/junit/html/console；Job profile 的默认值可由显式 Reporter 覆盖。`--profile` 选择测试配置，`--output-dir` 覆盖结果根，`--verbose` 展开日志，`--fail-fast` 在首个 Job 问题后停止后续 Job。

C 会话保留 `--step`、`--case-timeout`、`--run-timeout`、`--suite-policy CONTINUE|STOP_ON_FAIL|STOP_ON_ERROR`。Suite/Case/parameter 使用原目录身份与匹配语义，空显式选择返回 4。`--json` stdout 只输出结构化最终数据，构建和进度在 stderr。

`jmake ctest clean --results|--cache|--work|--generated|--all` 在工程共锁内清理已配置测试目录。它不删除 Core 所有权索引；Core 产物应使用 `jmake clean`。

直接协议诊断保留 `session process|attach|serial`。process 模式的 `--target` 是 Core 目标引用，并以 `--role` 指定角色（默认 executable）；命令先执行完整当前构建并检查协议身份。attach 使用 `--socket`，serial 使用 `--device`/`--baud`，外部端点可用 `--build-id`。普通 API 的 executeDirectSession/process transport 仍可用于显式诊断。

退出码：0 为成功或仅 SKIP；1 为测试 FAIL；2 为构建/运行/协议/资源基础设施 ERROR；3 为选中 CTest 后的配置/参数错误；4 为未选择 Job/Case；130 为取消。Core 未找到工程、命令注册冲突等全局错误采用 Core 自身退出约定。

兼容调整（I023）：旧 Cautest b9cce34 对显式空 Case 选择返回 2，空 Job 返回 4。本包把纯 selection_error、零执行 Case 且没有其它运行/cleanup/collector 故障的结果统一为 4，便于脚本区分未选择与真实 ERROR。报告仍保留 selection_error；构建、协议、运行或清理故障继续为 2。

{% /section %}
