# 当前文档检查与历史整改记录

## 当前检查

当前用法从本仓 README 和 docs/usage/ 进入，维护任务从 docs/agent/routes.md 定位。已有 edoc 时，在本仓运行：

```sh
edoc validate
edoc
```

还可运行 `node --test test/docs.test.js`，验证当前链接和示例入口。

这些命令不连接设备或运行产品回归。构建后用已有 Playwright CLI 和 Chromium 检查表格、代码与阅读跳转；参数和返回值仍需对照公开类型、实现与实际示例，不能仅凭链接通过认定内容正确。人类可读性按 `/home/mem/.agent/edoc/` 指南检查。

本目录旧 check.py 和 protected-baseline.json 绑定先前整改的产品/证据基线，不作为当前通用检查；保留原文件，不刷新旧基线冒充新结果。五仓源码齐全时，可在 Core 仓显式运行 `uv run --no-project --no-managed-python python docs/quality/check.py --workspace` 检查当前链接、示例语法和跨仓路由。独立插件的文档构建不要求 Core 源码存在。

## 历史整改记录

以下保留先前整改的版本、数据和验收范围，不能当作当前检查结果。


本批仅修改 README、AGENTS、docs 与文档检查，不改变产品行为或原证据。基线为 `1de6a2b6ee4577555934149190bfb863246461cb`；四包各在独立 `docs/quality` 分支提交，未更新封存发行件。

### 组织核对

- README 统一为定位、快速配置、可执行命令、API/限制、排障、测试；安装来源取已取得 tgz 的真实绝对路径，没有假 Git URL。
- 首次用户从 README 进入任务页；已知维护任务从 AGENTS 直接进入 routes，按 doc→src→准确 tests 定位。
- 需要精确查询的字段留在参考页，流程和条件就近解释；主工程通过稳定 projectId 组合手册，包内跨工程位置用代码路径，避免独立 HTML 出现缺内容的跳转按钮。
- 当前用法与历史明确分开，模型/PTY、编译、UML 和实机证明范围分别保留。

CTest 任务入口由 7,133 字节收至 1,758 字节，组织模型由 8,310 字节收至 2,785 字节；选择的精确 AND/OR、默认环境和资源规则单独归入 reference/selection.md，未删技术条件。C API、CTP3、GCOV、结果、失败/资源规则继续留在精确参考。来源前缀从现行使用页移走，历史 changelog 单独隔离；I023 仍明确旧 Cautest 空 Case 2→当前纯空选择4，真实 ERROR 仍2。MCU 实机样本在正文入口标 E BLOCKED。

实际空消费工程任务见 reader/commands.json、environment.json、assertions.json 与 results/：全新 prefix/cache，封存 Core+CTest tgz，install/list/plan/run 均0，查询后无 build 输出，Native CTP 1 Case PASS，本次 receipt 与 HELLO identity 匹配，JSON/JUnit/HTML 都生成。复现脚本 reader-task.py 不修改源码或发行。

### 本次实际检查

README 从 1,525 字节调整为 4,010 字节。当前检查覆盖 31 个入口/使用/路由页、139 个本仓文档链接、59 个真实源码/测试路径，全部通过。检查同时重新计算 132 个已跟踪产品文件及 1030 个原 evidence 文件的路径/内容聚合 SHA256，与整改前一致。`protected-baseline.json` 与 `check-result.json` 保留具体值。

`commands.json` 记录本次实际命令与退出码，所有命令 exit 0。edoc validate 为 valid:true，明确发布 34 个文档文件；outline/build 均成功，实际生成 `docs/preview/index.html`。这份新版 HTML 没有覆盖旧 evidence 或 release HTML；历史 development/IR 不纳入当前手册自动发现，未声称其整套历史锚点已通过 edoc。

本任务没有运行 npm test、产品 build 或 release 全库。文档组织核对与技术事实核对分别进行；链接/构建成功不能单独代表文章质量。

另有既存文档检查 `node --test test/docs.test.js`：5/5 PASS，日志为 docs-test.log；没有重跑完整223项产品回归。
