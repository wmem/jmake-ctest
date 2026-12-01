# 最小 Native 示例

把 jmake.js 与 math_test.c 复制到新工程，使用已生成 tarball 的绝对路径作为 JMAKE_CTEST_PACKAGE，然后运行 jmake install、jmake ctest --list、jmake ctest math --json。此示例使用源码 Job；共享静态目标与 executable 角色的写法见 docs/usage/build-provider.md。
