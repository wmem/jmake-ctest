# Jmake CTest capability and test migration map

This is an implementation map, not a PASS report. Baseline import commit is `106f3f2`, copied from read-only cautest `b9cce34`. Original C/JS/TS runtime, protocol and tests remain the implementation basis. The inventory JSON records every original tracked test/fixture file with its original Git blob, migration reason and test declaration titles/line numbers. It contains 93 files and 240 explicit test declarations; table-driven cases may expand beyond this declaration count.

## Capability boundaries

| Original implementation | Preserved behavior | Jmake interface and verification |
| --- | --- | --- |
| `config/define`, namespace, factory/defaults, schema | Job identity, strict fields, level/tags/collections/environment, profile env/reporters, duplicate/origin errors, factory composition | `jmake.js` named `ctest` plain object, delayed `jobs(factory)`; normalize through original testConfig. List/plan construct descriptors only. |
| `workflow/*`, collectors | Phase order, fragments, result policy, fail-fast, timeout/abort, always/on-failure steps, reverse cleanup, primary and cleanup errors | Original workflow engine retained. Jmake command passes parent signal; same executable Steps and events, not a replacement generic spawn runner. |
| `jobs/native`, `build/incremental`, assets POSIX | Source/test registry and entry generation, GCC cache/depfiles, CTP3 FD3/FD4, Suite/Case/parameter/fixture execution, isolated case timeout, source/assertion locations | Artifact jobs use current-request JmakeBuildProvider. Source-building jobs retain the compiler algorithm and register actual outputs in a complete transient Core request before original nativeRuntimeStep. Actual CT1 C/coverage tests. |
| `jobs/native-coverage`, result test-info | GCOV note/data pairing, flat/prefixed raw layouts, source mapping and purpose/expected documentation | Retain collectors and current produced note roles; real `.gcno/.gcda/.gcov` checks and mixed reports. |
| `jobs/kernel`, `kernel/module-build` | Kernel source/config fragments, exact O= configuration, native incremental kernel/modules, isolated module cache, registry generation, runtime symbol dependency, extra modules, GCOV | Preserve algorithms; prepared output option reads the existing UML tree. Generated module/runtime outputs get complete Core transient requests, then existing UML endpoint runtime. CT2 true guest boot/insmod/CTP/cleanup/retry. |
| `jobs/driver`, kernel artifact context | Multiple driver dependency symbols, optional probe ABI, static guest CTP executable, real device ABI case, context/ELF/vermagic validation | Preserve build/runtime branches and module order. Current Jmake target roles or source-building transient requests, never a host executable substituted for `.ko`. CT3 actual guest driver + userspace ABI and bad dependency/endpoint failures. |
| `uml/*` | Kernel/BusyBox and guest-agent build, rootfs overlays, endpoint catalog, boot readiness, hostfs GCOV, control/transport framing, boot/build identity, failure evidence, shutdown and process ownership | Reuse existing builders and actor lifecycle. Prepared kernel/static BusyBox inputs can avoid redundant full builds. No native process is claimed as a simulated Kernel/Driver PASS. |
| `jobs/mcu`, simulated board, physical-resource lock | Existing/command/host-simulated firmware descriptors, flash/reset/boot ID, serial options, reconnect and timeout recovery, borrowed vs owned board, late-handle cleanup, exclusivity | Current target artifacts require strict provider receipt. Source/command builders retain semantics with full Core request publication. Simulation is explicitly labeled; real MCU programming/transport stays E BLOCKED without device authorization. |
| `jobs/system`, script-test, steps/system | Script API/cases/fixtures, external JSON/JUnit result import, process start/attach/readiness, stdout/stderr/log collection, resource waits, timeout and reverse cleanup | Existing factories/Steps exported; `factory.system` routes to the original script or composed Workflow. CT5 multi-step pass/fail/abort/cleanup remains. |
| `protocol/*`, assets CTP3 | HELLO protocol/build/boot identity, catalog and suite/case/param/execution IDs, command/event framing, error/end validation, reconnect and timeout classification | Wire protocol and paired C runtime preserved. Existing protocol/session/MCU model tests remain; wrong identity must never pass because a process exited zero. |
| `result/*`, reporters, progress | Run/job/step/case identity, empty/startup/interruption failures, JSON/JUnit/HTML/console counts and links, raw logs/artifacts, heartbeat/terminal updates | Same result model/reporters retained behind `jmake ctest`; output directories remain project-local and reports reference the new receipts. |
| cache/fingerprint and cache locks | Existing business cache keys, context snapshots, version identities and manifest validation | Retain their business meaning. They are not introduced as Core default file-content invalidation. Complete Core request + file edges determine current execution permission. |
| artifacts/index and XmakeBuildProvider | Role selection, context and protocol checks, source/GCOV metadata, run-scoped sharing, collision and late/cancel behavior | Replace Xmake adapter with JmakeBuildProvider; bind receipt to actual returned request/instance/file edge, not historical JSON. No child Jmake CLI or private Core import. |
| standalone CLI/load/install/archive/Xmake addon | Generic selection, planning, doctor, clean, direct CTP session, reporting and package asset discovery | Preserve command capabilities under `commands.ctest`, configKey `ctest`, and ordinary API. Remove executable old standalone/config/Xmake routing. Pure helpers may remain internal for reusable API functionality. Old delivery-specific assertions are ported, not counted as runtime loss. |

