# linux-driver-unit

源码位于本插件仓根的 `examples/linux-driver-unit/`，不在本页所在的 docs 目录。以下示例命令在该源码目录执行；构建本插件的命令在插件仓根执行。

配置入口为 `examples/linux-driver-unit/jmake.js`，可复用声明在同一源码目录的 `jobs.mjs`。先用 `npm run build && npm pack` 得到本包 tarball，以 `JMAKE_CTEST_PACKAGE=/absolute/path/package.tgz jmake install` 安装，再运行 `jmake ctest --list`、`jmake ctest --plan` 和选中 Job。Kernel/Driver 需要明确 KERNEL_SRC/KERNEL_OUTPUT/BUSYBOX_SRC/BUSYBOX_BINARY；MCU GD32 需要单独授权的实机，当前 E BLOCKED。

[完整接口](../usage/index.md)描述目标角色、源码构建、CTP、资源与清理。
