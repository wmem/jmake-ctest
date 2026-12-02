import { access, readFile, stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { executeRun, writeRunDirectory } from "../../dist/config/index.js";

const SOURCE_REQUIREMENTS = Object.freeze([
  Object.freeze({ name: "JMAKE_CTEST_KERNEL_SRC", key: "kernelSource", files: Object.freeze(["Makefile", "arch/um/Kconfig"]) }),
  Object.freeze({ name: "JMAKE_CTEST_BUSYBOX_SRC", key: "busyboxSource", files: Object.freeze(["Makefile"]) }),
]);
const repository = fileURLToPath(new URL("../../", import.meta.url));

async function sourceProblems(requirement, configured, projectDir) {
  if (typeof configured !== "string" || configured.trim().length === 0 || configured.includes("\0")) {
    return [{ name: requirement.name, reason: "请通过接口、进程环境变量或工程 .env 指定源码" }];
  }
  const sourceDir = path.resolve(projectDir, configured);
  try {
    if (!(await stat(sourceDir)).isDirectory()) return [{ name: requirement.name, path: sourceDir, reason: "不是目录" }];
    for (const file of requirement.files) await access(path.join(sourceDir, file));
    return [];
  } catch (error) {
    return [{
      name: requirement.name,
      path: sourceDir,
      reason: error instanceof Error ? error.message : String(error),
    }];
  }
}

/** 检查真实 UML 验收所需的源码树；不使用机器私有默认路径。 */
export async function inspectUmlPrerequisites(environment = process.env, projectDir = repository, configured = {}) {
  let dotenv = {};
  // 与产品配置相同：只有上层没有提供该路径时才读取 .env。
  if (SOURCE_REQUIREMENTS.some((item) => configured[item.key] === undefined && environment[item.name] === undefined)) {
    try { dotenv = parseEnv(await readFile(path.join(projectDir, ".env"), "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const sources = Object.fromEntries(SOURCE_REQUIREMENTS.map((item) => [item.key, configured[item.key] ?? environment[item.name] ?? dotenv[item.name]]));
  const problems = (await Promise.all(SOURCE_REQUIREMENTS.map((item) => sourceProblems(item, sources[item.key], projectDir)))).flat();
  if (problems.length > 0) return Object.freeze({ ok: false, problems: Object.freeze(problems) });
  return Object.freeze({
    ok: true,
    kernelSource: path.resolve(projectDir, sources.kernelSource),
    busyboxSource: path.resolve(projectDir, sources.busyboxSource),
  });
}

export function reportBlockedUml(prerequisites, command) {
  const report = {
    schemaVersion: 1,
    status: "BLOCKED",
    code: "uml_prerequisites_missing",
    command,
    problems: prerequisites.problems,
    required: ["JMAKE_CTEST_KERNEL_SRC=<Linux source tree>", "JMAKE_CTEST_BUSYBOX_SRC=<BusyBox source tree>"],
  };
  process.stderr.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = 77;
}

/** 从真实源码构建；多个临时消费工程共享插件构建缓存，不需要预先编译的客体。 */
export function umlEnvironmentInput(prerequisites) {
  const cache = { directory: path.join(repository, "build/.ctest/cache") };
  const jobs = availableParallelism();
  return {
    kernel: { sourceDir: prerequisites.kernelSource, arch: "um", jobs, cache, timeoutMs: 20 * 60_000 },
    busybox: { sourceDir: prerequisites.busyboxSource, jobs, cache, timeoutMs: 10 * 60_000 },
    moduleDefaults: { jobs, timeoutMs: 5 * 60_000 },
    machine: { memory: "192M", readyTimeoutMs: 60_000, startTimeoutMs: 90_000 },
  };
}

/** 执行真实 UML Job，持久化标准结果目录并只向 stdout 输出紧凑摘要。 */
export async function executeRealUml(config, project) {
  const root = path.join(project, "build/.ctest");
  const resultRoot = path.join(root, "results");
  const run = await executeRun({ ...config, defaults: {
    ...config.defaults,
    cacheDir: path.join(root, "cache"),
    workDir: path.join(root, "work"),
    generatedDir: path.join(root, "generated"),
  } }, {
    configDir: project,
    resultDir: resultRoot,
    output(channel, value) { process.stderr.write(`[${channel}] ${value}`); },
  });
  const resultDir = await writeRunDirectory(run, resultRoot);
  const summary = {
    schemaVersion: run.schemaVersion,
    runId: run.id,
    status: run.status,
    resultDir,
    jobs: run.jobs.map((job) => ({
      id: job.jobId,
      status: job.status,
      groups: job.groups.length,
      cases: job.groups.flatMap((group) => group.cases).length,
      artifacts: job.artifacts.map((artifact) => `${artifact.kind}:${artifact.name}`),
    })),
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (run.status !== "SUCCESS") process.exitCode = run.status === "FAIL" ? 1 : 2;
}
