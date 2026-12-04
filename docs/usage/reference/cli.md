{% section id="jmake-ctest:use:reference:cli" title="命令参考" %}

当前完整选项与退出码见[命令](../commands.md)。只使用 `jmake ctest` 与 `jmake.js` 的 `ctest` 域；Job/Case 选择的兼容调整 I023 在命令页明确记录。

## 选择 Job

位置参数接受多个精确 Job ID 或 Glob，彼此 OR。`--scope` 和 `--env` 只能指定一次，`--tags` 可重复；不同维度之间 AND。完整默认值与迁移规则见[Job 分类与筛选](selection.md)。

```sh {% process=false %}
jmake ctest run 'unit.*' --scope regression --tags 'fast|math' --tags portable
jmake ctest plan 'driver.*' --env 'host|uml'
```

未指定 ID 时默认范围为 regression；显式 ID/Glob 不施加隐式 scope，但不绕过默认环境。默认 `selection.defaultEnvironment` 与 `--env` 使用相同的选择表达式，CLI 替换默认值；两者都可用单独的 `*` 选择全部环境。未声明环境的 Job 始终匹配。`run` 不执行 disabled Job；`--fail-fast` 在第一个失败 Job 后停止启动后续 Job。

显式筛选没有选中任何 Job 时返回 4。无筛选的空 `list` 保留成功查询空清单的行为。

## 覆盖 C Test 选择和运行参数

`run` 的下列选项只覆盖所选标准 Native、Kernel、Driver 或 MCU Job 的 C Test Run，不改变构建输入：

- `--include`、`--exclude`：Case Pattern，可重复；
- `--suite`、`--case`、`--parameter`：精确名称，可重复；
- `--step`：存在多个同名 Case 范围时指定一个 Run Step，只能与 `--case` 同用；
- `--suite-policy`：`CONTINUE`、`STOP_ON_FAIL` 或 `STOP_ON_ERROR`；
- `--case-timeout <ms>`：单个 Case 的执行超时；
- `--run-timeout <ms>`：整次 C Test Run 超时。

`--run-timeout` 不会延长 Compile、Kernel、BusyBox、Module、Firmware、Rootfs 或 Provision Step。构建 Step 超时必须设置相应 Job 配置的 `timeoutMs`。


## Direct Session

`jmake ctest session process --target tests:debug --role executable` 先取得完整当前 Core 请求及协议身份。attach 使用 --socket，serial 使用 --device/--baud；两者连接显式外部端点，可给 --build-id。普通 API executeDirectSession 支持编程式诊断，在 Jmake scope 中 process 同样要求当前确认产品。

{% /section %}
