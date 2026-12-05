import {readFile} from "node:fs/promises";
import path from "node:path";
import {parseEnv} from "node:util";
import {CautestError} from "../model/error.js";

/** 准备并发数独立于编译 -j；只读取当前工程，不修改进程环境。 */
export async function prepareJobs(projectDir: string, requested?: number, configured = 3): Promise<number> {
  const validate = (value: unknown, source: string, environment = false): number => {
    const count = environment && typeof value === "string" && /^[1-9][0-9]*$/u.test(value.trim()) ? Number(value.trim()) : value;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) throw new CautestError(`${source} 必须是正安全整数`, {code: "config_error"});
    return count;
  };
  if (requested !== undefined) return validate(requested, "prepareJobs");
  if (process.env.JMAKE_CTEST_PREPARE_JOBS !== undefined) return validate(process.env.JMAKE_CTEST_PREPARE_JOBS, "进程环境变量 JMAKE_CTEST_PREPARE_JOBS", true);
  const file = path.join(projectDir, ".env");
  let value: string | undefined;
  try {value = parseEnv(await readFile(file, "utf8")).JMAKE_CTEST_PREPARE_JOBS;}
  catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw new CautestError(`无法读取工程准备并发配置 ${file}`, {code: "config_error", cause});
  }
  return value === undefined ? validate(configured, "defaults.prepareJobs") : validate(value, `${file} 中的 JMAKE_CTEST_PREPARE_JOBS`, true);
}
