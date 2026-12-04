import {CautestError} from "../model/error.js";

/** 保留精确值：不拆逗号，不去掉名称两侧的空白。 */
export function alternatives(value: unknown, label: string): readonly string[] {
  if (typeof value !== "string" || !value.trim()) throw new CautestError(`${label} 必须是非空字符串`, {code: "config_error"});
  const parts = value.split("|");
  if (parts.some(part => !part.trim())) throw new CautestError(`${label} 的 | 两侧必须有值`, {code: "config_error"});
  return parts;
}

/** 默认环境和 CLI 共用选择语法；单个 Job 的 environment 仍是环境名。 */
export function environmentSelection(value: unknown, label: string): readonly string[] {
  const names = alternatives(value, label);
  if (names.includes("*") && names.length !== 1) throw new CautestError(`${label} '*' 必须单独使用`, {code: "config_error"});
  for (const name of names) {
    if (name !== "*" && (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(name) || name.includes(".."))) throw new CautestError(`${label} 无效: ${name}`, {code: "config_error"});
  }
  return names;
}
