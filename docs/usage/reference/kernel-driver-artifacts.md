{% section id="jmake-ctest:use:reference:kernel-driver-artifacts" title="Kernel/Driver 角色、上下文与静态 Guest" %}


## 同一 Environment 与两条路线

Kernel 源码 Job：Environment → jmake-ctest Kernel Runtime → 生成测试 `.ko` → rootfs → 客体 Kernel CTP endpoint。Driver 源码 Job：Environment → 可选 probe/多个Driver `.ko` → 静态Guest ELF → rootfs → Guest endpoint。每个 Job 独立启动、清理 UML，共享文件不等于共享VM会话。

普通 artifact Job 只消费所声明目标/角色，构建请求成功和物理角色确认先于 rootfs/运行。普通 @jmake/linux 生产者导出 ko、symvers、abi，abi 包含实际 kernelDir/release/arch、各module的ko/vermagic/ELF machine；metadata.linux 与当前abi/选中ko/symvers互相一致才接受。目标自己的依赖通过 symbolDeps/extraSymbols 声明。源码 Job 的 extraModules 另外把先前模块的符号表通过请求参数传给后续目标；消费 Driver refs 和 extraModules 都按加载顺序给出。

## 兼容普通 BuildProvider 的 KernelContext v2

传统普通 Provider 的 module 角色为 ko、symbols、order、kernel-context。kernel-context 是：schemaVersion=2、kind=cautest.kernel-context、真实 outputDir、arch、crossCompile、release、imagePath，以及 configState/symbolsState/imageState（各size、mtimeNs、mode）。它描述实际 `.config`、Module.symvers 和 Kernel image，不是协议 buildId，也不是默认内容hash。

构建前后重新捕获当前 Environment，必须与该上下文严格一致；`.ko` 为 x86_64 ET_REL，并且 vermagic首段匹配实际 kernel.release。普通现代 Linux角色路径仍要求完整当前Core receipt，不能拿历史ABI JSON给旧文件补成功。

源码 Kernel 的 extraModules 目标引用通过 BuildOptions.parameters.linux 传递内核配置和 Runtime 符号表；先前额外模块的符号表通过 extraSymbolsByTarget 只传给当前根目标，避免 symbolDeps 形成反向文件依赖。同一个源码 Job 还统一传入稳定的 variant，让直接目标和递归 symbolDeps 使用独立构建目录，不同 Job 的模块产物分别维护。由 Core 内置 Linux 模块读取，Core 不依赖测试插件。artifact Job 继续要求生产目标显式配置匹配的内核。

兼容自定义 BuildProvider 的 Contextual Provider 另外传递 CAUTEST_KERNEL_BUILD、CAUTEST_KERNEL_CONTEXT、CAUTEST_KERNEL_ARCH、CAUTEST_KERNEL_CROSS_COMPILE、CAUTEST_EXTRA_SYMBOLS 的派生构建上下文，不修改全局process.env；Job/profile不得以冲突值覆盖保留字段。Jmake 的目标构建选项应显式进入生产Target Profile/配置，不能把Job env当第二套隐式工程配置。

## 静态 Guest 与错误处理

Guest 角色是真正静态 x86_64 ELF可执行程序（ET_EXEC或允许的ET_DYN静态形式），拒绝PT_INTERP、DT_NEEDED、模块冒充程序、坏ELF头或缺protocolBuildId。它使用当前生产者给出的CTP ID，rootfs catalog与实际HELLO再核对一次。Module没有CTP ID不需要伪造，Guest或Kernel endpoint才有协议身份。

源码 Driver Job 的 drivers 支持 Target/Makefile 及混用，guest 字段保留自动 Registry/entry、Probe Client 与静态链接；Target 目标按 Job 独立构建，Probe 可选且符号表自动传入，不额外要求 Kernel CTest Runtime。自定义Core guest生产目标须提供等价真实程序、当前角色和producer metadata。准备好的外部程序只能作为Rule输入，复制/stage后的当前受管角色再签receipt。

仅编出ko不表示Driver ABI通过。真实验收要在匹配ARCH=um客体insmod并执行设备read/ioctl等Case；错符号、ABI、Build ID、endpoint、早退/READY超时和取消都必须保留准确阶段及console/host-stderr/协议事件，清理owned进程组及后代。当前证据是Linux6.8.12 UML，不是发行Ubuntu另一ABI；MCU/真实宿主设备不由此推定通过。

本页描述的 UML artifact 集成仍限制原生 Linux x86_64 的 64-bit UML；跨架构客体和 Artifact Kernel Coverage 不由现有 ABI Case 隐含取得。Linux 本机/SSH 使用独立的 linuxKernel、linuxProcess 入口，支持可选模块和普通程序，详见 [Linux 机器测试](../scenarios/linux-machine.md)。

[Driver ABI场景](../scenarios/linux-driver-abi.md) · [Kernel场景](../scenarios/kernel-uml.md) · [当前receipt](../build-provider.md) · [CTP3](ctp3.md)

{% /section %}
