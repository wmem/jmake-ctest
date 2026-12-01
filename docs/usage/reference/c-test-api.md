{% section id="jmake-ctest:use:reference:c-test-api" title="C Test API" %}

来源适配：保留上游 Cautest b9cce34、导入提交 106f3f2 的 `docs/usage/reference/c-test-api.md` 技术内容；配置/分发入口已按 jmake-ctest 0.1.0 适配，C Runtime/CTP3 语义保持。
本文是 Cautest C 测试模型的开发者参考。测试作者的渐进式写法见[编写 C 测试](../writing/c-tests.md)；宏、结构体和 ABI 的最终权威定义是仓库中的 `assets/cautest-c/include/cautest/cautest.h` 与 `version.h`。

## 描述符与注册

`CAUTEST_CASE(name)` 声明普通 Case 回调。`CAUTEST_PARAM_CASE(name, type, parameter)` 声明带强类型参数的 Case；`CAUTEST_PARAM_TABLE`、`CAUTEST_PARAM_ROW` 和 `CAUTEST_PARAM_CASE_ENTRY` 共同提供参数实例。

`CAUTEST_CASE_ENTRY` 把普通 Case 放入 Suite。`CAUTEST_SUITE` 创建无 Fixture 的 Suite；`CAUTEST_SUITE_WITH_FIXTURES` 同时绑定 Suite 和 Case Fixture。

跨翻译单元使用 `CAUTEST_SUITE_DECLARE` 与 `CAUTEST_SUITE_REF`。`CAUTEST_REGISTRY` 把一个或多个 Suite 组合为 Registry。

所有名称和描述符都具有静态存储期。核心 Runtime 不依赖动态内存、链接段扫描或构造函数注册。

## Fixture 与 Workspace

`CAUTEST_FIXTURE_CALLBACK` 声明 setup/teardown 回调，签名与 Case 一致；`CAUTEST_FIXTURE(name, type, setup, teardown)` 定义所需内存大小和生命周期函数；`CAUTEST_NO_FIXTURE` 表示不分配对应 Fixture。

Runtime 从调用方提供的 `struct cautest_workspace` 分配 Suite 与 Case Fixture。

`CAUTEST_WORKSPACE` 和 `CAUTEST_WORKSPACE_INIT` 可以创建满足 C99 基本类型自然对齐的静态 Workspace。

容量不足产生 `CAUTEST_FRAMEWORK_ERROR_WORKSPACE_OVERFLOW`，属于 Framework Error。

Suite Fixture 在 Suite 开始和结束时执行一次；Case Fixture 为每个参数实例分别 setup/teardown。Fixture 失败会形成 Suite/Group 诊断，其事件边界不能伪造普通 Case 生命周期。

## 状态控制

- `CAUTEST_EXPECT_*`：记录失败，若没有其他致命状态则继续当前 Case；
- `CAUTEST_ASSERT_*`：记录失败并结束当前 Case；
- `CAUTEST_FAIL(reason)`：记录显式测试失败并结束 Case；
- `CAUTEST_SKIP(reason)`：标记当前 Case 不适用并结束 Case；
- `CAUTEST_ERROR(reason)`：标记测试环境或执行条件错误并结束 Case。

最终状态按 `PASS < SKIP < FAIL < ERROR` 合并。Suite 停止策略为 `CAUTEST_STOP_CONTINUE`、`CAUTEST_STOP_ON_FAILURE` 或 `CAUTEST_STOP_ON_ERROR`；Host 配置中的对应值是 `CONTINUE`、`STOP_ON_FAIL`、`STOP_ON_ERROR`。

## Assertion 族

每个 Assertion 族同时提供 `EXPECT` 和 `ASSERT` 形式：

- 布尔：`TRUE`、`FALSE`；
- 有符号整数：`EQ_INT`、`NE_INT`；
- 无符号整数：`EQ_UINT`、`NE_UINT`、`EQ_U32`、`NE_U32`、`EQ_U64`、`NE_U64`；
- 空指针：`NULL`、`NOT_NULL`；
- 指针：`PTR_EQ`、`PTR_NE`；
- 字符串：`STREQ`、`STRNE`；
- 内存：`MEMEQ`、`MEMNE`。

整数、指针、字符串和内存比较保留结构化 expected/actual、表达式、文件和行号。调用带副作用的表达式时仍应遵循 C 求值规则，不依赖宏对参数求值次数之外的未定义行为。

## 日志与事件

`CAUTEST_LOG_TRACE/DEBUG/INFO/WARN/ERROR(message)` 产生带 Level 的结构化日志。日志关联当前 Target、Execution、Suite 或 Case Scope，但不改变测试状态。

核心事件包括 Group Start/End、Case Start/End、Assertion、Skip、Framework Error 和 Log。Host 通过 CTP3 把这些事件持久化为统一 Result；协议顺序见 [CTP3](ctp3.md)。

## 平台注册边界

