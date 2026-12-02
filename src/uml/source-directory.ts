import {readFile} from "node:fs/promises";
import path from "node:path";
import {parseEnv} from "node:util";
import {CautestError} from "../model/error.js";

/** 在构建时读取当前工程配置，避免将本机源码路径写入共享工程声明。 */
export async function sourceDirectory(
  configured: string | undefined,
  variable: "JMAKE_CTEST_KERNEL_SRC" | "JMAKE_CTEST_BUSYBOX_SRC",
  projectDir: string,
): Promise<string> {
  let value = configured ?? process.env[variable];
  if (value === undefined) {
    const file = path.join(projectDir, ".env");
    try {
      value = parseEnv(await readFile(file, "utf8"))[variable];
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) {
        throw new CautestError(`无法读取工程环境配置 ${file}`, {code: "config_error", cause: error});
      }
    }
  }
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new CautestError(`请通过 sourceDir、进程环境变量或工程 .env 提供有效的 ${variable}`, {code: "config_error"});
  }
  return path.resolve(projectDir, value);
}
