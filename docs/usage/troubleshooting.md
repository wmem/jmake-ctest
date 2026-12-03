{% section id="jmake-ctest:use:troubleshooting" title="按阶段定位故障" %}

先看 summary.json，再按 failures.jsonl 的 detailRef 读 Step/Case/cleanup；原日志和 receipt 列在 artifacts。JSON stdout 是索引，实时输出在 stderr。

| 阶段/症状 | 检查与处理 |
| --- | --- |
| 无法加载模块/未安装 | jmake.js 保持 install 普通静态导出；先 jmake install，模块 API 由 jobs(factory)/await use 取得，根 Node 无需偶然找到插件 |
| Job/Case 空选择 | ID/Glob、scope、tags、environment 与 Suite/Case/parameter 分开；纯空选 4，真实错误 2，见 I023 |
| Pattern 缺输入 | Pattern 相对工程根；必填正向模式不得空匹配，生成文件应由生产 Rule/resolve 明确声明 |
| 构建或 after 失败，旧 ELF 仍存在 | 读当前 BuildResult/首因；无当前 request+实例生命周期成功不运行，重新发起完整成功请求 |
| HELLO build/boot ID 不匹配 | protocolBuildId 必须由实际生产者提供；检查重置后的 bootId，重新连接不得复用旧目录身份 |
| CTP 行/顺序/计数错误 | 按完整协议表检查转义、长度、executionId、Start/End、EXEC-END；进程退出0不能代替握手 |
| Native crash/hang | 保留 ERROR、进程日志及后续 Case；分开设置 caseTimeout/runTimeout/stepTimeout |
| Kernel/BusyBox 构建超时 | --run-timeout 不延长构建；使用 kernel/busybox/module 独立 timeout，并准备工具、静态链接、cpio/ptrace |
| preparedOutput 缺配置或符号 | 选择真实 O= 树与 kernel.release；准备 modules/symvers、UML/GCOV 支持；prepared 输入与 configFragments 不同时使用 |
| 模块符号/ABI 错误 | 匹配 ARCH/release/config/symbols；Core @jmake/linux 显式 symbolDeps；不把宿主 .ko 当 UML 客体模块 |
| UML 早退/无 READY | 同时读 host-stderr 与 console；核对宿主加载器和 TMPDIR 可执行权限、rootfs/initrd、rdinit；重试前确认 owned 进程组已关闭 |
| GCOV 缺 note/data/tool | 当前生产角色应包含真实 note，使用匹配 GCC 的 gcov；读本轮 raw，不拿上轮 gcda；详见覆盖率页 |
| Device/Board 资源忙 | 同一物理资源保持稳定 resourceId，确认 owned/borrowed 与 cleanup；不要手删 flock 锁文件来绕过活跃 owner |
| 清理错误掩盖主失败 | errors 和 cleanup 同时保存；外部 adapter 处理晚到句柄/取消，尽早 defer；borrowed 不由框架关闭 |

真实 MCU 编程、读回和串口验收在本轮为 E BLOCKED；Host 模型/ARM 编译不产生实机通过结论。完整接入职责见 MCU/RTOS 场景。

{% /section %}
