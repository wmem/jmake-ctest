import path from "node:path";
import type { SerializedError } from "../model/error.js";
import type { CTestRunOverrides, StepExecutionResult, TestJob, TestSuiteResult, WorkflowProjectContext, WorkflowStep } from "../config/schema/common.js";
import { CautestError, serializeError } from "../model/error.js";
import { EventRecorder } from "./events.js";
import { ArtifactStore, CleanupStack, type CleanupOutcome, ResourceStore, ResultRecorder, type Artifact, type Resource } from "./lifecycle.js";
import { stepExecutor } from "./step.js";

export type StepStatus = "SUCCESS" | "FAIL" | "SKIPPED" | "ERROR";
export type WorkflowStatus = "SUCCESS" | "FAIL" | "ERROR" | "SKIP";

export interface ExecutedStep {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly phase: WorkflowStep["phase"];
  readonly status: StepStatus;
  readonly durationMs: number;
  readonly diagnostics: readonly unknown[];
  readonly testResults: readonly TestSuiteResult[];
  readonly error?: SerializedError;
}

export interface ExecutedWorkflow {
  readonly jobId: string;
  /** 提前准备后因 failFast 停止，未进入顺序执行段。 */
  readonly preparationOnly?: true;
  readonly resultMode?: "cases" | "steps";
  readonly description: string;
  readonly scope: TestJob["scope"];
  readonly tags: readonly string[];
  readonly environment?: string;
  readonly status: WorkflowStatus;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly durationMs: number;
  readonly steps: readonly ExecutedStep[];
  readonly groups: readonly TestSuiteResult[];
  readonly cleanup: readonly CleanupOutcome[];
  readonly errors: readonly SerializedError[];
  readonly artifacts: readonly Artifact[];
  readonly resources: readonly Omit<Resource, "handle">[];
}

export interface WorkflowExecutionOptions {
  readonly signal?: AbortSignal;
  readonly defaultStepTimeoutMs?: number;
  readonly defaultJobTimeoutMs?: number;
  readonly project?: Partial<WorkflowProjectContext>;
  readonly events?: EventRecorder;
  readonly heartbeatMs?: number;
  readonly onEvent?: (event: import("./events.js").WorkflowEvent) => void;
  readonly cTestRun?: CTestRunOverrides;
  readonly onOutput?: (event: { readonly jobId: string; readonly step: WorkflowStep; readonly channel: "stdout" | "stderr"; readonly text: string }) => void;
  readonly onStep?: (event: { readonly type: "START" | "HEARTBEAT" | "END"; readonly jobId: string; readonly step: WorkflowStep; readonly status?: StepStatus; readonly durationMs?: number; readonly diagnostics?: readonly unknown[]; readonly error?: SerializedError }) => void;
}

const phaseError = Object.freeze({
  prepare: "tooling_error",
  build: "build_error",
  provision: "provision_error",
  run: "target_error",
  collect: "collect_error",
} as const);

function stepId(step: WorkflowStep, index: number): string {
  return `${String(index + 1).padStart(2, "0")}-${step.phase}-${step.kind}-${step.name}`;
}

async function runWithTimeout<T>(callback: (signal: AbortSignal) => Promise<T>, timeoutMs: number, outerSignal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = (): void => controller.abort(outerSignal?.reason ?? new CautestError("Workflow 已取消", { code: "timeout_error" }));
  outerSignal?.addEventListener("abort", abort, { once: true });
  if (outerSignal?.aborted === true) abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      callback(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const error = new CautestError(`执行超时 (${timeoutMs} ms)`, { code: "timeout_error" });
          controller.abort(error);
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    outerSignal?.removeEventListener("abort", abort);
  }
}

function hasFailedCase(groups: readonly TestSuiteResult[]): boolean {
  return groups.some((group) => group.cases.some((item) => item.status === "FAIL" || item.status === "ERROR"));
}

function shouldRun(step: WorkflowStep, infrastructureFailed: boolean, testFailed: boolean, stopOnTestFailure: boolean): boolean {
  if (step.phase !== "collect") return !infrastructureFailed && !(stopOnTestFailure && testFailed);
  const failed = infrastructureFailed || testFailed;
  if (step.runWhen === "always") return true;
  if (step.runWhen === "on-failure") return failed;
  return !failed;
}

