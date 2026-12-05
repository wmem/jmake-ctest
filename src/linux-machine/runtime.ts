import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { Duplex } from 'node:stream';
import { mkdir, mkdtemp, readFile, writeFile, copyFile, rm, stat } from 'node:fs/promises';
import type { LinuxMachineEnvironmentInput, LinuxProcessCTestJobInput, LinuxKernelCTestJobInput, StepExecutionContext, WorkflowStep, TestSuiteResult } from '../config/schema/index.js';
import type { MachineKernelContext } from './environment.js';
import { machineKernelContext } from './environment.js';
import { AgentControlChannel } from '../protocol/agent-channel.js';
import { runCtpSession } from '../protocol/native-session.js';
import { effectiveWorkflowCTestRun, workflowSessionEventSink, workflowSessionResult } from '../protocol/workflow-session.js';
import { readCTestInformation } from '../result/test-info.js';
import { defineStep } from '../workflow/step.js';
import { CautestError } from '../model/error.js';
import { runCommand } from '../runtime/process.js';
import { ownedProcessStop } from '../runtime/owned-process.js';
import { assertCurrentProduct } from '../jmake/scope.js';
import { getArtifact } from '../artifacts/index.js';
import { parseJsonResults, parseJUnit } from '../steps/system.js';
import { expandFilePatterns } from '../config/file-pattern.js';
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const hex = (value: string) => Buffer.from(value).toString('hex');
function sshOptions(environment: Readonly<LinuxMachineEnvironmentInput>, scp = false): string[] {
    const connection = environment.connection;
    if (connection.type !== 'remote')
        return [];
    return [...(scp ? [] : ['-T']), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', ...(connection.port === undefined ? [] : [scp ? '-P' : '-p', String(connection.port)]), ...(connection.identityFile === undefined ? [] : ['-i', connection.identityFile])];
}
async function command(environment: Readonly<LinuxMachineEnvironmentInput>, args: string[], context: StepExecutionContext, signal = context.signal) {
    const connection = environment.connection;
    return await runCommand(connection.type === 'remote' ? {
        program: 'ssh', args: [...sshOptions(environment), connection.host, args.map(quote).join(' ')], cwd: context.project.configDir, signal
    } : {
        program: args[0]!, args: args.slice(1), cwd: context.project.configDir, signal
    });
}
export interface MachineInfo {
    readonly arch: string;
    readonly release: string;
    readonly bootId: string;
}
export async function probeMachine(environment: Readonly<LinuxMachineEnvironmentInput>, context: StepExecutionContext): Promise<MachineInfo> {
    const result = await command(environment, ['sh', '-c', 'uname -m\nuname -r\ncat /proc/sys/kernel/random/boot_id'], context);
    if (result.exitCode)
        throw new CautestError('Linux 机器预检失败: ' + result.stderr, { code: 'provision_error' });
    const lines = result.stdout.trim().split(/\r?\n/);
    const machine = lines[0];
    const arch = machine === 'x86_64' ? 'x86_64' : machine === 'aarch64' ? 'arm64' : /^armv[5-8]/.test(machine ?? '') ? 'arm' : undefined;
    if (lines.length !== 3 || !arch || !lines[1] || !/^[a-f0-9-]{36}$/.test(lines[2] ?? ''))
        throw new CautestError('Linux 机器预检响应无效或架构不支持: ' + result.stdout, { code: 'provision_error' });
    return { arch, release: lines[1], bootId: lines[2]! };
}
async function elfMachine(file: string): Promise<{
    machine: number;
    type: number;
}> {
    const bytes = await readFile(file);
    if (bytes.length < 20 || bytes.toString('hex', 0, 4) !== '7f454c46' || ![1, 2].includes(bytes[4]!) || ![1, 2].includes(bytes[5]!))
        throw new CautestError('不是有效的 Linux ELF: ' + file, { code: 'build_error' });
    return { machine: bytes[5] === 1 ? bytes.readUInt16LE(18) : bytes.readUInt16BE(18), type: bytes[5] === 1 ? bytes.readUInt16LE(16) : bytes.readUInt16BE(16) };
}
const elfArchitecture = (arch: string) => arch === 'arm' ? 40 : arch === 'arm64' ? 183 : 62;
export async function validateMachineModule(file: string, kernel: MachineKernelContext): Promise<string> {
    const header = await elfMachine(file), bytes = await readFile(file), text = bytes.toString('latin1');
    const name = text.match(/\0name=([A-Za-z0-9_-]+)\0/)?.[1], vermagic = text.match(/\0vermagic=([^\0]+)\0/)?.[1];
    if (header.type !== 1 || header.machine !== elfArchitecture(kernel.arch) || !name || vermagic?.split(' ')[0] !== kernel.release)
        throw new CautestError('模块 ELF/vermagic 与目标机内核不匹配: ' + file, { code: 'build_error' });
    return name.replaceAll('-', '_');
}
interface MachineResource {
    child: ChildProcess;
    control: AgentControlChannel;
    directory: string;
    ended: Promise<number | null>;
    stop: () => Promise<void>;
    stderr: () => string;
    closed: boolean;
}
type MachineStepInput = {
    kind: 'kernel' | 'process';
    input: LinuxKernelCTestJobInput | LinuxProcessCTestJobInput;
    environment: Readonly<LinuxMachineEnvironmentInput>;
    name: string;
    adapter: string;
};
async function put(environment: Readonly<LinuxMachineEnvironmentInput>, source: string, destination: string, context: StepExecutionContext): Promise<void> {
    if (environment.connection.type === 'local') {
        await copyFile(source, destination);
        return;
    }
    const result = await runCommand({
        program: 'scp', args: ['-q', ...sshOptions(environment, true), source, environment.connection.host + ':' + destination], cwd: context.project.configDir, signal: context.signal
    });
    if (result.exitCode)
        throw new CautestError('上传失败: ' + result.stderr, { code: 'provision_error' });
}
async function fetch(environment: Readonly<LinuxMachineEnvironmentInput>, source: string, destination: string, context: StepExecutionContext, signal: AbortSignal): Promise<boolean> {
    await mkdir(path.dirname(destination), { recursive: true });
    if (environment.connection.type === 'local') {
        try {
            await copyFile(source, destination);
            return true;
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT')
                return false;
            throw error;
        }
    }
    const exists = await command(environment, ['test', '-f', source], context, signal);
    if (exists.exitCode === 1)
        return false;
    if (exists.exitCode)
        throw new CautestError('无法检查目标机结果文件: ' + exists.stderr, { code: 'collect_error' });
    const result = await runCommand({
        program: 'scp', args: ['-q', ...sshOptions(environment, true), environment.connection.host + ':' + source, destination], cwd: context.project.configDir, signal
    });
    if (result.exitCode)
        throw new CautestError('结果回收失败: ' + result.stderr, { code: 'collect_error' });
    return true;
}
async function boundedText(file: string): Promise<string> { if ((await stat(file)).size > 32 * 1024 * 1024)
    throw new CautestError('结果文本超过32MiB，请使用文件附件', { code: 'collect_error' }); return await readFile(file, 'utf8'); }
export function linuxMachineSteps(options: MachineStepInput): WorkflowStep[] {
    const { environment, name, input } = options;
    const resourceKey = 'cautest:machine-resource';
    const start = defineStep({
        kind: 'linuxMachineStart', name, phase: 'provision', details: { connection: environment.connection }, timeoutMs: (environment.lockTimeoutMs ?? 30000) + (environment.readyTimeoutMs ?? 30000) + 10000, async execute(context) {
            const info = context.state.get('cautest:machine-info') as MachineInfo, kernel = context.state.get('cautest:machine-kernel') as MachineKernelContext | undefined;
            if (kernel && JSON.stringify(kernel) !== JSON.stringify(await machineKernelContext(environment, context)))
                throw new CautestError('内核构建输入在编译期间改变', { code: 'build_error' });
            const moduleNames = (context.state.get('cautest:machine-modules') ?? []) as string[];
            const modules = moduleNames.map(alias => context.state.get('module:' + alias) as {
                module: string;
            });
            const agent = context.state.get('guest:linux-agent') as {
                path: string;
            };
            assertCurrentProduct(agent.path);
            if ((await elfMachine(agent.path)).machine !== elfArchitecture(info.arch))
                throw new CautestError('Agent 架构与目标机不匹配，请配置 machine.userspace.compiler', { code: 'build_error' });
            const id = randomUUID();
            await mkdir(context.project.workDir, {recursive: true});
            const staging = await mkdtemp(path.join(context.project.workDir, 'linux-stage-'));
            context.defer(() => rm(staging, { recursive: true, force: true }), 'remove-linux-staging');
            const target = await command(environment, ['mktemp', '-d', path.posix.join(environment.directory ?? '/tmp', 'jmake-ctest-' + id + '-XXXXXX')], context);
            const directory = target.stdout.trim();
            if (target.exitCode || !directory.startsWith(path.posix.join(environment.directory ?? '/tmp', 'jmake-ctest-' + id + '-')) || /[\r\n]/.test(directory))
                throw new CautestError('无法建立目标机工作目录: ' + target.stderr, { code: 'provision_error' });
            let resource: MachineResource | undefined;
            context.defer(async () => {
                if (resource && !resource.closed)
                    return;
                const cleanup = await command(environment, ['rm', '-rf', '--', directory], context, AbortSignal.timeout(10000));
                if (cleanup.exitCode)
                    throw new CautestError('目标机目录清理失败: ' + cleanup.stderr, { code: 'collect_error' });
            }, 'remove-linux-directory');
            const manifest: string[] = [], seen = new Set<string>();
            for (const [index, module] of modules.entries()) {
                assertCurrentProduct(module.module);
                const actual = await validateMachineModule(module.module, kernel!);
                if (seen.has(actual))
                    throw new CautestError('重复的实际内核模块名称: ' + actual, { code: 'config_error' });
                seen.add(actual);
                const destination = path.posix.join(directory, index + '.ko');
                await put(environment, module.module, destination, context);
                const args = input.load?.parameters?.[actual] ?? [];
                if (args.some(arg => typeof arg !== 'string' || arg.includes('\0')))
                    throw new CautestError('模块参数无效', { code: 'config_error' });
                manifest.push([actual, hex(destination), ...args.map(hex)].join('\t'));
            }
            let program: {
                path: string;
                buildId: string;
            } | undefined;
            if (options.kind === 'process') {
                const processInput = input as LinuxProcessCTestJobInput;
                if (processInput.artifact) {
                    const artifact = getArtifact(context, 'program');
                    program = { path: artifact.path, buildId: artifact.buildId };
                }
                else if (processInput.tests)
                    program = context.state.get('guest:program') as {
                        path: string;
                        buildId: string;
                    };
                else
                    program = context.state.get('guest:program') as {
                        path: string;
                        buildId: string;
                    };
                assertCurrentProduct(program.path);
                const elf = await elfMachine(program.path);
                if (![2, 3].includes(elf.type) || elf.machine !== elfArchitecture(info.arch))
                    throw new CautestError('测试程序 ELF 架构与目标机不匹配', { code: 'build_error' });
                if (options.adapter === 'ctp3' && !program.buildId)
                    throw new CautestError('CTP3 程序缺少协议身份', { code: 'build_error' });
                await put(environment, program.path, path.posix.join(directory, 'program'), context);
            }
            context.state.set('cautest:machine-program', program);
            const endpoint = options.kind === 'kernel' ? 'kernel' : 'program', endpointId = program?.buildId || id;
            const catalog = 'build_id=' + id + '\n' + [endpoint, options.kind === 'kernel' ? 'kernel' : 'process', endpointId, options.kind === 'kernel' ? '/dev/jmake-ctest' : path.posix.join(directory, 'program')].join('\t') + '\n';
            context.state.set('cautest:machine-endpoint', { endpoint, buildId: endpointId });
            const args = options.kind === 'process' ? (input as LinuxProcessCTestJobInput).args ?? [] : [];
            const launch = [...args.map(arg => 'A\t' + hex(arg)), ...Object.entries(context.job.env).map(([key, value]) => 'E\t' + key + '\t' + hex(value))].join('\n');
            for (const [file, text] of [['catalog', catalog], ['modules', manifest.join('\n') + (manifest.length ? '\n' : '')], ['launch', launch + (launch ? '\n' : '')]]) {
                const source = path.join(staging, file!);
                await writeFile(source, text!);
                await put(environment, source, path.posix.join(directory, file!), context);
            }
            await put(environment, agent.path, path.posix.join(directory, 'agent'), context);
            const mode = await command(environment, ['chmod', '700', directory, path.posix.join(directory, 'agent'), ...(program ? [path.posix.join(directory, 'program')] : [])], context);
            if (mode.exitCode)
                throw new CautestError('目标机权限准备失败', { code: 'provision_error' });
            if (modules.length) {
                const sudo = await command(environment, ['sudo', '-n', 'true'], context);
                if (sudo.exitCode)
                    throw new CautestError('模块测试要求目标机 sudo 免密: ' + sudo.stderr, { code: 'provision_error' });
            }
            const agentArgs = [path.posix.join(directory, 'agent'), String(Math.min(input.timeoutMs ?? environment.timeoutMs ?? 300000, environment.timeoutMs ?? 300000)), String(environment.lockTimeoutMs ?? 30000), info.release, info.bootId, 'catalog'];
            const execution = ['sh', '-c', 'cd ' + quote(directory) + ' && exec ' + [...(modules.length ? ['sudo', '-n'] : []), ...agentArgs].map(quote).join(' ')];
            const connection = environment.connection;
            const child = connection.type === 'remote' ? spawn('ssh', [...sshOptions(environment), connection.host, execution.map(quote).join(' ')], { stdio: ['pipe', 'pipe', 'pipe'], detached: true }) : spawn(execution[0]!, execution.slice(1), { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
            const stopProcess = ownedProcessStop(child, true);
            let stderr = '';
            child.stderr!.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-1024 * 1024); context.output('stderr', chunk.toString()); });
            child.stdin!.on('error', () => { });
            const control = new AgentControlChannel(Duplex.from({ readable: child.stdout!, writable: child.stdin! }));
            const ended = new Promise<number | null>(resolve => { child.once('error', cause => control.fail(new CautestError('Agent 启动失败: ' + cause.message, { code: 'provision_error', cause }))); child.once('close', code => { control.fail(new CautestError('Agent 连接已关闭: ' + stderr, { code: 'transport_error' })); resolve(code); }); });
            let stopping: Promise<void> | undefined;
            const stop = () => stopping ??= (async () => {
                context.signal.removeEventListener('abort', abort);
                try {
                    await control.command('GOODBYE', line => line === 'BYE', 500);
                }
                catch { /* 失败路径仍通过 EOF 请求监督进程清理。 */ }
                child.stdin!.end();
                let timer: ReturnType<typeof setTimeout> | undefined;
                const exit = await Promise.race([ended, new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), Math.min(30000, modules.length * 5500 + 3000)); })]);
                if (timer)
                    clearTimeout(timer);
                if (exit === undefined) {
                    await stopProcess();
                }
                await control.close().catch(() => { });
                // 即使 SSH 客户端已退出，也要通过远端完成记录确认实际清理结果。
                const completionFile = path.join(context.project.resultDir, context.job.id, 'machine', 'completion');
                const cleanupSignal = AbortSignal.timeout(10000);
                try {
                    while (!await fetch(environment, path.posix.join(directory, 'completion'), completionFile, context, cleanupSignal)) {
                        cleanupSignal.throwIfAborted();
                        await new Promise(resolve => setTimeout(resolve, 100));
                    }
                } catch (cause) {
                    context.resources.fail('linux-machine', name, {message: '无法确认目标机清理完成'});
                    throw new CautestError('无法确认目标机清理；保留工作目录: ' + directory, {code: 'collect_error', cause});
                }
                const completion = (await boundedText(completionFile)).trim().split(' ');
                context.artifacts.publish({kind: 'machine-cleanup', name: 'completion', path: completionFile});
                if (completion.length !== 2 || !['0', '1'].includes(completion[0]!) || completion[1] !== '0') {
                    context.resources.fail('linux-machine', name, {message: '目标机模块未完全卸载'});
                    throw new CautestError('目标机模块清理失败，工作目录保留: ' + directory + '\n' + stderr, {code: 'collect_error'});
                }
                resource!.closed = true;
                context.resources.close('linux-machine', name);
                if (exit !== 0 || completion[0] !== '0')
                    throw new CautestError('Agent 会话失败，已确认目标机资源回收: ' + stderr, { code: 'collect_error' });
            })();
            const abort = () => { control.fail(new CautestError('Linux 机器测试已取消', { code: 'transport_error' })); child.stdin!.end(); };
            resource = {
                child, control, directory, ended, stop, stderr: () => stderr, closed: false
            };
            context.state.set(resourceKey, resource);
            context.resources.publish({
                kind: 'linux-machine', name, state: 'starting', handle: resource, metadata: {
                    ...info, connection: environment.connection, directory, runId: id
                }
            });
            context.defer(() => resource!.closed ? undefined : stop(), 'stop-linux-machine');
            context.signal.addEventListener('abort', abort, { once: true });
            if (context.signal.aborted)
                abort();
            try {
                const ready = await control.waitReady((environment.readyTimeoutMs ?? 30000) + (environment.lockTimeoutMs ?? 30000));
                if (ready.buildId !== id)
                    throw new CautestError('Agent 会话身份不匹配', { code: 'target_error' });
                context.resources.ready('linux-machine', name);
                const until = Date.now() + (environment.readyTimeoutMs ?? 30000);
                for (const file of input.load?.readyPaths ?? []) {
                    if (!path.posix.isAbsolute(file))
                        throw new CautestError('readyPaths 必须为目标机绝对路径', { code: 'config_error' });
                    while ((await command(environment, ['test', '-e', file], context)).exitCode) {
                        context.signal.throwIfAborted();
                        if (Date.now() >= until)
                            throw new CautestError('等待设备路径超时: ' + file, { code: 'provision_error' });
                        await new Promise(resolve => setTimeout(resolve, 100));
                    }
                }
            }
            catch (cause) {
                throw new CautestError('Linux 机器启动失败: ' + (cause instanceof Error ? cause.message : String(cause)) + '\n' + stderr, { code: 'provision_error', cause });
            }
        }
    });
    const run = defineStep({
        kind: 'cTestRun', name, phase: 'run', details: { transport: 'linux-machine', adapter: options.adapter }, ...(input.run?.stepTimeoutMs === undefined ? {} : { timeoutMs: input.run.stepTimeoutMs }), async execute(context) {
            const resource = context.state.get(resourceKey) as MachineResource;
            const effectiveRun = effectiveWorkflowCTestRun(context, input.run ?? {}, name);
            if (options.adapter === 'ctp3') {
                const endpoint = context.state.get('cautest:machine-endpoint') as {
                    endpoint: string;
                    buildId: string;
                };
                const sourceFiles = input.tests ? await expandFilePatterns(input.tests, { baseDir: context.project.configDir, label: 'tests' }) : (input as LinuxProcessCTestJobInput).artifact ? getArtifact(context, 'program').receipt.sourceFiles ?? [] : [];
                const info = await readCTestInformation(sourceFiles, context.project.configDir), logs: string[] = [];
                const file = path.join(context.project.resultDir, context.job.id, 'ctp-target.log');
                await mkdir(path.dirname(file), { recursive: true });
                try {
                    const result = await runCtpSession({
                        transport: resource.control.openEndpoint(endpoint.endpoint), expectedBuildId: endpoint.buildId, run: effectiveRun, signal: context.signal, onEvent: workflowSessionEventSink(context.events, context.job.id, name, info), onLog(log) { logs.push(`[${log.level}] ${log.scope}: ${log.message}`); return file + ':' + logs.length; }
                    });
                    return workflowSessionResult(result, { label: 'Linux 机器测试', allowEmpty: input.policy?.allowEmpty === true, info });
                }
                finally {
                    await writeFile(file, logs.join('\n'));
                    context.artifacts.publish({ kind: 'log', name: 'ctp-target', path: file });
                }
            }
            if (context.cTestRun && Object.keys(context.cTestRun).some(key => ['include', 'exclude', 'suite', 'case', 'parameter'].includes(key)))
                throw new CautestError('普通程序不支持 CTP3 Case 选择', { code: 'config_error' });
            const processInput = input as LinuxProcessCTestJobInput, args = processInput.args ?? [];
            const response = resource.control.waitLine(line => /^EXIT \d+$/.test(line), effectiveRun.runTimeoutMs ?? environment.timeoutMs ?? 300000, context.signal);
            void response.catch(() => { });
            await resource.control.write('EXEC program ' + args.length + '\n' + args.map(arg => hex(arg) + '\n').join(''));
            const exitCode = Number((await response).split(' ')[1]), directory = path.join(context.project.resultDir, context.job.id, 'machine');
            await mkdir(directory, { recursive: true });
            const stdoutFile = path.join(directory, 'stdout.log');
            if (!await fetch(environment, path.posix.join(resource.directory, 'stdout.log'), stdoutFile, context, context.signal))
                throw new CautestError('普通程序缺少 stdout 日志', { code: 'collect_error' });
            const stdout = await boundedText(stdoutFile), accepted = processInput.result?.acceptExitCodes ?? (options.adapter === 'exit-code' ? [0] : [0, 1]);
            if (options.adapter === 'exit-code') {
                const passed = accepted.includes(exitCode) && (processInput.result?.stdoutIncludes ?? []).every(text => stdout.includes(text));
                return { outcome: passed ? 'SUCCESS' : 'FAIL', testResults: [{ name: context.job.id, cases: [{
                                    name: 'process', status: passed ? 'PASS' : 'FAIL', assertions: [], diagnostics: [{ exitCode, expected: accepted }], ...(passed ? {} : { failures: [{ message: '退出码或 stdout 断言不满足预期' }] })
                                }] }] };
            }
            if (!accepted.includes(exitCode))
                throw new CautestError('外部测试异常退出: ' + exitCode, { code: 'target_error' });
            let raw = stdout;
            if (processInput.result?.file) {
                const file = path.join(directory, 'result');
                if (!await fetch(environment, path.posix.join(resource.directory, processInput.result.file), file, context, context.signal))
                    throw new CautestError('缺少外部测试结果文件', { code: 'collect_error' });
                raw = await boundedText(file);
                context.artifacts.publish({ kind: 'external-result', name: 'process-result', path: file });
            }
            let groups: readonly TestSuiteResult[];
            if (options.adapter === 'custom') {
                const stderrFile = path.join(directory, 'stderr.log');
                const stderr = await fetch(environment, path.posix.join(resource.directory, 'stderr.log'), stderrFile, context, context.signal) ? await boundedText(stderrFile) : '';
                groups = parseJsonResults(await processInput.result!.parse!(raw, {exitCode, stdout, stderr}));
            } else groups = options.adapter === 'json' ? parseJsonResults(raw) : parseJUnit(raw);
            if (!groups.flatMap(group => group.cases).length && !input.policy?.allowEmpty)
                throw new CautestError('外部测试没有 Case 结果', { code: 'selection_error' });
            return { testResults: groups, outcome: groups.some(group => group.cases.some(item => item.status === 'FAIL' || item.status === 'ERROR')) ? 'FAIL' : 'SUCCESS' };
        }
    });
    const collect = defineStep({
        kind: 'linuxMachineCollect', name, phase: 'collect', runWhen: 'always', timeoutMs: 60000, async execute(context) {
            const resource = context.state.get(resourceKey) as MachineResource | undefined;
            if (!resource)
                return;
            const signal = AbortSignal.timeout(50000), directory = path.join(context.project.resultDir, context.job.id, 'machine');
            await mkdir(directory, { recursive: true });
            try {
                await resource.stop();
            }
            finally {
                await writeFile(path.join(directory, 'agent.stderr.log'), resource.stderr());
                context.artifacts.publish({ kind: 'log', name: 'agent-stderr', path: path.join(directory, 'agent.stderr.log') });
                for (const name of ['stdout.log', 'stderr.log', 'kernel.log']) {
                    const destination = path.join(directory, name);
                    if (await fetch(environment, path.posix.join(resource.directory, name), destination, context, signal))
                        context.artifacts.publish({ kind: 'log', name: 'machine-' + name, path: destination });
                }
            }
        }
    });
    return [start, run, collect];
}
