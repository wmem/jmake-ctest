import type {TestJob} from "../config/schema/common.js";
import type {RunExecutionOptions} from "../result/run.js";
import {createWorkflowExecution, PreparationCancelled, type ExecutedWorkflow, type WorkflowExecution, type WorkflowExecutionOptions} from "./engine.js";

interface ScheduledJob {
  readonly controller: AbortController;
  readonly execution: WorkflowExecution;
  readonly prepared: Promise<void>;
  finished: boolean;
}

/** 仅准备前缀跨 Job 并发；执行、Collect 与 Cleanup 始终按选择顺序推进。 */
export async function executeScheduledJobs(jobs: readonly TestJob[], capacity: number, options: {
  readonly signal?: AbortSignal;
  readonly failFast?: boolean;
  readonly onJob?: RunExecutionOptions["onJob"];
  readonly context: (job: TestJob, signal: AbortSignal | undefined) => WorkflowExecutionOptions;
}): Promise<ExecutedWorkflow[]> {
  const results: ExecutedWorkflow[] = [];
  const record = (result: ExecutedWorkflow) => {
    results.push(result);
    options.onJob?.({type: "END", jobId: result.jobId, status: result.status, durationMs: result.durationMs, result});
  };
  const failed = (result: ExecutedWorkflow) => options.failFast && (result.status === "ERROR" || result.status === "FAIL");
  let cursor = 0;
  while (cursor < jobs.length && !options.signal?.aborted) {
    const job = jobs[cursor]!;
    if (job.prepareThrough === undefined) {
      options.onJob?.({type: "START", jobId: job.id});
      const result = await createWorkflowExecution(job, options.context(job, options.signal)).finish();
      record(result); cursor++;
      if (failed(result)) break;
      continue;
    }
    // 未声明提前准备的 Job 是顺序屏障，不能跨过它开始后续工作。
    let end = cursor;
    while (end < jobs.length && jobs[end]!.prepareThrough !== undefined) end++;
    const pending = new Map<number, ScheduledJob>();
    let next = cursor, active = 0, stopped = false;
    const pump = () => {
      while (!stopped && !options.signal?.aborted && active < capacity && next < end) {
        const index = next++, job = jobs[index]!, controller = new AbortController();
        const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
        options.onJob?.({type: "START", jobId: job.id});
        const execution = createWorkflowExecution(job, options.context(job, signal));
        active++;
        const prepared = execution.prepare().finally(() => {active--; pump();});
        void prepared.catch(() => {});
        pending.set(index, {controller, execution, prepared, finished: false});
      }
    };
    pump();
    try {
      for (; cursor < end; cursor++) {
        const current = pending.get(cursor);
        if (!current || options.signal?.aborted) break;
        await current.prepared;
        if (options.signal?.aborted) break;
        const result = await current.execution.finish();
        current.finished = true; record(result);
        if (failed(result)) {stopped = true; break;}
      }
    } finally {
      stopped = true;
      // 先通知所有准备任务停止，再逐个等待并收尾；不让后台任务逃逸出 Run。
      for (const item of pending.values()) if (!item.finished) item.controller.abort(new PreparationCancelled("提前准备已停止"));
      for (const item of pending.values()) if (!item.finished) {
        await item.prepared;
        const result = await item.execution.finish({skipExecution: true});
        item.finished = true; record(result);
      }
    }
    if ((stopped && cursor < end) || options.signal?.aborted) break;
  }
  return results;
}
