import assert from 'node:assert/strict';
import test from 'node:test';
import {defineStep, selectJobs, testJob} from '../dist/config/index.js';

let executed = 0;
const workflow = [defineStep({kind:'selection',phase:'run',execute(){executed++;}})];
const jobs = [
  testJob({id:'smoke.boot',scope:'smoke',tags:['aaa','ccc'],workflow}),
  testJob({id:'regression.math',tags:['bbb','ccc'],workflow}),
  testJob({id:'release.upgrade',scope:'release',tags:['aaa'],workflow}),
  testJob({id:'full.stress',scope:'full',tags:['ccc','aa*'],workflow}),
  testJob({id:'smoke.disabled',scope:'smoke',enabled:false,workflow}),
];
const ids = (input={}) => selectJobs(jobs,input).map(job=>job.id);

test('scope 单值逐级包含；没有 ID 时默认 regression，显式 ID/Glob 不受隐式 scope 限制',()=>{
  assert.deepEqual(ids(),['smoke.boot','regression.math']);
  for(const [scope,wanted] of [['smoke',1],['regression',2],['release',3],['full',4]]) {
    assert.deepEqual(ids({scope}),jobs.slice(0,wanted).map(job=>job.id));
  }
  assert.deepEqual(ids({selectors:['release.upgrade']}),['release.upgrade']);
  assert.deepEqual(ids({selectors:['*']}),jobs.slice(0,4).map(job=>job.id));
  assert.deepEqual(ids({selectors:['release.*'],scope:'regression'}),[]);
});

test('ID/Glob 之间 OR、维度之间 AND，重叠选择不重复执行',()=>{
  assert.deepEqual(ids({selectors:['smoke.*','release.*','release.upgrade','release.*']}),['smoke.boot','release.upgrade']);
  assert.deepEqual(ids({selectors:['*'],scope:'release',tags:['ccc']}),['smoke.boot','regression.math']);
  const result=selectJobs(jobs,{selectors:['smoke.*','smoke.boot']});
  assert.equal(result[0],jobs[0]);assert.equal(result.length,1);assert(Object.isFrozen(result));
  assert.equal(executed,0);
});

test('tags 参数内 OR、重复参数之间 AND，精确匹配且不解释逗号或通配符',()=>{
  assert.deepEqual(ids({selectors:['*'],tags:['aaa|bbb']}),['smoke.boot','regression.math','release.upgrade']);
  assert.deepEqual(ids({selectors:['*'],tags:['aaa|bbb','ccc']}),['smoke.boot','regression.math']);
  assert.deepEqual(ids({selectors:['*'],tags:['aaa','bbb']}),[]);
  assert.deepEqual(ids({selectors:['*'],tags:['aa*']}),['full.stress']);
  assert.deepEqual(ids({selectors:['*'],tags:['aaa,bbb']}),[]);
  assert.deepEqual(ids({tags:['AAA']}),[]);
});

test('分类默认值与输入不可变，disabled 只有查询可见',()=>{
  const job=testJob({id:'defaults',workflow});
  assert.equal(job.scope,'regression');assert.deepEqual(job.tags,[]);assert.equal(job.environment,undefined);
  assert.deepEqual(ids({selectors:['smoke.disabled']}),[]);
  assert.deepEqual(ids({selectors:['smoke.disabled'],includeDisabled:true}),['smoke.disabled']);
  const before=JSON.stringify(jobs),input=Object.freeze({selectors:Object.freeze(['*']),tags:Object.freeze(['aaa|bbb'])});
  selectJobs(jobs,input);assert.equal(JSON.stringify(jobs),before);assert.equal(executed,0);
});

test('空注册表也验证非法参数；旧筛选字段明确拒绝',()=>{
  for(const input of [null,[],{extra:true},{includeDisabled:1},{scope:null},{scope:'unit'},{scope:'REGRESSION'},{scope:'smoke|regression'},
    {selectors:[1]},{selectors:['']},{tags:'aaa'},{tags:['aaa||bbb']},{tags:['|aaa']},{tags:['aaa|']},{tags:[' ']},
    {environment:null},{environment:''},{environment:'A||B'},{environment:'*|A'},{environment:'a*'},
    {levels:['unit']},{collections:['smoke']},{environments:['host']}]) {
    assert.throws(()=>selectJobs([],input),{code:'config_error'},JSON.stringify(input));
  }
});
