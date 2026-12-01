import {sourceTarget} from './bridge.js';
import type {NativeCTestJobInput,McuCTestJobInput} from '../config/schema/index.js';
import type {JmakeTarget} from './types.js';
/** Original native registry/entry/compiler algorithm, published as ordinary current-request roles. */
export function nativeTarget(input:Omit<NativeCTestJobInput,'id'>&{readonly id?:string}):JmakeTarget{return sourceTarget('native',input);}
/** Original existing/command/host-simulated Firmware builder; Board creation is a runtime concern. */
export function mcuTarget(input:Omit<McuCTestJobInput,'id'|'board'>&{readonly id?:string}):JmakeTarget{return sourceTarget('mcu',input);}
