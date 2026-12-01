# linux-driver-unit

配置入口为本目录的 `jmake.js`，可复用声明在 `jobs.mjs`。先用 `npm run build && npm pack` 得到本包 tarball，以 `JMAKE_CTEST_PACKAGE=/absolute/path/package.tgz jmake install` 安装，再运行 `jmake ctest --list`、`jmake ctest --plan` 和选中 Job。Kernel/Driver 需要明确 KERNEL_SRC/KERNEL_OUTPUT/BUSYBOX_SRC/BUSYBOX_BINARY；MCU GD32 需要单独授权的实机，当前 E BLOCKED。

[完整接口](../../docs/usage/index.md)描述目标角色、源码构建、CTP、资源与清理。
