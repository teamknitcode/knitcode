const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),payload=path.join(root,'out/ui-test/analysis.json');
test('host replays finished analysis to late views and publishes failures without starting duplicate jobs',{},async()=>{
 const commands=new Map(),messages=[],jobs=[],listeners=[],setup=[],streams=[];
 const panel={webview:{postMessage:m=>{messages.push(m);return Promise.resolve(true);},asWebviewUri:u=>u.fsPath,onDidReceiveMessage:fn=>listeners.push(fn)},onDidDispose:()=>{}};
 const uri=fsPath=>({fsPath,scheme:'file'});
 const vscode={ViewColumn:{Beside:2},Uri:{joinPath:(base,...parts)=>uri(path.join(base.fsPath,...parts))},
  commands:{registerCommand:(name,fn)=>{commands.set(name,fn);return{dispose(){}};}},
  workspace:{isTrusted:true,workspaceFolders:[{name:'real source',uri:uri(path.join(root,'runtime_validation'))}],getConfiguration:()=>({get:(name,fallback)=>({historyDays:90,commitLimit:300,gitValidationAutoRun:false}[name]??fallback)})},
  window:{showErrorMessage:message=>{throw new Error(message);},createWebviewPanel:()=>panel,createOutputChannel:()=>({appendLine(){},dispose(){}})}};
 const exports={};
 const sandbox={module:{exports},exports,Buffer,console,process,require:name=>{
  if(name==='vscode')return vscode;
  if(name==='child_process')return{execFile:(...args)=>{jobs.push(args.at(-1));const stderr=new (require('node:events').EventEmitter)();streams.push(stderr);return{kill(){},stderr};}};
  if(name==='./natural_language/local-provider')return{closeWorker(){},setup:async(_v,_c,_b,options)=>setup.push(['summary',options.background])};
  if(name==='./natural_language/ollama-setup')return{createManagedOllamaAdapter:()=>({status:async()=>setup.push(['chat'])})};
  if(name==='./natural_language/codex-setup')return{createCodexSetup:()=>({ensure:async()=>true,dispose(){}})};
  if(name==='./natural_language/claude-setup')return{createClaudeSetup:()=>({ensure:async()=>true,dispose(){}})};
  if(name==='./natural_language/host')return{attachLocalAnalysis:()=>()=>{}};
  return require(name);
 }};
 vm.runInNewContext(fs.readFileSync(path.join(root,'vscode-extension/extension.js'),'utf8'),sandbox);
 const context={extensionUri:uri(path.join(root,'vscode-extension')),extensionPath:path.join(root,'vscode-extension'),subscriptions:[]};
 sandbox.module.exports.activate(context);await commands.get('knitcodeStatic.open')();
 assert.deepEqual(setup,[['summary',true],['chat']]);
 const receive=listeners[0];await receive({type:'ready'});assert.equal(jobs.length,1);
 assert.equal(messages.at(-1).state,'loading');
 assert(panel.webview.html.indexOf('id="mode-map"')<panel.webview.html.indexOf('id="mode-b"'));
 assert(panel.webview.html.indexOf('id="mode-b"')<panel.webview.html.indexOf('id="mode-a"'));
 streams[0].emit('data',Buffer.from('KNITCODE_PROG'));
 streams[0].emit('data',Buffer.from('RESS {"step":2,"total":6,"text":"calls"}\n'));
 assert.equal(messages.at(-1).progress.step,2);
 const count=messages.length;streams[0].emit('data',Buffer.from('KNITCODE_PROGRESS {"step":99,"total":6,"text":"bad"}\n'));
 assert.equal(messages.length,count);

 await receive({type:'viewReady'});assert.equal(jobs.length,1);assert.equal(messages.at(-1).state,'loading');
 const data=JSON.parse(fs.readFileSync(payload));jobs[0](null,JSON.stringify(data),'');assert.equal(messages.at(-1).type,'data');
 await receive({type:'viewReady'});assert.equal(messages.at(-1).data.nodes.length,data.nodes.length);assert.equal(jobs.length,1);
 await receive({type:'ready'});assert.equal(jobs.length,1,'late ready must reuse completed results');
 await receive({type:'refresh'});assert.equal(jobs.length,2);
 await receive({type:'viewReady'});assert.equal(messages.at(-1).state,'loading','old results must not hide a running refresh');
 jobs[1](Object.assign(new Error('missing Python'),{code:'ENOENT'}),'','');
 assert.equal(messages.at(-1).state,'error');assert.match(messages.at(-1).text,/Python/);
 await receive({type:'viewReady'});assert.equal(messages.at(-1).state,'error','cached results must not hide a failed refresh');
 vscode.workspace.isTrusted=false;
 await commands.get('knitcodeStatic.open')();
 await commands.get('knitcodeStatic.setupLocalModel')();
 assert.equal(setup.length,2);
});
