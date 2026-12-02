{% section id="jmake-ctest:use:reference:changelog" title="版本与兼容范围" %}

jmake-ctest 独立版本为 0.2.0，保持 C API 2.2、CTP 3.1、Kernel ABI 3.0、Probe ABI 1.0。机器可读版本见包内 `versions.json`。

## 0.2.0 — 2026-12-02

本版本不兼容地重构 Job 分类：移除 level、collections、testEnvironment，采用 scope、tags、environment；Kernel/Driver 的 UML 对象改为 kernelEnvironment。默认执行范围与环境保护有不兼容变化，原行为、新行为和操作影响见[迁移表](selection.md#jmake-ctest:use:reference:selection)。Config/Result/CLI Schema 分别为 3/2/2，C API、CTP、Kernel/Probe ABI 保持。

当前构建入口是 Jmake 的完整请求与角色确认；旧 Xmake adapter、独立 CLI 和 cautest.config 不是本包入口。真实 CTP 目录后的纯显式空 Case 选择从旧 2 调整为 4，真正运行/协议/清理 ERROR 仍为 2。0.1.1曾将无标准 C Test Run Step 的 System 预检拒绝恢复为旧2；0.1.2按用户最新明确选择MCU009，仅接受显式 `--case` 的拒绝返回4，其它无Case覆盖仍为2。selection_error与文案、已批准真实CTP空选择4均保留，详见[命令兼容说明](../commands.md)。

上游历史版本和逐项变更完整隔离在源码仓库的 `docs/development/history/upstream-changelog-import.md`，原始导入在 `docs/development/history/usage-cautest-baseline/reference/changelog.md`。它们记录来源事实，不作为当前配置或真实设备通过证明；本页不将历史验收重新计入当前结果。

{% /section %}