Native POSIX、自动 Kernel Test Module 和 Driver Guest Program 由相应 Job 根据配置的 `suites` 生成 Registry 与入口。测试作者不应在这些路径手写 `main()`、`module_init()` 或 Runtime 注册。

MCU/Freestanding 的 Firmware 入口和 Board 生命周期属于目标项目，通常需要显式 `CAUTEST_REGISTRY` 并把 Registry、Workspace 和 Transport 连接到 Freestanding Adapter。

Kernel 源码不能依赖 libc；Driver Guest 是 UML Userspace 程序，可使用工具链提供的 POSIX API。

底层 `cautest_run()`、分阶段 `cautest_execution_*()` 和 `cautest_suite_execution_*()` 主要供 Platform Adapter 使用。普通测试代码应优先使用声明宏和标准 Job，避免直接依赖私有执行状态。



## 完整常用宏签名

| 类别 | 签名/作用 |
| --- | --- |
| 普通/参数回调 | `CAUTEST_CASE(name)`；`CAUTEST_PARAM_CASE(name,type,parameter)`，回调可访问 cautest_ctx、suite_fixture、case_fixture 及参数 |
| 参数数据 | `CAUTEST_PARAM_TABLE(name,type,rows...)`；`CAUTEST_PARAM_ROW(label,initializer...)`；标签进入持久 Case 名 `case@label` |
| Suite 条目 | `CAUTEST_CASE_ENTRY(name)`；`CAUTEST_PARAM_CASE_ENTRY(name,table)` |
| Fixture | `CAUTEST_FIXTURE_CALLBACK(name)`；`CAUTEST_FIXTURE(name,type,setup,teardown)`；空值 `CAUTEST_NO_FIXTURE` |
| Suite | `CAUTEST_SUITE(name,entries...)`；`CAUTEST_SUITE_WITH_FIXTURES(name,suiteFixture,caseFixture,entries...)`，Fixture 参数传描述符指针 |
| 跨文件与 Registry | `CAUTEST_SUITE_DECLARE(name)`；`CAUTEST_SUITE_REF(name)`；`CAUTEST_REGISTRY(name,suiteRefs...)` |
| 静态 Workspace | `CAUTEST_WORKSPACE(name,bytes)`；`CAUTEST_WORKSPACE_INIT(name)`，capacity 为 bytes 数组长度，提供 C99 基本类型自然对齐 |
| 状态 | `CAUTEST_FAIL(reason)`、`CAUTEST_SKIP(reason)`、`CAUTEST_ERROR(reason)`；均结束当前回调 |
| 日志 | `CAUTEST_LOG_TRACE/DEBUG/INFO/WARN/ERROR(message)`，message 为字符串而非 printf 格式参数 |

每行比较宏都同时有 `CAUTEST_EXPECT_` 和 `CAUTEST_ASSERT_` 前缀：

| 后缀 | 参数（顺序固定） | 比较 |
| --- | --- | --- |
| TRUE / FALSE | expression | 真/假 |
| EQ_INT / NE_INT | expected, actual | 有符号整数相等/不等 |
| EQ_UINT / NE_UINT / EQ_U32 / NE_U32 / EQ_U64 / NE_U64 | expected, actual | 无符号整数；u64 结果以十进制文本保存避免 JS 精度丢失 |
| NULL / NOT_NULL | actual | 空/非空指针 |
| PTR_EQ / PTR_NE | expected, actual | 指针相等/不等 |
| STREQ / STRNE | expected, actual | 字符串相等/不等，null 状态单独编码 |
| MEMEQ / MEMNE | expected, actual, size | 指定字节数的内存比较；值以 bytes 文本传递 |

EXPECT 失败允许当前回调后续语句运行；ASSERT 失败结束回调，框架仍负责相应 Fixture teardown 和事件收尾。不要在异步辅助线程并发操作同一 cautest_ctx；让执行线程汇总观察并断言。

## Adapter 接口与错误边界

`struct cautest_workspace` 为 `{unsigned char *data; unsigned long capacity;}`。调用方在整个执行期间持有内存。`struct cautest_run_config.stop_policy` 选择 CONTINUE/ON_FAILURE/ON_ERROR；`struct cautest_run_result` 保存 status、framework_error、passed、failed、skipped、errors、instance_count 和 emitted_event_count。

Framework 错误枚举为 NONE、INVALID_ARGUMENT、DUPLICATE_NAME、INVALID_DEFINITION、WORKSPACE_OVERFLOW、EVENT_SINK。注册名重复、描述符无效、Workspace 不足或事件 sink 失败应保持 ERROR，不能伪造 Case PASS。

高级 Adapter 可用 cautest_registry_validate、cautest_run 与 cautest_execution_begin/finish、cautest_suite_execution_begin/is_ready/instance_count/run_instance/finish 控制阶段；private_state 是调用方静态存储的内部状态，不是可解释或可修改 ABI 字段。POSIX backend 在 Suite setup 后 fork，每个 Case 从同一 Fixture 快照执行；真实 MCU 默认同步执行，不因此获得抢占/崩溃隔离。

{% /section %}
