import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {Duplex} from 'node:stream';
import {AgentControlChannel} from '../dist/protocol/agent-channel.js';

test('共享 Agent 通道跨 SSH 字节分片保留中文和多字节字符',async()=>{
  const stream=new Duplex({read(){},write(_chunk,_encoding,callback){queueMicrotask(()=>this.push('OK\n'));callback();}});
  const control=new AgentControlChannel(stream),endpoint=control.openEndpoint('program');await endpoint.open();
  const line='+LOG:1,INFO,CASE,中文结果🙂';
  for(const byte of Buffer.from(line+'\n'))stream.push(Buffer.from([byte]));
  assert.equal(await endpoint.nextLine({timeoutMs:1000}),line);await endpoint.close();await control.close();
});

// 使用真实监督进程和隔离的加载工具验证回滚，不触碰系统模块或生产锁。
test('机器 Agent：模块逆序回滚、EOF、锁、硬超时、dirty 和拒绝关机', {timeout:30000}, async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'jmake-machine-agent-')),kit=path.resolve(import.meta.dirname,'../assets/cautest-c');
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(path.join(root,'bin'));await fs.mkdir(root+'/fake-sys');
  execFileSync('gcc',['-std=c99','-O2','-Wall','-Wextra','-Werror','-Wno-unused-function','-I'+kit+'/include','-I'+kit+'/platform/linux-kernel/include','-DMACHINE_LOCK_FILE='+JSON.stringify(root+'/lock'),'-DMACHINE_DIRTY_FILE='+JSON.stringify(root+'/dirty'),'-DMACHINE_MODULE_DIR='+JSON.stringify(root+'/fake-sys'),kit+'/agent/linux-machine/machine_agent.c','-o',root+'/agent']);
  await fs.writeFile(root+'/bin/insmod','#!/bin/sh\necho "load:$1" >> operations\nif test -f fail-after-load; then case "$1" in *beta.ko) mkdir -p fake-sys/unit_beta; exit 1;; esac; fi\nif test -f fail-load; then case "$1" in *beta.ko) exit 1;; esac; fi\n');
  await fs.writeFile(root+'/bin/rmmod','#!/bin/sh\necho "unload:$1" >> operations\nif test -f fail-unload && test "$1" = unit_beta; then exit 1; fi\nrmdir "fake-sys/$1" 2>/dev/null || true\n');
  await fs.chmod(root+'/bin/insmod',0o700);await fs.chmod(root+'/bin/rmmod',0o700);
  const hex=text=>Buffer.from(text).toString('hex');
  await fs.writeFile(root+'/catalog','build_id=unit-agent\nprogram\tprocess\tunit-program\t/bin/true\n');
  await fs.writeFile(root+'/modules','unit_alpha\t'+hex(root+'/alpha.ko')+'\nunit_beta\t'+hex(root+'/beta.ko')+'\n');
  await fs.writeFile(root+'/launch','E\tPATH\t'+hex(root+'/bin:'+process.env.PATH)+'\n');
  const boot=(await fs.readFile('/proc/sys/kernel/random/boot_id','utf8')).trim();
  function start(timeout=5000,lockTimeout=1000){
    const child=spawn(root+'/agent',[String(timeout),String(lockTimeout),os.release(),boot,'catalog'],{cwd:root,stdio:['pipe','pipe','pipe']});
    let stderr='';child.stderr.on('data',chunk=>stderr+=chunk);child.stdin.on('error',()=>{});
    const control=new AgentControlChannel(Duplex.from({readable:child.stdout,writable:child.stdin}));
    const ended=new Promise(resolve=>child.once('close',code=>{control.fail(new Error('agent closed'));resolve(code);}));
    return {child,control,ended,stderr:()=>stderr};
  }
  async function finish(agent,goodbye=true){if(goodbye)await agent.control.command('GOODBYE',line=>line==='BYE',1000);agent.child.stdin.end();const code=await agent.ended;await agent.control.close();return code;}
  const operations=async()=>String(await fs.readFile(root+'/operations','utf8')).trim().split('\n').map(line=>line.replaceAll(root+'/',''));
  const reset=()=>fs.writeFile(root+'/operations','');

  await t.test('成功后按逆序卸载，SHUTDOWN 不被分派',async()=>{
    const agent=start();await agent.control.waitReady(2000);assert.equal(await agent.control.command('SHUTDOWN',line=>line==='DENY',1000),'DENY');assert.equal(await finish(agent),0);
    assert.deepEqual(await operations(),['load:alpha.ko','load:beta.ko','unload:unit_beta','unload:unit_alpha']);
  });
  await t.test('第二个模块加载失败只卸载已经成功加载的第一个',async()=>{
    await reset();await fs.writeFile(root+'/fail-load','');const agent=start();await assert.rejects(agent.control.waitReady(2000));assert.equal(await agent.ended,1);await agent.control.close();
    assert.deepEqual(await operations(),['load:alpha.ko','load:beta.ko','unload:unit_alpha']);await assert.rejects(fs.access(root+'/dirty'));await fs.rm(root+'/fail-load');
  });
  await t.test('控制连接 EOF 后清理模块',async()=>{
    await reset();const agent=start();await agent.control.waitReady(2000);assert.equal(await finish(agent,false),0);assert.deepEqual((await operations()).slice(-2),['unload:unit_beta','unload:unit_alpha']);
  });
  await t.test('insmod 退出异常但模块已经出现时仍回滚该模块',async()=>{
    await reset();await fs.writeFile(root+'/fail-after-load','');const agent=start();await assert.rejects(agent.control.waitReady(2000));assert.equal(await agent.ended,1);await agent.control.close();
    assert.deepEqual(await operations(),['load:alpha.ko','load:beta.ko','unload:unit_beta','unload:unit_alpha']);await assert.rejects(fs.access(root+'/fake-sys/unit_beta'));await fs.rm(root+'/fail-after-load');
  });
  await t.test('目标机锁由监督进程持有，冲突不触发模块装载',async()=>{
    await reset();const first=start();await first.control.waitReady(2000);const second=start(5000,40);await assert.rejects(second.control.waitReady(2000));assert.equal(await second.ended,1);assert.match(second.stderr(),/目标机忙/);await second.control.close();assert.equal(await finish(first),0);assert.equal((await operations()).filter(line=>line.startsWith('load:')).length,2);
  });
  await t.test('等待目标机锁时控制连接关闭，不在后台继续等待和加载',async()=>{
    await reset();const first=start();await first.control.waitReady(2000);const second=start(5000,5000);second.child.stdin.end();
    let timer;const exited=await Promise.race([second.ended,new Promise(resolve=>{timer=setTimeout(()=>resolve(undefined),1000);})]);clearTimeout(timer);
    if(exited===undefined){second.child.kill('SIGTERM');await second.ended;}
    await second.control.close();assert.equal(await finish(first),0);assert.equal(exited,1);assert.equal((await operations()).filter(line=>line.startsWith('load:')).length,2);
  });
  await t.test('客户端保持连接时硬超时仍清理并释放锁',async()=>{
    await reset();const agent=start(250);await agent.control.waitReady(2000);assert.equal(await agent.ended,1);agent.child.stdin.end();await agent.control.close();assert.deepEqual((await operations()).slice(-2),['unload:unit_beta','unload:unit_alpha']);
    const next=start();await next.control.waitReady(2000);assert.equal(await finish(next),0);
  });
  await t.test('卸载失败标记 dirty，后续会话拒绝继续',async()=>{
    await reset();await fs.writeFile(root+'/fail-unload','');const agent=start();await agent.control.waitReady(2000);assert.equal(await finish(agent),1);await fs.access(root+'/dirty');
    const before=await operations(),next=start();await assert.rejects(next.control.waitReady(2000));assert.equal(await next.ended,1);assert.match(next.stderr(),/上次模块清理失败/);await next.control.close();assert.deepEqual(await operations(),before);
  });
});
