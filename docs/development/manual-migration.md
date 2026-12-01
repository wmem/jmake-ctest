# 用户手册保留与入口适配

来源为导入提交 106f3f2（只读上游 b9cce34）的完整 docs/usage。历史原文仍在 development/history/usage-cautest-baseline，产品源码冻结在 3f1ce46；本批只适配文档、文档检查及证据。

| 上游目录/文章 | 当前入口与保留内容 | 适配 |
| --- | --- | --- |
| overview | usage/overview.md | 保留 Job/Workflow/Suite/Case、集合/环境选择模型；根改 ctest 域 |
| installation、quickstart | README、usage/index.md、build-provider.md | 原独立CLI/npx/Xmake安装语法退役；完整 Git/tarball 私有安装、最小 C/当前角色示例替代 |
| writing/c-tests | usage/writing/c-tests.md、reference/c-test-api.md | 原157行 C教程保留；扩充完整宏签名/比较参数、静态Workspace/Adapter结果字段 |
| writing/workflow | usage/writing/workflow.md | 原阶段、Fragment/组合、状态/结果/资源/cleanup、Run Collector保留，改延迟 factory 完整例 |
| writing/project-organization | 同名当前页 | 多文件、Pattern、Factory、Namespace、浅默认、Profile/集合规则保留 |
| reference/c-test-api | 同名当前页 | 保留原C语义和断言族，加入用户不读头文件即可查的签名表 |
| reference/ctp3 | 同名当前页 | 保留3.1线协议；增加完整命令/响应/执行字段、ASSERT2 flags、会话例和超时恢复 |
| reference/results | 同名当前页 | 保留目录、终端、JSON/JUnit/HTML、说明/源码映射；增加Run/Job/Step/Case/事件/receipt字段表 |
| reference/config、cli、sources | 当前同名页及 commands.md | 保留API/接口与精确选择/超时规则；路径改公开插件/当前声明；I023明确旧2→新4兼容变化 |
| reference/changelog | 当前版本页；完整上游记录隔离至 development/history/upstream-changelog-import.md | 明确为上游Cautest版本，不混同独立jmake-ctest 0.1.0/当前实机证据 |
| GCOV 散在场景/原集成页 | usage/reference/coverage.md | 汇总实际note/data配对、逐Run raw隔离、同名源、失败收集、Kernel支持和边界 |
| scenarios/native/kernel/driver-unit/driver-abi/mcu-model/system | 当前同名场景 | 完整原场景说明保留，配置块直接使用已实际运行当前examples/jmake.js和jobs.mjs |
| scenarios/mcu-real | 当前同名页 | 保留MCU/RTOS/收发/静态内存/BootID/Board职责；历史验收不冒充当前，当前E BLOCKED |
| integration/xmake | 当前build-provider/API/命令章节 | 旧Lua/Addon/Manifest语法为批准移除接口，普通API、当前完整请求/角色、资源职责继续保留 |
| integration/kernel-driver | 当前Kernel/Driver场景、build-provider、reference/kernel-driver-artifacts.md | 产物角色、ABI/KernelContext、符号依赖、Guest静态ELF、实际UML与清理边界适配 |
| integration/mcu-spi-simulation | 当前MCU场景、coverage/构建参考、evidence/jmake/parity | 保留Host行为模拟与真实ARM编译的不同证明范围；当前SPI故障恢复/资源验收有实际测试 |
| troubleshooting | 当前排障表 | 按本次request、构建/协议/客体/GCOV/资源阶段排查，原错误类不弱化 |

edoc 发布选择当前 usage、迁移和本表；旧 development/history、旧计划/IR图/验收文档在 Git 中明确保留为历史，不进入当前手册的自动扫描。其旧工具跨工程链接不用于当前文档验证。当前 edoc projectId/title 为 jmake-ctest。原手册恢复验收仍保存在 evidence/jmake/manual/；后续质量整改只写 docs/quality/，新版 HTML 在 docs/preview/。
