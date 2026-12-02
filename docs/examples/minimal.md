# 最小 Native 示例

源码位于本插件仓根的 `examples/minimal/`，不在本页所在的 docs 目录。以下示例命令在该源码目录执行；构建本插件的命令在插件仓根执行。

把 examples/minimal/jmake.js 与 examples/minimal/math_test.c 复制到新工程，使用已生成 tarball 的绝对路径作为 JMAKE_CTEST_PACKAGE，然后运行 jmake install、jmake ctest --list、jmake ctest math --json。此示例使用源码 Job；共享静态目标与 executable 角色的写法见 docs/usage/build-provider.md。
