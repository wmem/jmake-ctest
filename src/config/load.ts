import type {TestConfig} from './schema/common.js';
export interface LoadedConfig {
  readonly config: TestConfig;
  readonly path: string;
  readonly dir: string;
  readonly hash: string;
  readonly sources: readonly string[];
}

