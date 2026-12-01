{% section id="jmake-ctest:use:reference:kernel-driver-artifacts" title="Kernel/Driver 角色、上下文与静态 Guest" %}

来源适配：上游 b9cce34 的 Kernel/Driver artifact 集成职责保留，构建来源改为公开 Core Target/Rule 与 JmakeBuildProvider。执行仍使用原 guestagent、rootfs、CTP Session 和资源清理。

## 同一 Environment 与两条路线

Kernel 源码 Job：Environment → Cautest Kernel Runtime → 生成测试 `.ko` → rootfs → 客体 Kernel CTP endpoint。Driver 源码 Job：Environment → 可选 probe/多个Driver `.ko` → 静态Guest ELF → rootfs → Guest endpoint。每个 Job 独立启动、清理 UML，共享文件不等于共享VM会话。

普通 artifact Job 只消费所声明目标/角色，构建请求成功和物理角色确认先于 rootfs/运行。普通 @jmake/linux 生产者导出 ko、symvers、abi，abi 包含实际 kernelDir/release/arch、各module的ko/vermagic/ELF machine；metadata.linux 与当前abi/选中ko/symvers互相一致才接受。需要额外符号时在生产目标显式 symbolDeps/extraSymbols 声明，消费Driver refs按加载顺序给出。

## 兼容普通 BuildProvider 的 KernelContext v2

传统普通 Provider 的 module 角色为 ko、symbols、order、kernel-context。kernel-context 是：schemaVersion=2、kind=cautest.kernel-context、真实 outputDir、arch、crossCompile、release、imagePath，以及 configState/symbolsState/imageState（各size、mtimeNs、mode）。它描述实际 `.config`、Module.symvers 和 Kernel image，不是协议 buildId，也不是默认内容hash。

构建前后重新捕获当前 Environment，必须与该上下文严格一致；`.ko` 为 x86_64 ET_REL，并且 vermagic首段匹配实际 kernel.release。普通现代 Linux角色路径仍要求完整当前Core receipt，不能拿历史ABI JSON给旧文件补成功。

Contextual Provider 传递CAUTEST_KERNEL_BUILD、CAUTEST_KERNEL_CONTEXT、CAUTEST_KERNEL_ARCH、CAUTEST_KERNEL_CROSS_COMPILE、CAUTEST_EXTRA_SYMBOLS 的派生构建上下文，不修改全局process.env；Job/profile不得以冲突值覆盖保留字段。Jmake 的目标构建选项应显式进入生产Target Profile/配置，不能把Job env当第二套隐式工程配置。

## 静态 Guest 与错误处理

Guest 角色是真正静态 x86_64 ELF可执行程序（ET_EXEC或允许的ET_DYN静态形式），拒绝PT_INTERP、DT_NEEDED、模块冒充程序、坏ELF头或缺protocolBuildId。它使用当前生产者给出的CTP ID，rootfs catalog与实际HELLO再核对一次。Module没有CTP ID不需要伪造，Guest或Kernel endpoint才有协议身份。

源码Driver Job的guest字段保留自动Registry/entry、Probe Client与静态链接；自定义Core guest生产目标须提供等价真实程序、当前角色和producer metadata。准备好的外部程序只能作为Rule输入，复制/stage后的当前受管角色再签receipt。

仅编出ko不表示Driver ABI通过。真实验收要在匹配ARCH=um客体insmod并执行设备read/ioctl等Case；错符号、ABI、Build ID、endpoint、早退/READY超时和取消都必须保留准确阶段及console/host-stderr/协议事件，清理owned进程组及后代。当前证据是Linux6.8.12 UML，不是发行Ubuntu另一ABI；MCU/真实宿主设备不由此推定通过。

本集成当前限制原生Linux x86_64的64-bit UML。真实host/SSH Driver、跨架构客体和Artifact Kernel Coverage需要各自明确实现/验收，不由源码Kernel GCOV或本次ABI Case隐含取得。

[Driver ABI场景](../scenarios/linux-driver-abi.md) · [Kernel场景](../scenarios/kernel-uml.md) · [当前receipt](../build-provider.md) · [CTP3](ctp3.md)

{% /section %}