## Frozen provider seam proposal

`new JmakeBuildProvider(context)` implements the existing `BuildProvider.build(ref, stepContext)` contract. Artifact references accept a target/profile and role (legacy `output` remains an alias while old test coverage is ported). A target:profile shorthand and an explicit profile must agree. Each run owns its provider sharing/cancellation scope.

Inside the public project lock, the provider calls the same passed Context's `build` and requires all of:

1. A nonempty current request ID, matching project/build roots, and overall success.
2. The requested resolved target/profile instance has both files and lifecycle success.
3. The selected role is in that current instance's artifact map, covered by a successful current reachable edge, and names an accessible regular file.
4. Context/source/protocol metadata comes from that producer (or a declared, current successful metadata role). Protocol build ID is not derived from a path, output hash or request ID.
5. Only then does the provider write a receipt carrying request ID, instance/profile, role/path/size and protocol context. Failed requests, independent successful branches of failed requests, after failures and cancelled requests do not sign. No-op current success may sign.

Generic custom BuildProvider API and its validation remain available, but the Jmake command's default factories always bind the passed Context provider. They cannot switch to the deleted Xmake child-CLI bridge. Build-time environment differences must be represented by explicit target profiles/configuration; the adapter does not mutate global process.env to drive a second configuration.

## Source-building seam and public API dependency

`ctx.managed` is not a full build request and cannot sign the required request/lifecycle receipt. Existing Native/Kernel/Driver/MCU source-building functionality therefore needs a complete Core request, not only a managed cache write.

The proposed public Core seam is:

```ts
ctx.buildTransient(
  targets: Record<string, TargetSpec>,
  refs?: Ref[],
  options?: BuildOptions
): Promise<BuildResult>
```

Main owns this signature and implementation. It must execute the ordinary Project/Target lifecycle and graph under the common lock, include existing-target reference/duplicate checks, avoid re-running default, and retain Hook/Installer recursion restrictions. Calls occur explicitly in build Steps; no implicit Hook registration is added. Each old build Step can own a transient Target and actual output/metadata roles, keeping phase-specific errors and original cleanup. Existing source-generation, compilation, Kbuild and rootfs algorithms are reused inside their explicit Rule actions; current Core results gate the original Runtime. A prepared external kernel/BusyBox is an input, not falsely signed as freshly built.

Main approved and implemented this public seam in Core `de28874`. The plugin now executes original built-in build Step executors in its own worker, publishes actual outputs/metadata/logs as transient Target Rule roles, and merges state only after the complete BuildResult succeeds. Static artifact jobs retain ctx.build. No managed result signs a receipt. Core `e64d0bf` also supplies repeatable options, structured CommandResult exit codes and configuration errorExitCode. Neither change alters DTC's no-lifecycle managed generation.

## Per-baseline-file disposition

`pending` means no current Jmake evidence yet. Files are not deleted merely because their old name contains xmake. Ported adapter assertions must retain a trace to the old file/test declaration in `jmake-test-inventory.json`.

