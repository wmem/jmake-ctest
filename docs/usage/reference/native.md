{% section id="jmake-ctest:use:reference:native" title="Native Job：源码、编译和运行参数" %}

本页查询本机 C 测试的配置；第一次使用先完成[Native 教程](../scenarios/native-c.md)。`factory.native` 可接源码，也可消费已有目标。两种形式共用[公共 Job 参数](config.md)，但构建输入不同。

## 从源码创建 Job

下面是放入 `ctest.jobs(factory)` 返回数组的声明片段：

```js
factory.native({
  id: 'unit.math',
  tests: ['test/math_test.c'],
  sources: ['src/math.c'],
  headers: ['include/math.h'],
  suites: ['math'],
  build: {includeDirs: ['include'], cflags: ['-Wall'], timeoutMs: 60000},
  run: {caseTimeoutMs: 1000, runTimeoutMs: 60000}
})
```

| 字段 | 类型、默认值和作用 |
| --- | --- |
| `tests` | 必填非空路径/Glob 数组，至少匹配一个测试 C 文件 |
| `sources` | 产品源码路径/Glob 数组，默认空 |
| `headers` | 头文件路径/Glob 数组，默认空；进入依赖检查，其父目录自动追加为 Include 目录 |
| `suites` | Suite C 标识符数组；省略时由 Job ID 最后一段推导 |
| `artifactName` | 可选字符串，默认由 Job ID 生成安全名称 |
| `build` | 可选编译配置，见下表 |
| `run` | 可选的 Suite/Case 选择、策略和超时，见[公共运行参数](config.md#公共-c-test-运行参数) |
| `coverage` | 提供对象时启用 Native GCOV；tool 默认 gcov，可设收集 timeoutMs，见[覆盖率](coverage.md) |

路径以工程配置目录为基准。文件 Glob 支持 `*`、`**`、`?`、字符组、花括号及 `!` 排除，结果排序并去重；目录参数不执行 Glob。

## 编译参数和预算

| build 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `compiler` | cc | 本机 C 编译器命令 |
| `includeDirs` | 空数组 | 显式头文件搜索目录，随后追加 headers 父目录 |
| `defines` | 空映射 | C 宏的字符串、数字、布尔或 null 值 |
| `cflags/ldflags` | 空数组 | 附加编译/链接参数 |
| `workspaceSize` | 65536 字节 | C Runtime Workspace 大小 |
| `generatedDir` | 使用项目生成目录 | Registry 和入口生成位置 |
| `timeoutMs` | 使用 Step 默认预算 | 编译 Step 超时，毫秒 |
| `cache` | enabled 默认为 true | 可设 directory 和 fingerprintEnv，控制缓存位置与额外指纹环境 |

Native 源码形式未显式设置 run.caseTimeoutMs 时，生成的目标端默认使用 1000 毫秒 Case 预算；运行端协议阶段还有自己的预算。run.runTimeoutMs、Session 阶段预算和 Run Step 预算约束不同层次，不能替代 build.timeoutMs。完整 Case/Session 行为见[命令参考](cli.md)。

`nativeCTestJob(input)` 是同参数的标准源码构造器，`nativeCTestJobFactory({defaults})` 可复用默认值。withJobDefaults 采用公共字段的浅合并；需要组合现有 Workflow 时查[Workflow](../writing/workflow.md)。

## 消费已有 Jmake Target

```js
factory.native({
  id: 'unit.math',
  artifact: {target: 'math-tests:debug', role: 'executable'},
  buildTimeoutMs: 60000,
  run: {case: ['add']}
})
```

artifact 形式使用已有目标的当前构建产物，不再接收 tests/sources/build 等源码编译字段。buildTimeoutMs 约束产物构建 Step，run 控制随后的 C 会话；可使用 coverage，但生产目标必须导出对应覆盖率角色。

`factory.native` 默认绑定当前 Jmake BuildProvider；直接调用普通 `nativeArtifactJob` 时必须显式传入 provider。它只在执行阶段调用构建，list/plan 不构建。失败请求或失败 after 留下的历史 ELF 不能授权运行，详见[构建交接](../build-provider.md)。

## 编译器包装命令

`build.compiler` 可以写 `env cc` 或 `ccache gcc`；Kernel、BusyBox 和已有模块的 `CC` 查询同样保留完整命令。字符串保留引号与反斜杠形成的参数边界，例如 `env "path with spaces/cc"`；查询和真正编译都使用完整 argv，不会把 cc 丢掉。完整可执行文件路径含空格时仍可直接传入。

工具不执行 shell 展开或管道；`$CC`、命令替换等应改成显式包装脚本。外部 Kbuild/BusyBox 的实际构建仍由它们自己的 Makefile 处理 CC，包装命令须同时符合对应构建系统规则。

{% /section %}
