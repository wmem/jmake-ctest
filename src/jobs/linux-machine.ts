import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyFile, mkdir, readFile, chmod } from 'node:fs/promises';
import type { LinuxMachineEnvironmentInput, LinuxKernelCTestJobInput, LinuxProcessCTestJobInput, TestJob, StepExecutionContext, KernelModuleInput, WorkflowStep } from '../config/schema/index.js';
import type { ArtifactRef } from '../artifacts/index.js';
import { artifactBuildStep, resolveArtifact, validateArtifactRef } from '../artifacts/index.js';
import { machineEnvironmentValue, machineConfigError, machineKernelContext, type MachineKernelContext } from '../linux-machine/environment.js';
import { linuxMachineSteps, probeMachine, validateMachineModule } from '../linux-machine/runtime.js';
import { effectiveWorkflowCTestRun } from '../protocol/workflow-session.js';
import { generatedModule, kernelRuntimeBuildStep } from './kernel.js';
import { buildGuestProgram, buildDriverGuestCTest } from '../uml/runtime.js';
import { buildIsolatedKernelModule, type KernelModuleArtifact } from '../kernel/module-build.js';
import { extraModuleName } from '../kernel/target-module.js';
import { testJob, jobCommon } from '../config/define.js';
import { markBuiltin } from '../jmake/descriptors.js';
import { stepExecutor } from '../workflow/step.js';
import { defineStep } from '../workflow/step.js';
import { JmakeBuildProvider, normalizeArtifact, receiptFor } from '../jmake/provider.js';
import { jmakeScope, isCurrentReceipt } from '../jmake/scope.js';
import { CautestError } from '../model/error.js';
const kit = fileURLToPath(new URL('../../assets/cautest-c', import.meta.url));
const safe = (id: string) => id.replace(/[^A-Za-z0-9_]/g, '_');
function validateInput(input: LinuxProcessCTestJobInput | LinuxKernelCTestJobInput, kernel: boolean): void {
    const common = ['id', 'scope', 'description', 'tags', 'environment', 'enabled', 'timeoutMs', 'env', 'policy', 'prepareThrough', 'machine', 'tests', 'sources', 'headers', 'suites', 'run', 'load'];
    const allowed = new Set([...common, ...(kernel ? ['module', 'extraModules'] : ['build', 'artifact', 'program', 'modules', 'probe', 'args', 'result'])]);
    for (const key of Object.keys(input))
        if (!allowed.has(key))
            machineConfigError('未知 Linux Job 参数: ' + key);
    if (input.env)
        for (const [key, value] of Object.entries(input.env))
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string' || value.includes('\0'))
                machineConfigError('env 必须为有效的无 NUL 环境变量');
    if (input.load) {
        for (const key of Object.keys(input.load))
            if (!['parameters', 'readyPaths'].includes(key))
                machineConfigError('未知 load 参数: ' + key);
        if (input.load.readyPaths && (!Array.isArray(input.load.readyPaths) || input.load.readyPaths.some(file => typeof file !== 'string' || !path.posix.isAbsolute(file) || /[\0\r\n]/.test(file))))
            machineConfigError('readyPaths 必须为目标机绝对路径数组');
        for (const [name, args] of Object.entries(input.load.parameters ?? {}))
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !Array.isArray(args) || args.length > 31 || args.some(arg => typeof arg !== 'string' || !arg || arg.includes('\0')))
                machineConfigError('load.parameters 必须为模块名称到参数数组的映射');
    }
    if (input.run)
        for (const key of ['caseTimeoutMs', 'runTimeoutMs', 'stepTimeoutMs'] as const)
            if (input.run[key] !== undefined && (!Number.isSafeInteger(input.run[key]) || input.run[key]! <= 0))
                machineConfigError('run.' + key + ' 必须为正安全整数');
}
function publishModule(context: StepExecutionContext, artifact: KernelModuleArtifact): void {
    context.state.set('module:' + artifact.name, artifact);
    if (!context.artifacts.has('kernel-module', artifact.name))
        context.artifacts.publish({
            kind: 'kernel-module', name: artifact.name, path: artifact.module, metadata: { symbols: artifact.symbols, modulesOrder: artifact.modulesOrder }
        });
    // 构建 worker 用输入状态比较增量，不能原地修改与输入共享的数组。
    const names = [...((context.state.get('cautest:machine-modules') ?? []) as string[])];
    if (!names.includes(artifact.name))
        names.push(artifact.name);
    context.state.set('cautest:machine-modules', names);
}
export function machineModuleArtifacts(context: StepExecutionContext): KernelModuleArtifact[] {
    return ((context.state.get('cautest:machine-modules') ?? []) as string[]).map(name => context.state.get('module:' + name) as KernelModuleArtifact);
}
function preparation(environment: Readonly<LinuxMachineEnvironmentInput>, needsKernel: boolean): WorkflowStep {
    return defineStep({
        kind: 'linuxMachineProbe', phase: 'prepare', details: { ...environment, needsKernel }, async execute(context) {
            const info = await probeMachine(environment, context);
            context.state.set('cautest:machine-info', info);
            if (needsKernel) {
                const kernel = await machineKernelContext(environment, context);
                if (info.release !== kernel.release || info.arch !== kernel.arch)
                    throw new CautestError('开发机内核目录与目标机运行内核不匹配', { code: 'build_error', details: { kernel, info } });
                context.state.set('kernelOutput', kernel.outputDir);
                context.state.set('cautest:machine-kernel', kernel);
            }
            return { diagnostics: [{ code: 'linux_machine_ready', ...info }] };
        }
    });
}
function agentBuild(environment: Readonly<LinuxMachineEnvironmentInput>): WorkflowStep {
    return defineStep({
        kind: 'linuxAgentBuild', name: 'linux-agent', phase: 'build', details: { compiler: environment.userspace?.compiler ?? 'cc' }, async execute(context) {
            const options = environment.userspace ?? {};
            const artifact = await buildGuestProgram({
                name: 'linux-agent', sources: ['agent/linux-machine/machine_agent.c'], includeDirs: [path.join(kit, 'include'), path.join(kit, 'platform/linux-kernel/include')], compiler: options.compiler ?? (environment.kernel?.crossCompile ? environment.kernel.crossCompile + 'gcc' : 'cc'), static: options.static ?? true, cflags: ['-O2', '-Wno-unused-function', ...(options.cflags ?? [])], ldflags: options.ldflags ?? []
            }, context, kit);
            context.state.set('guest:linux-agent', artifact);
            context.artifacts.publish({
                kind: 'guest-program', name: 'linux-agent', path: artifact.path, buildId: artifact.buildId
            });
        }
    });
}
function moduleSteps(modules: readonly (KernelModuleInput | ArtifactRef)[], environment: Readonly<LinuxMachineEnvironmentInput>, probe: LinuxProcessCTestJobInput['probe']): WorkflowStep[] {
    const names = modules.map(extraModuleName);
    if (new Set(names).size !== names.length || names.some(name => ['cautest_kernel', 'cautest_probe'].includes(name)))
        machineConfigError('模块名称重复或占用 Runtime/Probe 名称');
    if (probe?.makeVariables && Object.keys(probe.makeVariables).length && modules.every(module => 'target' in module))
        machineConfigError('probe.makeVariables 只适用于 Makefile 模块');
    const sources: KernelModuleInput[] = probe === undefined ? [] : [{
            name: 'cautest_probe', sourceDir: 'kernel/cautest-probe', sandboxRoot: '.', output: 'cautest_probe.ko', makeVariables: { CONFIG_CAUTEST: 'y' }
        }];
    return [...sources, ...modules].map((module, index) => {
        const name = extraModuleName(module);
        if ('target' in module)
            return defineStep({
                kind: 'linuxTargetModule', name, phase: 'build', details: { artifact: module }, async execute(context) {
                    const core = jmakeScope();
                    if (!core)
                        machineConfigError('模块 Target 引用需要 Jmake 上下文');
                    const expected = context.state.get('cautest:machine-kernel') as MachineKernelContext;
                    const normalized = normalizeArtifact(module), selected = { ...module, role: module.role ?? module.output ?? 'ko' };
                    const builtModules = machineModuleArtifacts(context);
                    const baseSymbols = builtModules.filter(item => ['cautest_kernel', 'cautest_probe'].includes(item.name)).map(item => item.symbols);
                    const symbols = builtModules.filter(item => !['cautest_kernel', 'cautest_probe'].includes(item.name)).map(item => item.symbols);
                    const { result, receipt } = await new JmakeBuildProvider(core).buildWithResult(selected, context, { parameters: { linux: {
                                kernelDir: expected.outputDir, arch: expected.arch, crossCompile: environment.kernel?.crossCompile ?? '', variant: 'ctest.' + context.job.id, extraSymbols: baseSymbols, extraSymbolsByTarget: { [normalized.name + (normalized.profile === undefined ? '' : ':' + (normalized.profile ?? ''))]: symbols }
                            } } });
                    const instances = new Map(result.instances.map(instance => [instance.key, instance])), seen = new Set<string>();
                    async function visit(current: typeof receipt, root: boolean): Promise<void> {
                        if (!current.instanceKey || seen.has(current.instanceKey))
                            return;
                        seen.add(current.instanceKey);
                        if (!isCurrentReceipt(current))
                            throw new CautestError('模块缺少当前构建回执', { code: 'build_error' });
                        const metadata = current.producerMetadata?.linux as any;
                        if (!metadata || metadata.kernelDir !== expected.outputDir || metadata.arch !== expected.arch || metadata.release !== expected.release)
                            throw new CautestError('模块 ABI 与目标机内核不匹配', { code: 'build_error' });
                        for (const key of metadata.symbolDependencies ?? []) {
                            const instance = instances.get(key);
                            if (!instance)
                                throw new CautestError('缺少当前符号依赖', { code: 'build_error' });
                            await visit(await receiptFor(result, { target: instance.name, profile: instance.profile, role: 'ko' }, core!), false);
                        }
                        const selectedRole = root ? selected.role : 'ko';
                        const resolved = await resolveArtifact(current, { target: current.target, role: selectedRole }, undefined, false);
                        const sym = current.outputs.find(output => output.role === 'symvers');
                        const abiRole = current.outputs.find(output => output.role === 'abi');
                        if (!sym || !abiRole || metadata.symvers !== sym.path)
                            throw new CautestError('模块缺少当前 symvers/abi 角色或生产者信息不一致', { code: 'build_error' });
                        const abi = JSON.parse(await readFile(abiRole.path, 'utf8'));
                        if (abi.kernelDir !== expected.outputDir || abi.release !== expected.release || abi.arch !== expected.arch || !Array.isArray(abi.modules) || !abi.modules.some((item: any) => item.ko === resolved.path && typeof item.vermagic === 'string' && item.vermagic.split(' ')[0] === expected.release))
                            throw new CautestError('当前模块 ABI 未确认选中的产物', { code: 'build_error' });
                        await validateMachineModule(resolved.path, expected);
                        publishModule(context, {
                            name: root ? name : extraModuleName({ target: current.target, ...(current.profile === undefined ? {} : { profile: current.profile }) }), module: resolved.path, symbols: sym.path, cacheKey: current.requestId ?? current.target, cacheHit: false, coverageNotes: [], coverageSources: []
                        });
                    }
                    await visit(receipt, true);
                }
            });
        return defineStep({
            kind: 'kernelModuleBuild', name, phase: 'build', details: { ...module }, ...(module.timeoutMs === undefined ? {} : {timeoutMs: module.timeoutMs}), async execute(context) {
                const artifact = await buildIsolatedKernelModule({
                    projectDir: context.project.configDir, module: { ...module, makeVariables: { ...(probe === undefined || index < sources.length ? {} : { CONFIG_CAUTEST: 'y', CAUTEST_C_ROOT: kit }), ...module.makeVariables, ...(index < sources.length ? {} : probe?.makeVariables) } }, kernelOutput: context.state.get('kernelOutput') as string, configDir: index < sources.length ? kit : context.project.configDir, cacheDir: path.join(context.project.cacheDir, 'kernel-modules'), workDir: path.join(context.project.workDir, 'kernel-modules'), arch: environment.kernel!.arch, crossCompile: environment.kernel!.crossCompile ?? '', env: context.job.env, dependencySymbols: machineModuleArtifacts(context).map(item => item.symbols), signal: context.signal, output: context.output
                });
                publishModule(context, artifact);
            }
        });
    });
}
export function linuxProcess(input: LinuxProcessCTestJobInput): TestJob {
    validateInput(input, false);
    const environment = machineEnvironmentValue(input.machine);
    if ([input.tests, input.artifact, input.program].filter(item => item !== undefined).length !== 1)
        machineConfigError('linuxProcess 的 tests、artifact、program 必须且只能提供一种');
    if (input.tests && !input.tests.length)
        machineConfigError('tests 必须非空');
    if (input.suites && (!Array.isArray(input.suites) || !input.suites.length || input.suites.some(suite => typeof suite !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(suite))))
        machineConfigError('suites 必须为非空的 C 标识符数组');
    if (input.artifact)
        validateArtifactRef(input.artifact);
    if (input.program && (typeof input.program.file !== 'string' || !input.program.file || input.program.file.includes('\0')))
        machineConfigError('program.file 必须为非空路径');
    if (input.program?.protocolBuildId !== undefined && !/^[A-Za-z0-9_.:-]{1,128}$/.test(input.program.protocolBuildId))
        machineConfigError('program.protocolBuildId 无效');
    if (input.build) {
        for (const key of Object.keys(input.build))
            if (!['compiler', 'includeDirs', 'defines', 'cflags', 'ldflags', 'workspaceSize', 'timeoutMs', 'cache'].includes(key))
                machineConfigError('未知 build 参数: ' + key);
        if (input.build.workspaceSize !== undefined && (!Number.isSafeInteger(input.build.workspaceSize) || input.build.workspaceSize <= 0))
            machineConfigError('workspaceSize 必须为正安全整数');
    }
    if (input.args && (!Array.isArray(input.args) || input.args.length > 32 || input.args.some(arg => typeof arg !== 'string' || arg.includes('\0') || Buffer.byteLength(arg) > 1024)))
        machineConfigError('args 最多32项，每项最多1024字节且不能包含 NUL');
    const adapter = input.result?.adapter ?? (input.program ? 'exit-code' : 'ctp3');
    if (!['ctp3', 'exit-code', 'json', 'junit', 'custom'].includes(adapter))
        machineConfigError('无效的 Linux 程序结果 adapter');
    if (input.result) {
        for (const key of Object.keys(input.result))
            if (!['adapter', 'file', 'acceptExitCodes', 'stdoutIncludes', 'parse'].includes(key))
                machineConfigError('未知 result 参数: ' + key);
        if (input.result.acceptExitCodes && (!Array.isArray(input.result.acceptExitCodes) || !input.result.acceptExitCodes.length || input.result.acceptExitCodes.some(code => !Number.isInteger(code) || code < 0 || code > 255)))
            machineConfigError('acceptExitCodes 必须为非空退出码数组');
        if (input.result.stdoutIncludes && (!Array.isArray(input.result.stdoutIncludes) || input.result.stdoutIncludes.some(text => typeof text !== 'string')))
            machineConfigError('stdoutIncludes 必须为字符串数组');
        if (adapter === 'ctp3' && (input.result.file || input.result.acceptExitCodes || input.result.stdoutIncludes))
            machineConfigError('CTP3 结果不接受外部程序断言参数');
        if (adapter === 'custom' && typeof input.result.parse !== 'function')
            machineConfigError('custom 结果需要 parse 回调');
        if (adapter !== 'custom' && input.result.parse !== undefined)
            machineConfigError('parse 仅适用于 custom adapter');
    }
    if (adapter !== 'ctp3' && input.run && ['include', 'exclude', 'suite', 'case', 'parameter', 'expectedBuildId', 'suitePolicy', 'caseTimeoutMs'].some(key => key in input.run!))
        machineConfigError('普通程序 run 仅支持运行/Step 超时');
    if (input.result?.stdoutIncludes && adapter !== 'exit-code')
        machineConfigError('stdoutIncludes 仅适用于 exit-code adapter');
    if (input.tests && adapter !== 'ctp3')
        machineConfigError('源码 CTest 程序必须使用 ctp3 结果 adapter');
    if (input.result?.file && (path.posix.isAbsolute(input.result.file) || input.result.file.split('/').includes('..') || /[\0\r\n]/.test(input.result.file)))
        machineConfigError('结果文件必须位于本次目标机工作目录');
    if ((input.modules?.length || input.probe) && !environment.kernel)
        machineConfigError('模块依赖需要 machine.kernel');
    const name = safe(input.id), steps: WorkflowStep[] = [preparation(environment, !!input.modules?.length || !!input.probe), agentBuild(environment), ...moduleSteps(input.modules ?? [], environment, input.probe)];
    if (input.tests) {
        const config = environment.userspace ?? {}, build = input.build ?? {};
        steps.push(defineStep({
            kind: 'driverGuestCTestBuild', name: 'program', phase: 'build', details: { tests: input.tests, ...build }, ...(build.timeoutMs === undefined ? {} : { timeoutMs: build.timeoutMs }), async execute(context) {
                const artifact = await buildDriverGuestCTest(input.id, {
                    name: 'program', tests: input.tests!, ...(input.sources === undefined ? {} : { sources: input.sources }), ...(input.headers === undefined ? {} : { headers: input.headers }), ...(input.suites === undefined ? {} : { suites: input.suites }), includeDirs: build.includeDirs ?? [], defines: build.defines ?? {}, compiler: build.compiler ?? config.compiler ?? (environment.kernel?.crossCompile ? environment.kernel.crossCompile + 'gcc' : 'cc'), static: config.static ?? true, cflags: [...(config.cflags ?? []), ...(build.cflags ?? [])], ldflags: [...(config.ldflags ?? []), ...(build.ldflags ?? [])], ...(build.cache === undefined ? {} : { cache: build.cache })
                }, context, { ...(build.workspaceSize === undefined ? {} : { workspaceSize: build.workspaceSize }), caseTimeoutMs: effectiveWorkflowCTestRun(context, input.run ?? {}, name).caseTimeoutMs ?? 1000 });
                context.state.set('guest:program', artifact);
                context.artifacts.publish({
                    kind: 'guest-program', name: 'program', path: artifact.path, buildId: artifact.buildId
                });
            }
        }));
    }
    else if (input.artifact) {
        const ref = input.artifact;
        steps.push(defineStep({
            kind: 'linuxProgramTarget', name: 'program', phase: 'build', details: { artifact: ref }, async execute(context) { const core = jmakeScope(); if (!core)
                machineConfigError('artifact 需要 Jmake 上下文'); return await stepExecutor(artifactBuildStep({
                name: 'program', ref, provider: new JmakeBuildProvider(core), protocolRequired: adapter === 'ctp3'
            }))(context); }
        }));
    }
    else {
        if (!input.program?.file)
            machineConfigError('program.file 必须非空');
        if (adapter === 'ctp3' && !input.program.protocolBuildId)
            machineConfigError('已有 CTP3 程序必须提供 protocolBuildId');
        steps.push(defineStep({
            kind: 'linuxProgramCopy', name: 'program', phase: 'build', details: { file: input.program.file }, async execute(context) {
                const source = path.resolve(context.project.configDir, input.program!.file), directory = path.join(context.project.workDir, 'linux-programs', name);
                await mkdir(directory, { recursive: true });
                const file = path.join(directory, 'program');
                await copyFile(source, file);
                await chmod(file, 0o700);
                const artifact = {
                    name: 'program', path: file, buildId: input.program!.protocolBuildId ?? '', endpoint: 'program', installPath: '/program', cacheHit: false
                };
                context.state.set('guest:program', artifact);
                context.artifacts.publish({
                    kind: 'guest-program', name: 'program', path: file, ...(artifact.buildId ? { buildId: artifact.buildId } : {})
                });
            }
        }));
    }
    return markBuiltin(testJob({ ...jobCommon(input), workflow: [...steps, ...linuxMachineSteps({
                kind: 'process', input, environment, name, adapter
            })] }), 'linux-process', input);
}
export function linuxKernel(input: LinuxKernelCTestJobInput): TestJob {
    validateInput(input, true);
    const environment = machineEnvironmentValue(input.machine);
    if (!environment.kernel)
        machineConfigError('linuxKernel 需要 machine.kernel');
    if (!input.tests?.length)
        machineConfigError('linuxKernel.tests 必须非空');
    if ('coverage' in input || 'guestPrograms' in input)
        machineConfigError('Linux 机器尚未实现 Kernel GCOV 或 guestPrograms');
    const name = safe(input.id), buildEnvironment = { kernel: { arch: environment.kernel.arch, crossCompile: environment.kernel.crossCompile ?? '' }, ...(environment.moduleDefaults ? { moduleDefaults: environment.moduleDefaults } : {}), ...(environment.runtime ? { runtime: environment.runtime } : {}) };
    const runtime = kernelRuntimeBuildStep(buildEnvironment);
    const register = defineStep({ kind: 'linuxRegisterRuntime', phase: 'build', execute(context) { publishModule(context, context.state.get('module:cautest_kernel') as KernelModuleArtifact); } });
    const generated = defineStep({
        kind: 'generatedKernelTestModule', name, phase: 'build', details: { tests: input.tests }, ...((input.module?.timeoutMs ?? environment.moduleDefaults?.timeoutMs) === undefined ? {} : {timeoutMs: input.module?.timeoutMs ?? environment.moduleDefaults!.timeoutMs!}), async execute(context) {
            // 避免常见 Job ID（如 kernel）与 /sys/module 中的内建名称冲突。
            const module = {...input.module, name: input.module?.name ?? ('jmake_ctest_' + name).slice(0, 55)};
            const artifact = await generatedModule({...input, module}, environment.moduleDefaults ?? {}, context.state.get('kernelOutput') as string, context, machineModuleArtifacts(context).map(item => item.symbols), buildEnvironment.kernel);
            publishModule(context, artifact);
        }
    });
    return markBuiltin(testJob({ ...jobCommon(input), workflow: [preparation(environment, true), agentBuild(environment), runtime, register, ...moduleSteps(input.extraModules ?? [], environment, undefined), generated, ...linuxMachineSteps({
                kind: 'kernel', input, environment, name, adapter: 'ctp3'
            })] }), 'linux-kernel', input);
}