function aggregate(steps: readonly ExecutedStep[], groups: readonly TestSuiteResult[], cleanup: readonly CleanupOutcome[], policy: TestJob["policy"], errors: readonly SerializedError[]): WorkflowStatus {
  if (errors.length || steps.some((step) => step.status === "ERROR") || cleanup.some((entry) => entry.status === "ERROR")) return "ERROR";
  const cases = groups.flatMap((group) => group.cases);
  if (cases.some((item) => item.status === "ERROR")) return "ERROR";
  if (steps.some((step) => step.status === "FAIL") || cases.some((item) => item.status === "FAIL")) return "FAIL";
  if (cases.some((item) => item.status === "PASS")) return "SUCCESS";
  if (cases.length > 0) return "SKIP";
  if (policy.resultMode === "steps") return steps.some(step => step.status === "SUCCESS") ? "SUCCESS" : "SKIP";
  if (policy.allowEmpty) return "SKIP";
  return "ERROR";
}

/** 同一个执行实例保留状态和清理栈；prepare/finish 必须串行调用。 */
export interface WorkflowExecution {
  prepare(): Promise<void>;
  finish(options?: {readonly skipExecution: true}): Promise<ExecutedWorkflow>;
}

/** 调度器停止推测性准备；不将用户主动停止伪装成构建故障。 */
export class PreparationCancelled extends Error {}

