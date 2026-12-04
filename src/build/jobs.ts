import {AsyncLocalStorage} from "node:async_hooks";
import {readFile} from "node:fs/promises";
import {availableParallelism} from "node:os";
import path from "node:path";
import {parseEnv} from "node:util";
import {CautestError} from "../model/error.js";

const requestJobs = new AsyncLocalStorage<number>();
function positiveJobs(value: unknown, source: string, environment = false): number {
  const jobs = environment && typeof value === "string" && /^[1-9][0-9]*$/u.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof jobs !== "number" || !Number.isSafeInteger(jobs) || jobs < 1) throw new CautestError(`${source} 必须是正安全整数`, {code: "config_error"});
  return jobs;
}
/** 只覆盖本次异步执行链；Worker 通过 Manifest 显式接收该值。 */
export function withCTestJobs<T>(jobs: number | undefined, run: () => T): T {
  return jobs === undefined ? run() : requestJobs.run(positiveJobs(jobs, "jobs"), run);
}
export const currentCTestJobs = (): number | undefined => requestJobs.getStore();

/** CTest 不回退到 JMAKE_JOBS，也不将工程 .env 写入进程环境。 */
export async function ctestBuildJobs(projectDir: string, configured?: number): Promise<number> {
  const requested = currentCTestJobs();
  if (requested !== undefined) return requested;
  if (configured !== undefined) return positiveJobs(configured, "jobs");
  let value = process.env.JMAKE_CTEST_JOBS, source = "进程环境变量 JMAKE_CTEST_JOBS";
  if (value === undefined) {
    const file = path.join(projectDir, ".env"); source = `${file} 中的 JMAKE_CTEST_JOBS`;
    try { value = parseEnv(await readFile(file, "utf8")).JMAKE_CTEST_JOBS; }
    catch (cause) {
      if (!(typeof cause === "object" && cause !== null && "code" in cause && cause.code === "ENOENT")) throw new CautestError(`无法读取工程并行度配置 ${file}`, {code: "config_error", cause});
    }
  }
  return value === undefined ? availableParallelism() : positiveJobs(value, source, true);
}
