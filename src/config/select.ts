import { CautestError } from "../model/error.js";
import { globMatcher } from "../pattern/glob.js";
import type { TestJob, TestScope, TestSelectionPolicy } from "./schema/common.js";
import { normalizeSelectionPolicy, testScopes, validateJobClassification } from "./define.js";

/** Job 分类选择；不会展开、修改或执行 Workflow，也不参与 Suite/Case 选择。 */
export interface JobSelectionInput {
  /** 多个 Job ID/Glob 之间 OR；显式提供后不施加隐式 scope。 */
  readonly selectors?: readonly string[];
  /** 包含本级与更小范围；没有 ID/Glob 时默认 regression。 */
  readonly scope?: TestScope;
  /** 每个字符串以 | 表达 OR，数组元素之间 AND；Tag 精确匹配。 */
  readonly tags?: readonly string[];
  /** 单个环境表达式，| 表达 OR，单独的 * 表示全部环境。 */
  readonly environment?: string;
  /** 仅供查询包含 disabled Job；执行时必须为 false。 */
  readonly includeDisabled?: boolean;
  readonly policy?: TestSelectionPolicy;
}

const fields = new Set(["selectors", "scope", "tags", "environment", "includeDisabled", "policy"]);
function fail(message: string): never { throw new CautestError(message, {code: "config_error"}); }
function strings(value: unknown, label: string): readonly string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== "string" || !item.trim())) fail(`${label} 必须是非空字符串数组`);
  return value as readonly string[];
}

/** 不拆逗号、不把 Tag 当 Glob，也不把未知环境名称扩大为全部环境。 */
function alternatives(value: unknown, label: string): readonly string[] {
  if (typeof value !== "string" || !value.trim()) fail(`${label} 必须是非空字符串`);
  const parts = value.split("|");
  if (parts.some(part => !part.trim())) fail(`${label} 的 | 两侧必须有值`);
  return parts;
}

export function selectJobs(jobs: readonly TestJob[], input: JobSelectionInput = {}): readonly TestJob[] {
  if (typeof input !== "object" || input === null || Array.isArray(input)) fail("Job selection 必须是对象");
  const unknown = Object.keys(input).filter(field => !fields.has(field));
  if (unknown.length) fail(`Job selection 包含未知字段: ${unknown.join(", ")}`);
  if (input.includeDisabled !== undefined && typeof input.includeDisabled !== "boolean") fail("includeDisabled 必须是布尔值");
  if (input.scope !== undefined && !testScopes.includes(input.scope)) fail(`--scope 无效: ${String(input.scope)}`);
  const matchers = strings(input.selectors, "selectors").map(selector => globMatcher(selector));
  const scope = input.scope ?? (matchers.length ? undefined : "regression");
  const groups = strings(input.tags, "tags").map(value => alternatives(value, "--tags"));
  const policy = normalizeSelectionPolicy(input.policy);
  const configuredEnvironment = input.environment === undefined ? policy?.defaultEnvironment : input.environment;
  const environments = configuredEnvironment === undefined ? [] : alternatives(configuredEnvironment, "--env");
  if (environments.includes("*") && environments.length !== 1) fail("--env '*' 必须单独使用");
  for (const name of environments) {
    if (name !== "*" && (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(name) || name.includes(".."))) fail(`--env 无效: ${name}`);
  }
  const selected = new Set<string>();
  for (const job of jobs) validateJobClassification(job);
  return Object.freeze(jobs.filter(job => {
    if ((!job.enabled && !input.includeDisabled) || selected.has(job.id)) return false;
    if (matchers.length && !matchers.some(match => match(job.id))) return false;
    if (scope !== undefined && testScopes.indexOf(job.scope) > testScopes.indexOf(scope)) return false;
    if (!groups.every(group => group.some(tag => job.tags.includes(tag)))) return false;
    if (job.environment !== undefined && !environments.includes("*") && !environments.includes(job.environment)) return false;
    selected.add(job.id);
    return true;
  }));
}
