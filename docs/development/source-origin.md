# CTest 直接复用基线

本包从只读 cautest b9cce34 导入实现基线；当前已是通过 Jmake 接入的独立插件。以下说明原始来源，不是待实施状态。按已批准要求保留 JS/TS 核心、C Runtime 与测试，已经删除/替换 Xmake 集成、独立 CLI/配置入口，统一从 jmake.js ctest 域经公开 Command/BuildProvider 接入。现有能力必须先映射后回归；不可把原测试历史视为新产品 PASS。原 LICENSE 随源码保留。
