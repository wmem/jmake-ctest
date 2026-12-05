import type { ArtifactRef } from '../../artifacts/index.js';
import type { CTestRunInput, NativeCTestJobInput, DriverProbeInput, KernelCTestJobInput, KernelModuleInput, KernelModuleDefaultsInput, KernelRuntimeInput, TestJobCommonInput, TestSuiteResult } from './index.js';
/** 已经运行 Linux 的机器；remote 使用非交互 SSH，沿用用户的 SSH config。 */
export interface LinuxMachineEnvironmentInput {
    readonly connection: {
        readonly type: 'local';
    } | {
        readonly type: 'remote';
        readonly host: string;
        readonly port?: number;
        readonly identityFile?: string;
    };
    /** 开发机上的已准备内核；纯用户态测试可省略。 */
    readonly kernel?: {
        readonly buildDir: string;
        readonly arch: 'x86_64' | 'arm' | 'arm64';
        readonly crossCompile?: string;
    };
    readonly userspace?: {
        readonly compiler?: string;
        readonly static?: boolean;
        readonly cflags?: readonly string[];
        readonly ldflags?: readonly string[];
    };
    readonly moduleDefaults?: KernelModuleDefaultsInput;
    readonly runtime?: KernelRuntimeInput;
    /** 目标机部署根目录，必须为绝对路径。默认 /tmp。 */
    readonly directory?: string;
    /** 整个目标机会话的硬超时，包含断连后的清理；默认 300000 毫秒。 */
    readonly timeoutMs?: number;
    readonly lockTimeoutMs?: number;
    readonly readyTimeoutMs?: number;
}
declare const LINUX_MACHINE_ENVIRONMENT: unique symbol;
export interface LinuxMachineEnvironment {
    readonly [LINUX_MACHINE_ENVIRONMENT]: true;
}
export interface LinuxModuleLoadInput {
    /** 模块实际名称到 insmod 参数数组的映射，例如 {device: ['queue_size=64']}。 */
    readonly parameters?: Readonly<Record<string, readonly string[]>>;
    /** 在目标机上等待这些绝对路径出现。 */
    readonly readyPaths?: readonly string[];
}
export interface LinuxKernelCTestJobInput extends Omit<KernelCTestJobInput, 'kernelEnvironment' | 'guestPrograms' | 'coverage'> {
    readonly machine: LinuxMachineEnvironment;
    readonly load?: LinuxModuleLoadInput;
}
export interface LinuxProcessResultInput {
    readonly adapter: 'ctp3' | 'exit-code' | 'json' | 'junit' | 'custom';
    /** JSON/JUnit 文件，相对于本次目标机工作目录；省略则读取 stdout。 */
    readonly file?: string;
    readonly acceptExitCodes?: readonly number[];
    readonly stdoutIncludes?: readonly string[];
    /** 在开发机上解析普通程序结果，不部署或序列化这个回调。 */
    readonly parse?: (raw: string, execution: {readonly exitCode: number; readonly stdout: string; readonly stderr: string}) => readonly TestSuiteResult[] | Promise<readonly TestSuiteResult[]>;
}
/** 用户态源码测试或已有程序；tests、artifact、program 必须且只能提供一种。 */
export interface LinuxProcessCTestJobInput extends TestJobCommonInput {
    readonly machine: LinuxMachineEnvironment;
    readonly tests?: NativeCTestJobInput['tests'];
    readonly sources?: NativeCTestJobInput['sources'];
    readonly headers?: NativeCTestJobInput['headers'];
    readonly suites?: NativeCTestJobInput['suites'];
    readonly build?: Omit<NonNullable<NativeCTestJobInput['build']>, 'generatedDir'>;
    readonly artifact?: ArtifactRef;
    readonly program?: {
        readonly file: string;
        readonly protocolBuildId?: string;
    };
    readonly modules?: readonly (KernelModuleInput | ArtifactRef)[];
    readonly probe?: DriverProbeInput;
    readonly load?: LinuxModuleLoadInput;
    readonly args?: readonly string[];
    readonly result?: LinuxProcessResultInput;
    readonly run?: CTestRunInput;
}