/** 创建可在准备边界暂停的线性执行实例，不拆分或重跑 Job。 */
export function createWorkflowExecution(job: TestJob, options: WorkflowExecutionOptions = {}): WorkflowExecution {
  const startedAt = new Date();
  const started = performance.now();
  const steps: ExecutedStep[] = [];
  const errors: SerializedError[] = [];
  const state = new Map<string, unknown>();
  let infrastructureFailed = false;
  let testFailed = false;
  const configDir = path.resolve(options.project?.configDir ?? process.cwd());
  const project: WorkflowProjectContext = Object.freeze({
    configDir,
    resultDir: path.resolve(configDir, options.project?.resultDir ?? ".cautest/results"),
    cacheDir: path.resolve(configDir, options.project?.cacheDir ?? ".cautest/cache"),
    generatedDir: path.resolve(configDir, options.project?.generatedDir ?? ".cautest/generated"),
    workDir: path.resolve(configDir, options.project?.workDir ?? ".cautest/work"),
  });
  const events = options.events ?? new EventRecorder({ onEvent: options.onEvent });
  const artifacts = new ArtifactStore({ onPublish: (artifact) => { events.emit("ARTIFACT_PUBLISHED", { jobId: job.id, artifact: `${artifact.kind}:${artifact.name}` }); } });
  const resources = new ResourceStore(job.id, {
    onPublish: (resource) => { events.emit("RESOURCE_PUBLISHED", { jobId: job.id, resource: `${resource.kind}:${resource.name}`, state: resource.state }); },
    onState: (resource) => { events.emit("RESOURCE_STATE", { jobId: job.id, resource: `${resource.kind}:${resource.name}`, state: resource.state }); },
    onClose: (resource) => { events.emit("RESOURCE_CLOSED", { jobId: job.id, resource: `${resource.kind}:${resource.name}` }); },
  });
  const results = new ResultRecorder();
  const cleanupStack = new CleanupStack();
  const jobTimeout = job.timeoutMs ?? options.defaultJobTimeoutMs ?? Number.POSITIVE_INFINITY;
  let remainingTimeout = jobTimeout;
  let cursor = 0;
  let completed: Promise<ExecutedWorkflow> | undefined;
  let preparationOnly = false;
  events.emit("JOB_START", { jobId: job.id, resultMode: job.policy.resultMode, totalSteps: job.workflow.length });

  const execute = async (end: number, jobSignal: AbortSignal, preparing: boolean): Promise<void> => {
    for (; cursor < end; cursor++) {
      const index = cursor, step = job.workflow[index]!;
      const id = stepId(step, index);
      if (jobSignal.aborted && step.phase !== "collect" && !infrastructureFailed) {
        infrastructureFailed = true;
        if (!(jobSignal.reason instanceof PreparationCancelled)) errors.push(serializeError(jobSignal.reason ?? new CautestError("Workflow 已取消", {code: "timeout_error"}), "timeout_error"));
      }
      if (!shouldRun(step, infrastructureFailed, testFailed, job.policy.stopOnTestFailure)) {
        steps.push(Object.freeze({ id, kind: step.kind, name: step.name, phase: step.phase, status: "SKIPPED" as const, durationMs: 0, diagnostics: Object.freeze([]), testResults: Object.freeze([]) }));
        events.emit("STEP_END", { jobId: job.id, stepId: id, status: "SKIPPED", durationMs: 0 });
        options.onStep?.({ type: "END", jobId: job.id, step, status: "SKIPPED", durationMs: 0, diagnostics: [] });
        continue;
      }
      options.onStep?.({ type: "START", jobId: job.id, step });
      events.emit("STEP_START", { jobId: job.id, stepId: id });
      const stepStarted = performance.now();
      const heartbeat = options.heartbeatMs === undefined ? undefined : setInterval(() => {
        options.onStep?.({ type: "HEARTBEAT", jobId: job.id, step, durationMs: performance.now() - stepStarted });
      }, options.heartbeatMs);
      heartbeat?.unref?.();
      let pending: Promise<StepExecutionResult | void> | undefined;
      try {
        const timeoutMs = step.timeoutMs ?? options.defaultStepTimeoutMs ?? 60_000;
        const result = await runWithTimeout(
          async (signal) => await (pending = Promise.resolve(stepExecutor(step)({
            job,
            signal,
            state,
            project,
            artifacts,
            resources,
            results,
            events,
            ...(options.cTestRun === undefined ? {} : { cTestRun: options.cTestRun }),
            defer: (callback, name) => cleanupStack.defer(callback, name),
            output: (channel, text) => options.onOutput?.({ jobId: job.id, step, channel, text }),
          }))),
          timeoutMs,
          step.phase === "collect" ? undefined : jobSignal,
        ) as StepExecutionResult | void;
        const testResults = (result?.testResults ?? []).map(group => Object.freeze({ ...group,
          description: group.description ?? "", cases: Object.freeze(group.cases.map(item => Object.freeze({
            ...item, description: item.description ?? "", expectedBehavior: item.expectedBehavior ?? "",
          }))),
        }));
        for (const group of testResults) results.addGroup(group);
        const status = result?.outcome === "ERROR" ? "ERROR" : result?.outcome === "FAIL" ? "FAIL" : "SUCCESS";
        const error = status === "ERROR"
          ? serializeError(result?.error ?? new CautestError(`Step ${id} 返回 ERROR`, { code: phaseError[step.phase] }), phaseError[step.phase])
          : undefined;
        if (error !== undefined) { infrastructureFailed = true; errors.push(error); }
        if (status === "FAIL" || hasFailedCase(result?.testResults ?? [])) testFailed = true;
        const record = Object.freeze({
          id,
          kind: step.kind,
          name: step.name,
          phase: step.phase,
          status,
          durationMs: performance.now() - stepStarted,
          diagnostics: Object.freeze([...(result?.diagnostics ?? [])]),
          testResults: Object.freeze(testResults),
          ...(error === undefined ? {} : { error }),
        });
        steps.push(record);
        events.emit("STEP_END", { jobId: job.id, stepId: id, status, durationMs: record.durationMs });
        options.onStep?.({ type: "END", jobId: job.id, step, status, durationMs: record.durationMs, diagnostics: record.diagnostics, ...(error === undefined ? {} : {error}) });
      } catch (cause) {
        // 提前准备的名额覆盖取消响应；受管编译退出前不能启动下一份准备。
        if (preparing) await pending?.catch(() => {});
        infrastructureFailed = true;
        if (jobSignal.reason instanceof PreparationCancelled && step.phase !== "collect") {
          const durationMs = performance.now() - stepStarted;
          steps.push(Object.freeze({id, kind: step.kind, name: step.name, phase: step.phase, status: "SKIPPED", durationMs, diagnostics: Object.freeze([{code: "preparation_cancelled"}]), testResults: Object.freeze([])}));
          events.emit("STEP_END", {jobId: job.id, stepId: id, status: "SKIPPED", durationMs});
          options.onStep?.({type: "END", jobId: job.id, step, status: "SKIPPED", durationMs});
          continue;
        }
        const error = serializeError(cause, phaseError[step.phase]);
        errors.push(error);
        const record = Object.freeze({ id, kind: step.kind, name: step.name, phase: step.phase, status: "ERROR" as const, durationMs: performance.now() - stepStarted, diagnostics: Object.freeze([]), testResults: Object.freeze([]), error });
        steps.push(record);
        events.emit("STEP_END", { jobId: job.id, stepId: id, status: "ERROR", durationMs: record.durationMs });
        options.onStep?.({ type: "END", jobId: job.id, step, status: "ERROR", durationMs: record.durationMs, diagnostics: [], error });
      } finally {
        if (heartbeat !== undefined) clearInterval(heartbeat);
      }
    }
  };

  const executeRange = async (end: number, preparing = false): Promise<void> => {
    const began = performance.now();
    let running: Promise<void> | undefined;
    try {
      if (remainingTimeout <= 0) {
        const controller = new AbortController();
        controller.abort(new CautestError(`执行超时 (${jobTimeout} ms)`, {code: "timeout_error"}));
        await execute(end, controller.signal, preparing);
      } else if (Number.isFinite(remainingTimeout)) {
        await runWithTimeout(signal => running = execute(end, signal, preparing), remainingTimeout, options.signal);
      } else await execute(end, options.signal ?? new AbortController().signal, preparing);
    } catch (cause) {
      infrastructureFailed = true;
      if (!(options.signal?.reason instanceof PreparationCancelled)) errors.push(serializeError(cause, "timeout_error"));
      // 中断后等待当前 Step 的受管进程停止，不能让旧执行链与后续清理并行。
      await running?.catch(() => {});
    } finally {remainingTimeout -= performance.now() - began;}
  };

  const finish = async (): Promise<ExecutedWorkflow> => {
    if (job.prepareThrough !== undefined) events.emit("JOB_EXECUTION_START", {jobId: job.id, preparationOnly});
    await executeRange(job.workflow.length);
    events.emit("JOB_CLEANUP_START", {jobId: job.id});
    const cleanup = await cleanupStack.run();
    for (const entry of cleanup) if (entry.error !== undefined) errors.push(entry.error);
    for (const resource of resources.list()) if (resource.state === "ready") resources.close(resource.kind, resource.name);
    const groups = results.list();
    const outcome = aggregate(steps, groups, cleanup, preparationOnly ? {...job.policy, allowEmpty: true} : job.policy, errors);
    const status = preparationOnly && outcome !== "ERROR" && outcome !== "FAIL" ? "SKIP" : outcome;
    const endedAt = new Date();
    events.emit("JOB_END", { jobId: job.id, status });
    return Object.freeze({
      jobId: job.id,
      ...(preparationOnly ? {preparationOnly: true as const} : {}),
      resultMode: job.policy.resultMode,
      description: job.description ?? "",
      scope: job.scope,
      tags: job.tags,
      ...(job.environment === undefined ? {} : { environment: job.environment }),
      status,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: performance.now() - started,
      steps: Object.freeze(steps),
      groups,
      cleanup,
      errors: Object.freeze(errors),
      artifacts: artifacts.list(),
      resources: Object.freeze(resources.list().map(({ handle: _handle, ...resource }) => Object.freeze(resource))),
    });
  };
  return {
    async prepare() {
      const through = job.prepareThrough;
      if (through === undefined) return;
      const boundary = job.workflow.findIndex(step => through === "prepare" ? step.phase !== "prepare" : step.phase !== "prepare" && step.phase !== "build");
      await executeRange(boundary < 0 ? job.workflow.length : boundary, true);
      events.emit("JOB_PREPARED", {jobId: job.id, failed: infrastructureFailed || testFailed});
    },
    finish(options) {
      if (!completed && options?.skipExecution) {preparationOnly = true; infrastructureFailed = true;}
      return completed ??= finish();
    },
  };
}

/** 严格按 Test Job 中的顺序执行 Workflow，并统一管理结果、资源和清理。 */
export async function executeWorkflow(job: TestJob, options: WorkflowExecutionOptions = {}): Promise<ExecutedWorkflow> {
  return await createWorkflowExecution(job, options).finish();
}
