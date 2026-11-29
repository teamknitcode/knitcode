const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {localEndpoint,createOllamaChatAdapter}=require('../natural_language/ollama-chat');
const {createModelGateway}=require('../natural_language/model-gateway');
const {createChatController}=require('../natural_language/chat-controller');
const bundle={sources:[{id:'E1',kind:'code',title:'target',text:'def target(): pass',nodeId:'F1',file:'main.py',start:1,end:1}],snapshots:{'main.py':'digest'},label:'target'};
test('local endpoints cannot send context to a non-loopback server',()=>{
 assert.equal(localEndpoint('http://localhost:11434').hostname,'127.0.0.1');
 for(const url of ['https://127.0.0.1:11434','http://0.0.0.0:11434','http://example.com','http://localhost.example.com','http://user:pass@127.0.0.1','http://127.0.0.1/api','http://127.0.0.1/?redirect=x'])assert.throws(()=>localEndpoint(url));
});
test('Ollama transport uses local structured output, validates installed model, and aborts requests',async t=>{
 const requests=[];let delay=false,missing=false;
 const server=http.createServer((req,res)=>{let body='';req.on('data',d=>body+=d);req.on('end',()=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/api/tags')return res.end(JSON.stringify({models:missing?[]:[{name:'test:local'}]}));
  requests.push(JSON.parse(body));const reply=()=>res.end(JSON.stringify({done:true,message:{content:JSON.stringify({text:'로컬 답변',sourceIds:['E1']})}}));
  if(delay)setTimeout(reply,100);else reply();
 });});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const adapter=createOllamaChatAdapter(()=>({endpoint:`http://127.0.0.1:${server.address().port}`,model:'test:local',timeout:3000}));
 const gateway=createModelGateway({providers:[adapter],chatProvider:adapter.id});
 assert.equal((await gateway.chat({sources:bundle.sources,messages:[{role:'user',content:'질문'}]})).text,'로컬 답변');
 assert.equal(requests[0].stream,false);assert.equal(requests[0].think,false);
 assert.deepEqual(requests[0].format.properties.sourceIds.items.enum,['E1']);
 missing=true;await assert.rejects(adapter.status(),/모델이 없습니다/);assert.equal(requests.length,1);missing=false;
 delay=true;const controller=new AbortController();const pending=gateway.chat({sources:bundle.sources,messages:[],signal:controller.signal});
 setTimeout(()=>controller.abort(),20);await assert.rejects(pending,/취소/);
});
function setup(deps={}){
 const events=[],opened=[],data={nodes:[{id:'F1'}]};let generate=async()=>({text:'답변',sourceIds:['E1']});
 const adapter={id:'test',version:'1',chat:request=>generate(request),status:async()=>({model:'test'})};
 const gateway=createModelGateway({providers:[adapter],chatProvider:'test'});
 const controller=createChatController({vscode:{workspace:{isTrusted:true}},root:'unused',getData:()=>data,isBusy:()=>false,gateway,adapter,post:m=>events.push(m),openSource:async(...args)=>opened.push(args)},
  {build:async()=>bundle,check:async()=>{},...deps});
 return{controller,events,opened,setGenerate:fn=>{generate=fn;}};
}
test('conversation retains follow-up context and maps citation IDs to verified source actions',async()=>{
 let history;
 const t=setup();t.setGenerate(async request=>{history=request.messages;return{text:'답변',sourceIds:['E1']};});
 await t.controller.handle({type:'chatAsk',question:'첫 질문',selection:{nodeId:'F1'}});
 const first=t.events.at(-1);assert.equal(first.state,'complete');assert.equal(first.sources[0].file,'main.py');
 await t.controller.handle({type:'chatAsk',question:'후속 질문'});
 assert.equal(history.length,3);assert.equal(history[0].content,'첫 질문');
 await t.controller.handle({type:'chatOpen',requestId:first.requestId,sourceId:'forged'});assert.equal(t.opened.length,0);
 await t.controller.handle({type:'chatOpen',requestId:first.requestId,sourceId:'E1'});assert.deepEqual(t.opened[0],['main.py',1,1]);
 await t.controller.handle({type:'chatNavigate',requestId:first.requestId,sourceId:'E1'});assert.equal(t.events.at(-1).nodeId,'F1');
 t.controller.dispose();
});
test('clear cancels an in-flight answer; source drift and fabricated citations never produce a completed answer',async()=>{
 let resolve;const t=setup();t.setGenerate(()=>new Promise(r=>{resolve=r;}));
 const pending=t.controller.handle({type:'chatAsk',question:'질문'});
 await new Promise(r=>setImmediate(r));await t.controller.handle({type:'chatClear'});
 resolve({text:'늦은 답변',sourceIds:['E1']});await pending;assert(!t.events.some(e=>e.state==='complete'));t.controller.dispose();
 const drift=setup({check:async()=>{throw new Error('소스가 변경됐습니다.');}});
 await drift.controller.handle({type:'chatAsk',question:'질문'});assert.equal(drift.events.at(-1).state,'error');assert.match(drift.events.at(-1).text,/변경/);drift.controller.dispose();
 const forged=setup();forged.setGenerate(async()=>({text:'답변',sourceIds:['invented']}));
 await forged.controller.handle({type:'chatAsk',question:'질문'});assert.equal(forged.events.at(-1).state,'error');forged.controller.dispose();
});
