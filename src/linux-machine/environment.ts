import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import { fileState } from '../cache/file-state.js';
import { CautestError } from '../model/error.js';
import type { LinuxMachineEnvironment, LinuxMachineEnvironmentInput, StepExecutionContext } from '../config/schema/index.js';
const environments = new WeakMap<LinuxMachineEnvironment, Readonly<LinuxMachineEnvironmentInput>>();
export function machineConfigError(message: string): never { throw new CautestError(message, { code: 'config_error' }); }
export function machineEnvironmentValue(machine: LinuxMachineEnvironment): Readonly<LinuxMachineEnvironmentInput> {
    const value = environments.get(machine);
    if (!value)
        machineConfigError('machine 必须由 linuxMachineEnvironment() 创建');
    return value;
}
/** 创建描述符，不连接机器、不访问内核目录。 */
export function linuxMachineEnvironment(input: LinuxMachineEnvironmentInput): LinuxMachineEnvironment {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        machineConfigError('linuxMachineEnvironment 参数必须是对象');
    for (const key of Object.keys(input))
        if (!['connection', 'kernel', 'userspace', 'moduleDefaults', 'runtime', 'directory', 'timeoutMs', 'lockTimeoutMs', 'readyTimeoutMs'].includes(key))
            machineConfigError('未知 Linux 机器参数: ' + key);
    const connection = input.connection;
    if (!connection || !['local', 'remote'].includes(connection.type))
        machineConfigError('connection.type 必须为 local 或 remote');
    for (const key of Object.keys(connection))
        if (!(connection.type === 'local' ? ['type'] : ['type', 'host', 'port', 'identityFile']).includes(key))
            machineConfigError('未知 connection 参数: ' + key);
    if (connection.type === 'remote') {
        if (typeof connection.host !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_.@:\[\]-]*$/.test(connection.host))
            machineConfigError('remote.host 必须为 SSH Host 或 user@host');
        if (connection.port !== undefined && (!Number.isInteger(connection.port) || connection.port < 1 || connection.port > 65535))
            machineConfigError('SSH port 无效');
        if (connection.identityFile !== undefined && (!connection.identityFile || connection.identityFile.includes('\0')))
            machineConfigError('SSH identityFile 无效');
    }
    if (input.kernel && (typeof input.kernel.buildDir !== 'string' || !input.kernel.buildDir || input.kernel.buildDir.includes('\0') || !['x86_64', 'arm', 'arm64'].includes(input.kernel.arch)))
        machineConfigError('kernel 需要 buildDir 和 x86_64/arm/arm64 架构');
    if (input.kernel)
        for (const key of Object.keys(input.kernel))
            if (!['buildDir', 'arch', 'crossCompile'].includes(key))
                machineConfigError('未知 kernel 参数: ' + key);
    if (input.userspace) {
        for (const key of Object.keys(input.userspace))
            if (!['compiler', 'static', 'cflags', 'ldflags'].includes(key))
                machineConfigError('未知 userspace 参数: ' + key);
        if (input.userspace.compiler !== undefined && (typeof input.userspace.compiler !== 'string' || !input.userspace.compiler.trim() || input.userspace.compiler.includes('\0')))
            machineConfigError('userspace.compiler 无效');
        if (input.userspace.static !== undefined && typeof input.userspace.static !== 'boolean')
            machineConfigError('userspace.static 必须为布尔值');
        for (const key of ['cflags', 'ldflags'] as const)
            if (input.userspace[key] && (!Array.isArray(input.userspace[key]) || input.userspace[key]!.some(flag => typeof flag !== 'string' || flag.includes('\0'))))
                machineConfigError('userspace.' + key + ' 必须为无 NUL 字符串数组');
    }
    if (input.directory !== undefined && (!path.posix.isAbsolute(input.directory) || /[\0\r\n]/.test(input.directory)))
        machineConfigError('directory 必须为目标机绝对路径');
    for (const key of ['timeoutMs', 'lockTimeoutMs', 'readyTimeoutMs'] as const)
        if (input[key] !== undefined && (!Number.isSafeInteger(input[key]) || input[key]! <= 0))
            machineConfigError(key + ' 必须为正安全整数');
    const value = JSON.parse(JSON.stringify(input)) as LinuxMachineEnvironmentInput;
    function freeze(item: any): void { if (item && typeof item === 'object') {
        Object.values(item).forEach(freeze);
        Object.freeze(item);
    } }
    freeze(value);
    const descriptor = Object.freeze({}) as LinuxMachineEnvironment;
    environments.set(descriptor, value);
    return descriptor;
}
export interface MachineKernelContext {
    readonly outputDir: string;
    readonly release: string;
    readonly arch: string;
    readonly states: readonly unknown[];
}
export async function machineKernelContext(environment: Readonly<LinuxMachineEnvironmentInput>, context: StepExecutionContext): Promise<MachineKernelContext> {
    if (!environment.kernel)
        machineConfigError('内核测试和模块依赖需要 machine.kernel');
    const outputDir = await realpath(path.resolve(context.project.configDir, environment.kernel.buildDir));
    const config = await readFile(path.join(outputDir, '.config'), 'utf8');
    if (!/^CONFIG_MODULES=y$/m.test(config))
        throw new CautestError('目标内核必须启用 CONFIG_MODULES', { code: 'build_error' });
    const detected = /^CONFIG_ARM64=y$/m.test(config) ? 'arm64' : /^CONFIG_ARM=y$/m.test(config) ? 'arm' : /^CONFIG_X86_64=y$/m.test(config) ? 'x86_64' : undefined;
    if (detected !== environment.kernel.arch || /^CONFIG_UML=y$/m.test(config))
        throw new CautestError('内核目录架构与 Linux 机器环境不匹配', { code: 'build_error' });
    const files = ['Makefile', '.config', 'Module.symvers', 'include/config/kernel.release', 'include/config/auto.conf', 'include/generated/autoconf.h'];
    const states = await Promise.all(files.map(file => fileState(path.join(outputDir, file))));
    const release = (await readFile(path.join(outputDir, 'include/config/kernel.release'), 'utf8')).trim();
    if (!release || /\s/.test(release))
        throw new CautestError('内核 release 无效', { code: 'build_error' });
    return {
        outputDir, release, arch: environment.kernel.arch, states
    };
}
