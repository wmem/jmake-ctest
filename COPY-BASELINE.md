# CTest 直接复用基线

这是从只读 cautest b9cce34 导入的实现基线，不是已发布的 Jmake 插件。按已批准要求保留 JS/TS 核心、C Runtime 与测试，后续删除/替换 Xmake 集成、独立 CLI/配置入口，统一从 jmake.js ctest 域经公开 Command/BuildProvider 接入。现有能力必须先映射后回归；不可把原测试历史视为新产品 PASS。原 LICENSE 随源码保留。
