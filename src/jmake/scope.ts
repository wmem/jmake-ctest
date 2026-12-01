import {AsyncLocalStorage} from 'node:async_hooks';
import type {JmakeContext} from './types.js';
const scope=new AsyncLocalStorage<JmakeContext>();
export const jmakeScope=()=>scope.getStore();
export const withJmakeScope=<T>(context:JmakeContext,run:()=>Promise<T>):Promise<T>=>scope.run(context,run);
