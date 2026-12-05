{% section id="jmake-ctest:use:index" title="按任务使用 jmake-ctest" %}

从下面的任务进入即可，不必先读完整执行模型。第一次运行本机 C 测试，请先照 [README](../../README.md)创建空工程并安装模块；所有场景共用 `jmake.js` 的延迟 `ctest.jobs(factory)` 入口。

| 要完成的任务 | 阅读入口 |
| --- | --- |
| 本机编译并运行 C 单测 | [Native](scenarios/native-c.md) |
| 在匹配内核的 UML 客体运行 Kernel Case | [Kernel](scenarios/kernel-uml.md) |
| 验证 Driver 内部逻辑或设备 read/ioctl ABI | [源码单测](scenarios/linux-driver-unit.md)、[Driver ABI/Probe](scenarios/linux-driver-abi.md) |
| 在本机或 SSH Linux 运行用户态、内核态、驱动和已有程序测试 | [Linux 机器测试](scenarios/linux-machine.md) |
| 模拟 MCU 协议，或接入产品 RTOS/板卡 | [MCU 模拟](scenarios/mcu-simulated.md)、[实机接入与 E BLOCKED 范围](scenarios/mcu-real.md) |
| 用 JavaScript Case 验证进程、服务或 CLI | [System](scenarios/system-script.md) |
| 组合 Step、资源、失败收集与 cleanup | [Workflow](writing/workflow.md) |
| 拆分配置、范围、标签、环境与 Profile | [项目组织](writing/project-organization.md)、[选择规则](reference/selection.md)、[配置 API](reference/config.md)、[Native 参数](reference/native.md) |
| 列举、计划、筛选、运行或清理 | [命令与退出码](commands.md) |
| 找报告、事件、错误原因、receipt 或覆盖率 | [结果](reference/results.md)、[GCOV](reference/coverage.md)、[排障](troubleshooting.md) |

C 测试写法见[教程](writing/c-tests.md)，宏、Fixture 和参数签名见[C API](reference/c-test-api.md)。协议开发查[CTP3](reference/ctp3.md)，已有构建目标的接入查[当前构建与角色](build-provider.md)。需要理解 Job、Step 和 Case 的关系时再读[组织模型](overview.md)。

{% /section %}
