const test=require('node:test');
const assert=require('node:assert/strict');
const {createModelGateway}=require('../natural_language/model-gateway');
const {createLocalController}=require('../natural_language/local-controller');
const bundle={fingerprint:'snapshot',payload:{sources:[{id:'S1',name:'f',facts:{signature:'(value: int) -> str',actions:[]}}],structure:[],limitations:[]}};
const result={summaries:[{source:'S1',english:'Convert the value.',korean:'값을 변환합니다.'}]};
function adapter(id='test-model'){
 return {id,version:'1',name:'Test model',summarize:async()=>structuredClone(result)};
}
test('summary/chat routes can use independent adapters; unsupported chat never falls back to CodeT5',async()=>{
 const summary=adapter(),chat={id:'conversation',version:'2',chat:async r=>({text:'Answer',sourceIds:[r.sources[0].id]})};
 const gateway=createModelGateway({providers:[summary,chat],summaryProvider:summary.id,chatProvider:chat.id});
 assert.equal(gateway.describe().capabilities.chat,false);
 assert.equal(gateway.describe('chat').id,'conversation');
 assert.deepEqual(await gateway.summarize({bundle}),result);
 assert.deepEqual(await gateway.chat({sources:[{id:'F1'}]}),{text:'Answer',sourceIds:['F1']});
 await assert.rejects(createModelGateway({providers:[summary],summaryProvider:summary.id}).chat({sources:[]}),/대화용 모델/);
});
test('provider/version/device identity isolates cache and rejects invented evidence or stale responses',async()=>{
 const p=adapter();p.cacheKey=r=>r.preference;
 const gateway=createModelGateway({providers:[p],summaryProvider:p.id,chatProvider:p.id});
 assert.notEqual(gateway.cacheKey('summarize',{model:'base',preference:'cpu'}),gateway.cacheKey('summarize',{model:'base',preference:'cuda'}));
 const other=adapter('other');
 assert.notEqual(gateway.cacheKey('summarize',{}),createModelGateway({providers:[other],summaryProvider:other.id}).cacheKey('summarize',{}));
 p.summarize=async()=>({summaries:[{source:'made-up',english:'text'}]});
 await assert.rejects(gateway.summarize({bundle}),/출처/);
 p.summarize=async()=>({summaries:[{source:'S1',english:42}]});
 await assert.rejects(gateway.summarize({bundle}),/출처/);
 p.chat=async()=>({text:'Answer',sourceIds:['made-up']});
 await assert.rejects(gateway.chat({sources:[{id:'S1'}]}),/근거 ID/);
 const controller=new AbortController();
 p.summarize=async()=>{controller.abort();return result;};
 await assert.rejects(gateway.summarize({bundle,signal:controller.signal}),/취소/);
});
test('controller runs a replacement adapter, retains structured facts, and reuses only matching cached results',async()=>{
 let calls=0,device='cpu';const messages=[];
 const p=adapter();p.summarize=async()=>{calls++;return structuredClone(result);};
 const gateway=createModelGateway({providers:[p],summaryProvider:p.id});
 const vscode={workspace:{isTrusted:true,getConfiguration:()=>({get:(name,fallback)=>name==='localDevice'?device:fallback})}};
 const controller=createLocalController({vscode,context:{},root:'unused',folder:{uri:'unused'},post:m=>messages.push(m),openSource:async()=>{},getData:()=>({nodes:[{id:'F1'}]}),isBusy:()=>false},
  {gateway,build:async()=>bundle,check:async()=>{}});
 await controller.handle({type:'roleLocalPrepare',id:'F1'});
 const preview=messages.at(-1);assert.equal(preview.state,'preview');assert.equal(preview.providerName,'Test model');
 assert.equal(preview.sources[0].facts.signature,'(value: int) -> str');
 await controller.handle({type:'roleLocalGenerate',id:'F1',token:preview.token});
 assert.equal(messages.at(-1).state,'complete');assert.equal(calls,1);
 await controller.handle({type:'roleLocalPrepare',id:'F1'});
 assert.equal(messages.at(-1).cached,true);
 device='cuda';await controller.handle({type:'roleLocalPrepare',id:'F1'});
 assert.equal(messages.at(-1).state,'preview');assert.notEqual(messages.at(-1).token,preview.token);
 device='cpu';await controller.handle({type:'roleLocalGenerate',id:'F1',token:messages.at(-1).token});
 assert.match(messages.at(-1).text,/설정이 변경/);assert.equal(calls,1);
 controller.dispose();
});
test('default adapter preserves existing CodeT5 runtime routing and does not claim chat support',()=>{
 const {createDefaultModelGateway}=require('../natural_language/model-adapters');
 const gateway=createDefaultModelGateway(),options={context:{globalStorageUri:{fsPath:'/tmp/knitcode-adapter-test'}},model:'base',preference:'cpu'};
 assert.equal(gateway.describe().id,'codet5');assert.equal(gateway.describe().capabilities.chat,false);
 assert.match(gateway.cacheKey('summarize',options),/cpu/);
 assert.equal(gateway.installation(options).setupAvailable,true);
});
