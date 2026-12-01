{% section id="jmake-ctest:use:reference:ctp3" title="CTP3 行协议" %}

来源适配：保留上游 Cautest b9cce34、导入提交 106f3f2 的 `docs/usage/reference/ctp3.md` 技术内容；配置/分发入口已按 jmake-ctest 0.1.0 适配，C Runtime/CTP3 语义保持。
CTP3 是 Cautest Host 与 C Target 共用的有序文本协议。当前版本为 `3.1`：Major 不同直接拒绝，Minor 由具体能力和事件格式约束。它运行在可靠、保序、不重复的字节流上；Pipe、UML Control Endpoint 和由 Board Adapter 管理恢复的串口都可以承载。

连接按 `HELLO → LIST → CASE/SUITE execution → BYE` 推进。HELLO 返回 Protocol、Build ID、Boot ID 与收发 Line 上限；Host 可以同时约束 Build ID 和 Boot ID。

LIST 流式返回从零开始的 `suiteId/caseId/paramId`，这些 ID 只在当前连接有效，持久结果使用名称。

Host 的命令以 LF 结束且不得超过 64 B。Target 响应默认不得超过 512 B；Decoder 接受 LF 或 CRLF、支持任意字节分片，并在超长行后丢弃到下一处 LF 再恢复。

字段中的反斜线、逗号、换行、回车和控制字符分别使用 `\\`、`\,`、`\n`、`\r`、`\xHH`。无效 UTF-8、转义、字段数、ID 或事件顺序都使 Session 成为 `protocol_error`。

## 完整执行命令

`AT+CASE=<executionId>,<suiteId>,<caseId>,<paramId>` 执行一个完整 Case Fixture 生命周期；`AT+SUITE=<executionId>,<suiteId>,<policy>` 在一次 Suite setup/teardown 之间执行所有实例。

Policy 为 `CONTINUE`、`STOP_ON_FAIL` 或 `STOP_ON_ERROR`。Execution ID 是连接内严格递增的非零 u32。

Target 在执行过程中按顺序发送 `EXEC-START`、Suite/Case Start、Assertion/Fault/Log、Case/Suite End 和 `EXEC-END`，最后才发送 `OK:CASE` 或 `OK:SUITE`。

Final Response 只说明命令完整结束；PASS/FAIL/SKIP/ERROR 来自事件。Fixture 在 Case 开始前失败时不会伪造 Case Start，Host 会把该 Execution 记录为基础设施或 Group 诊断。

CTP3.1 不定义 CANCEL。执行超时意味着当前连接不再可信：Host 关闭 Transport，并由 Native Process、UML Resource 或 Board Adapter 完成终止/Reset；重新连接后重新 HELLO 和 LIST，不续跑旧 Execution。

`ASSERT` 保留整数 expected/actual；`ASSERT2` 为 u64、pointer、string 和 bytes 提供带类型值。`LOG`/`LOG-TRUNC` 通过 TARGET、EXEC、SUITE、CASE Scope 关联执行，但日志不能决定测试状态。

协议的 JS Codec/Session 位于 `src/protocol/`，C Parser/Server 位于 `assets/cautest-c/protocol/ctp3.c`。两侧变更必须同时通过 C Protocol、JS Codec 和 Session 测试。



## 命令与响应字段表

以下均为一行，真实传输以 LF 结束；`+` 是数据、OK 是命令完成、ERROR 是目标错误。字段在转义解码后计数。suiteId/caseId/paramId 是当前 LIST 目录的 u32；executionId 是当前连接严格递增的非零 u32。

| Host 命令 | Target 数据/完成 |
| --- | --- |
| `AT` | `OK:AT` |
| `AT+HELLO` | `+HELLO:major,minor,buildId,bootId,rxLineMax,txLineMax`，随后 `OK:HELLO` |
| `AT+LIST` | `+LIST:START`；若干 `+CASE:suiteId,caseId,paramId,suite,case,parameter`；`+LIST:END,instanceCount`；`OK:LIST` |
| `AT+CASE=executionId,suiteId,caseId,paramId` | 完整执行事件，最后 `OK:CASE,executionId` |
| `AT+SUITE=executionId,suiteId,policy` | 完整执行事件，最后 `OK:SUITE,executionId` |
| `AT+BYE` | `OK:BYE` |