| Baseline file | Declarations | Disposition | Reason | Status |
| --- | ---: | --- | --- | --- |
| test/archive.test.js | 2 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/artifact.test.js | 5 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/build-incremental.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/c-runtime/freestanding_smoke.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/kernel_abi_smoke.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/kernel_selection_model.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/mcu_freestanding_model.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/probe_model_test.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/test_cautest.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/test_ctp3.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/c-runtime/test_mcu.c | 0 | retain-c-runtime | Keep C ABI/CTP3/freestanding/probe/MCU model assertions and compile-run them against bundled original C runtime. | pending |
| test/cache-concurrency.test.js | 3 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/cache.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/cli.test.js | 16 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/config.test.js | 4 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/docs.test.js | 5 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/driver.test.js | 5 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/factory.test.js | 7 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/fixtures/kernel/fake-make.sh | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/kernel/smoke_test.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/mcu/firmware.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/mcu/firmware_cases.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/mcu/profile_env.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/native/native_cases.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/native/smoke_test.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/native/suite_setup_error.c | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/steps/external-json.js | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/steps/external-junit.js | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/steps/server.js | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/fixtures/system/api.test.mjs | 0 | retain-fixture | Keep original fixture inputs for equivalent parameter, timeout, protocol, runtime and failure assertions. | pending |
| test/generic-job.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/git-install.test.js | 1 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/glob.test.js | 2 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/install.test.js | 2 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/integration-entry.test.js | 3 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/integration/uml-configs.mjs | 0 | adapt-integration | Keep actual UML Kernel/Driver/ABI/rootfs/protocol/failure/recovery scenarios; run through jmake ctest and the prepared 6.8.12 UML/BusyBox environment. Actual Kernel Case/driver ABI, wrong identity/endpoint, MODPOST failure, Case failure and retry execute via installed plugin and full Core transient requests; old standalone integration launcher is replaced. | passed-ported-real-uml |
| test/integration/uml-driver-smoke.mjs | 0 | adapt-integration | Keep actual UML Kernel/Driver/ABI/rootfs/protocol/failure/recovery scenarios; run through jmake ctest and the prepared 6.8.12 UML/BusyBox environment. Actual Kernel Case/driver ABI, wrong identity/endpoint, MODPOST failure, Case failure and retry execute via installed plugin and full Core transient requests; old standalone integration launcher is replaced. | passed-ported-real-uml |
| test/integration/uml-smoke.mjs | 0 | adapt-integration | Keep actual UML Kernel/Driver/ABI/rootfs/protocol/failure/recovery scenarios; run through jmake ctest and the prepared 6.8.12 UML/BusyBox environment. Actual Kernel Case/driver ABI, wrong identity/endpoint, MODPOST failure, Case failure and retry execute via installed plugin and full Core transient requests; old standalone integration launcher is replaced. | passed-ported-real-uml |
| test/integration/uml-support.mjs | 0 | adapt-integration | Keep actual UML Kernel/Driver/ABI/rootfs/protocol/failure/recovery scenarios; run through jmake ctest and the prepared 6.8.12 UML/BusyBox environment. Actual Kernel Case/driver ABI, wrong identity/endpoint, MODPOST failure, Case failure and retry execute via installed plugin and full Core transient requests; old standalone integration launcher is replaced. | passed-ported-real-uml |
| test/integration/xmake-uml-matrix.mjs | 0 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/integration/xmake-uml-parity.mjs | 0 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/integration/xmake-uml-smoke.mjs | 0 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/interrupt.test.js | 1 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/kernel-artifact.test.js | 5 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/kernel-build.test.js | 1 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/kernel-module.test.js | 1 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/kernel.test.js | 2 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/mcu-failure-matrix.test.js | 1 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | pending |
| test/mcu.test.js | 9 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/native.test.js | 7 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/npm.test.js | 2 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/process.test.js | 2 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/progress.test.js | 10 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/protocol.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/provider-snapshot.test.js | 2 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/reporters.test.js | 3 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/repository-entry.test.js | 4 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/resource-lock.test.js | 3 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/run-collector.test.js | 5 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/schema.test.js | 1 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/script-test.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/selection.test.js | 6 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/session.test.js | 7 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/system-steps.test.js | 5 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/system.test.js | 3 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/test-info.test.js | 3 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/test-matrix.test.js | 5 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/types/config.mts | 0 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/uml-cache.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/uml-deps.test.js | 2 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/uml-lifecycle.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/uml.test.js | 4 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/version.test.js | 1 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
| test/workflow.test.js | 8 | retain-runtime | Keep unchanged behavior and migrate only package/config import sites if needed. | passed-retained |
| test/xmake-adapter.test.js | 8 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-board-lifecycle.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-build-matrix.test.js | 4 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-concurrency.test.js | 4 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-config.test.js | 8 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-coverage.test.js | 4 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-delivery.test.js | 2 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-embedded-build.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-kbuild.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-kernel-components.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-kernel.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-manifest.test.js | 7 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-mcu-runtime.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-mcu.test.js | 2 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-native-addon.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-poc.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-robustness.test.js | 5 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xmake-spi-simulated.test.js | 1 | port-provider | Retain each provider/ownership/ABI/coverage/resource/cancellation assertion; replace Xmake manifest/child-CLI fixtures with public Jmake Context/provider fixtures. | pending |
| test/xspm-install.test.js | 1 | adapt-entry | Replace standalone CLI/config/install/package routing with jmake ctest command, top-level ctest domain and private-module installation; preserve underlying selection, diagnostics and report assertions. | pending |
