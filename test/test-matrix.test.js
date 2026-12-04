import assert from 'node:assert/strict';
import test from 'node:test';
import {defineStep, selectJobs, testConfig, testJob} from '../dist/config/index.js';
import {runCli} from '../dist/runtime/cli.js';
const workflow=[defineStep({kind:'guard',phase:'run',execute(){throw Error('查询不能执行');}})];
const make=(id,scope='regression',environment)=>testJob({id,scope,...(environment===undefined?{}:{environment}),tags:['ccc',id==='common'?'aaa':'bbb'],workflow});
const jobs=[make('common','smoke'),make('host','regression','host'),make('board','regression','board'),make('full','full','board')];
const policy={defaultEnvironment:'host'};
const ids=input=>selectJobs(jobs,input).map(job=>job.id);
function io(){let stdout='',stderr='';return {streams:{stdout:{write(s){stdout+=s;}},stderr:{write(s){stderr+=s;}}},output:()=>({stdout,stderr})};}
const loadedConfig={config:testConfig({jobs,selection:policy}),path:'/tmp/classification.js',dir:'/tmp',hash:'fixture',sources:[]};

test('未声明环境的 Job 始终匹配；缺省只运行通用 Job，项目默认环境持续保护显式 ID',()=>{
  assert.deepEqual(ids({}),['common']);
  assert.deepEqual(ids({policy}),['common','host']);
  assert.deepEqual(ids({policy,selectors:['board']}),[]);
  assert.deepEqual(ids({selectors:['board']}),[]);
  assert.deepEqual(ids({policy,scope:'full'}),['common','host']);
  assert.deepEqual(ids({policy,selectors:['full'],environment:'board'}),['full']);
});

test('环境 OR、全部环境与跨维 AND；合法但无对应实例的环境也匹配通用 Job',()=>{
  assert.deepEqual(ids({environment:'host|board'}),['common','host','board']);
  assert.deepEqual(ids({environment:'*'}),['common','host','board']);
  assert.deepEqual(ids({environment:'*',scope:'full'}),['common','host','board','full']);
  assert.deepEqual(ids({environment:'unregistered'}),['common']);
  assert.deepEqual(ids({selectors:['*'],environment:'board',scope:'regression',tags:['bbb','ccc']}),['board']);
});

test('默认环境与 CLI 共用 OR 和全选语义，CLI 替换默认选择并保留范围和通用 Job',()=>{
  for(const expression of ['host','host|board','board|host|host','*','unregistered']) {
    const selection={defaultEnvironment:expression},config=testConfig({jobs,selection});
    assert.equal(config.selection.defaultEnvironment,expression);
    for(const filters of [{},{scope:'full'},{selectors:['board']},{selectors:['*'],scope:'regression',tags:['bbb','ccc']}]) {
      assert.deepEqual(ids({...filters,policy:config.selection}),ids({...filters,environment:expression}),JSON.stringify({expression,filters}));
    }
    assert.deepEqual(ids({policy:selection,environment:'host'}),['common','host']);
    assert.deepEqual(ids({policy:selection,environment:'board'}),['common','board']);
    assert.deepEqual(ids({policy:selection,environment:'unregistered'}),['common']);
  }
  assert.deepEqual(ids({policy:{defaultEnvironment:'host|board|host'}}),['common','host','board']);
  assert.deepEqual(ids({policy:{defaultEnvironment:'*'},scope:'full'}),['common','host','board','full']);
});

test('默认环境拒绝非法表达式、数组和旧集合；Job 环境仍是单个名称',()=>{
  for(const selection of [null,[],{defaultEnvironment:[]},
    {defaultEnvironments:['host']},{collections:{smoke:[]}},{extra:true}]) {
    assert.throws(()=>testConfig({jobs,selection}),{code:'config_error'});
  }
  for(const expression of [null,1,'',' ','host|','|host','host||board','*|host','host|*','*|*','a*','a..b','host,board','host |board','a'.repeat(129)]) {
    const selection={defaultEnvironment:expression};
    assert.throws(()=>testConfig({jobs,selection}),{code:'config_error'},String(expression));
    assert.throws(()=>selectJobs([],{policy:selection,environment:'host'}),{code:'config_error'},String(expression));
    assert.throws(()=>selectJobs([],{environment:expression}),{code:'config_error'},String(expression));
  }
  for(const environment of ['host|board','*'])assert.throws(()=>make('invalid','regression',environment),{code:'config_error'});
});

test('默认环境表达式贯穿 list/plan/describe，CLI 选择覆盖默认值',async()=>{
  for(const defaultEnvironment of ['host|board|host','*'])for(const command of ['list','plan','describe']) {
    const loaded={...loadedConfig,config:testConfig({jobs,selection:{defaultEnvironment}})};
    for(const [args,wanted]of [[[],['common','host','board']],[['--env','board'],['common','board']],[['--scope','full'],['common','host','board','full']]]) {
      const stream=io();assert.equal(await runCli([command,...args,'--json'],stream.streams,{loadedConfig:loaded}),0,stream.output().stderr);
      const result=JSON.parse(stream.output().stdout),selected=command==='describe'?result.jobs:result;assert.deepEqual(selected.map(job=>job.id),wanted);
    }
  }
});

