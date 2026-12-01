import {CautestError} from '../model/error.js';
import {AsyncLocalStorage} from 'node:async_hooks';
import type {JmakeContext} from './types.js';
const scope=new AsyncLocalStorage<{context:JmakeContext;products:Set<string>}>();
export const jmakeScope=()=>scope.getStore()?.context;
export const withJmakeScope=<T>(context:JmakeContext,run:()=>Promise<T>):Promise<T>=>scope.run({context,products:new Set()},run);
const signed=new WeakMap<object,object>();
/** A receipt loaded from disk cannot acquire this execution scope's in-memory confirmation. */
export function signCurrentReceipt(receipt:object,paths:readonly string[]=[]){const current=scope.getStore();if(current){signed.set(receipt,current);for(const file of paths)current.products.add(file);}}
export function isCurrentReceipt(receipt:object){const current=scope.getStore();return !!current&&signed.get(receipt)===current;}

export function assertCurrentProduct(file:string){const current=scope.getStore();if(current&&!current.products.has(file))throw new CautestError('Runtime product lacks current complete request confirmation: '+file,{code:'build_error'});}