非执行命令错误为 `ERROR:command,code,message`；带执行身份的错误为 `ERROR:command,executionId,code,message`。错误不能当作正常 OK，Host 保存 targetCode 与原字段。

| 执行数据行 | 字段（不含冒号前名称） |
| --- | --- |
| EXEC-START | executionId, CASE或SUITE, suiteId, caseId, paramId；SUITE 的后两项为 0 |
| SUITE-START | executionId, suiteId |
| CASE-START | executionId, suiteId, caseId, paramId |
| ASSERT | executionId, suiteId, caseId, paramId, assertionId, status, file, line, expression, expected, actual |
| ASSERT2 | 同 ASSERT 前九项，然后 valueType, valueFlags, expected, actual |
| SKIP | executionId, suiteId, caseId, paramId, reason |
| FAULT | executionId, scope, suiteId, caseId, paramId, code, message |
| LOG / LOG-TRUNC | executionId, scope, suiteId, caseId, paramId, channel, level, message |
| CASE-END | executionId, suiteId, caseId, paramId, status |
| SUITE-END | executionId, suiteId, status |
| EXEC-END | executionId, status, passed, failed, skipped, errors |

status 为 PASS/FAIL/SKIP/ERROR。ASSERT2 的 valueType 为 u64/pointer/string/bytes；valueFlags 位 1 表示 expected null、位 2 表示 actual null，其余位拒绝。数字和 typed value 在 JSON 中保留文本，不强制转成可能丢精度的 Number。

FAULT scope 为 EXEC/SUITE/CASE，标识必须与当前上下文一致；EXEC 的目录 ID 均为 0，SUITE 的 case/param 为 0。LOG 另外支持 TARGET scope；channel 为 TARGET/STDOUT/STDERR/CONSOLE，level 为 TRACE/DEBUG/INFO/WARN/ERROR/NONE。LOG-TRUNC 只表示消息有界截断，不表示测试通过或失败。

## 一次最小会话

```text
Host: AT+HELLO
Target: +HELLO:3,1,producer-v1,boot-7,64,512
Target: OK:HELLO
Host: AT+LIST
Target: +LIST:START
Target: +CASE:0,0,0,math,add,
Target: +LIST:END,1
Target: OK:LIST
Host: AT+CASE=1,0,0,0
Target: +EXEC-START:1,CASE,0,0,0
Target: +SUITE-START:1,0
Target: +CASE-START:1,0,0,0
Target: +CASE-END:1,0,0,0,PASS
Target: +SUITE-END:1,0,PASS
Target: +EXEC-END:1,PASS,1,0,0,0
Target: OK:CASE,1
Host: AT+BYE
Target: OK:BYE
```

Host 核对 LIST END 数量、执行选择/目录身份、Start/End 顺序和 EXEC END 计数；缺 End、错 executionId、目录外 Case、错误 build/boot identity 和纯零退出程序都不可成为 PASS。参数标签为空时持久名为 suite/case，否则为 suite/case@parameter。Case include/exclude/case/parameter 选择采用独立 CASE 执行；只有 Suite 选择时按 SUITE 执行以保持一次 Suite Fixture 生命周期。

## 转义、超时与重连

`escapeField` 对反斜线、逗号、LF、CR 和其它控制字节编码；`splitEscapedFields` 拒绝未知转义或未转义控制字符。`\xHH` 使用两位大写十六进制。UTF-8 解码为严格模式；超长行丢弃到 LF 后恢复边界，当前错误 Session 仍不得继续冒充可靠执行。

connect/handshake/discovery/run/close 是不同 timeout；整次 Run 和单 Case 还各有预算。CTP3.1 没有 CANCEL，超时后应关闭连接并由进程/VM/Board owner 收束执行。Board adapter 可以复位并给新 bootId，再重新 HELLO/LIST；旧目录编号和 executionId 不跨连接延续。

Jmake 当前请求 receipt 先确认产物，producer protocolBuildId 再用于 HELLO 对照；这两道检查独立。Boot ID 来自真实 reset，不能从 ELF 路径、mtime 或文件 hash 猜出。

{% /section %}