test('list/plan 使用统一分类选择并保留元数据，查询不执行 Workflow',async()=>{
  for(const command of ['list','plan']) {
    const stream=io();assert.equal(await runCli([command,'--scope','full','--env','host|board','--tags','aaa|bbb','--tags','ccc','--json'],stream.streams,{loadedConfig}),0,stream.output().stderr);
    const planned=JSON.parse(stream.output().stdout);assert.deepEqual(planned.map(job=>job.id),['common','host','board','full']);
    assert.equal(planned[2].environment,'board');assert.equal(planned[3].scope,'full');
    assert.equal('level' in planned[0],false);assert.equal('collections' in planned[0],false);
  }
});

test('重复 scope/env、残缺表达式和旧参数返回配置错误，空选择返回4',async()=>{
  for(const args of [['--scope','smoke','--scope','full'],['--env','host','--env','board'],['--scope','wrong'],['--tags','aaa||bbb'],['--env','*|host'],
    ['--level','unit'],['--tag','ccc'],['--collection','smoke'],['--environment','host'],['--scope'],['--tags'],['--env']]) {
    const stream=io();assert.equal(await runCli(['list',...args,'--json'],stream.streams,{loadedConfig}),3,JSON.stringify(args)+stream.output().stderr);
  }
  for(const command of ['run','list','plan']) {const stream=io();assert.equal(await runCli([command,'board','--json'],stream.streams,{loadedConfig}),4);}
});

// 各种入口在构造阶段即拒绝旧分类，不得由字段投影静默丢弃。
test('所有标准和 Artifact Factory 统一分类默认值并拒绝旧字段',async()=>{
  const api=await import('../dist/config/index.js');
  const kernelEnvironment=api.umlKernelEnvironment({kernel:{sourceDir:'linux'},busybox:{sourceDir:'busybox'}});
  const provider={async build(){throw Error('构造不得取得产物');}};
  const factories=[
    [api.testJob,{workflow}],
    [api.nativeCTestJob,{tests:['test.c']}],
    [api.kernelCTestJob,{kernelEnvironment,tests:['test.c']}],
    [api.driverAbiCTestJob,{kernelEnvironment,drivers:[{name:'driver',sourceDir:'driver',output:'driver.ko'}],guest:{tests:['test.c']}}],
    [api.mcuCTestJob,{firmware:{kind:'existing',file:'firmware'}}],
    [api.scriptSystemTestJob,{file:'system.mjs'}],
    [api.nativeArtifactJob,{provider,artifact:{target:'tests'}}],
    [api.mcuArtifactJob,{provider,artifact:{target:'firmware'}}],
    [api.kernelArtifactJob,{kernelEnvironment,provider,artifact:{target:'module'}}],
    [api.driverArtifactJob,{kernelEnvironment,provider,drivers:[{target:'driver'}],guest:{target:'guest'}}],
  ];
  for(const [factory,input] of factories){
    const value={id:'metadata',...input};
    const job=factory(value);assert.equal(job.scope,'regression',factory.name);assert.deepEqual(job.tags,[],factory.name);
    const custom=factory({...value,scope:'release',tags:['aaa','ccc'],environment:'board'});
    assert.equal(custom.scope,'release');assert.deepEqual(custom.tags,['aaa','ccc']);assert.equal(custom.environment,'board');
    for(const old of [{level:'unit'},{collections:['smoke']},{testEnvironment:'board'}])assert.throws(()=>factory({...value,...old}),{code:'config_error'},factory.name);
  }
  assert.throws(()=>api.kernelCTestJob({id:'old-env',environment:kernelEnvironment,tests:['test.c']}),{code:'config_error'});
  assert.throws(()=>api.driverAbiCTestJob({id:'old-env',environment:kernelEnvironment,drivers:[{name:'d',sourceDir:'d',output:'d.ko'}],guest:{tests:['test.c']}}),{code:'config_error'});
});

test('describe Glob 与分类空选择共享语义，preset 描述也校验非法范围',async()=>{
  for(const [args,expected,wanted] of [
    [['describe','h*','--json'],0,'host'],
    [['describe','host','--scope','smoke','--json'],4],
    [['describe','nativeCTestJob','--scope','invalid','--json'],3],
    [['describe','nativeCTestJob','--json'],0],
  ]){const stream=io();assert.equal(await runCli(args,stream.streams,{loadedConfig}),expected,stream.output().stderr);if(wanted)assert.equal(JSON.parse(stream.output().stdout).jobs[0].id,wanted);}
  const api=await import('../dist/config/index.js');
  assert.throws(()=>api.nativeArtifactJob({id:'typo',artifact:{target:'tests'},provider:{async build(){}},unexpectedField:true}),{code:'config_error'});
});

test('旧 SDK 全局标记不能让旧环境字段或缺失 scope 混入新分类',()=>{
  const {scope,...common}=jobs[0];
  for(const invalid of [{...common,level:'unit',testEnvironment:'board'}, {...common}, {...jobs[0],tags:undefined}, {...jobs[0],environment:{kernel:{}}}]) {
    assert.throws(()=>testConfig({jobs:[invalid]}),{code:'config_error'});
    assert.throws(()=>selectJobs([invalid]),{code:'config_error'});
  }
});
