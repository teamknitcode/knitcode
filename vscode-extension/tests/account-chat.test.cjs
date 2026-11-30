const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createModelGateway} = require('../natural_language/model-gateway');
const {createCodexChatAdapter} = require('../natural_language/codex-chat');
const {createClaudeChatAdapter} = require('../natural_language/claude-chat');

const request = {
  messages: [{role: 'user', content: '선택한 함수가 무엇을 반환하나요?'}],
  sources: [{id: 'E1', text: 'return 42'}]
};
const reply = JSON.stringify({text: '42를 반환합니다.', sourceIds: ['E1']});

test('Codex requires a ChatGPT session before sending any evidence', async () => {
  for (const stderr of ['Logged in using an API key', 'Not logged in']) {
    const adapter = createCodexChatAdapter({}, {locate: () => 'codex', run: async (_, args, options) => {
      assert.deepEqual(args, ['login', 'status']);
      assert.equal(options.input, undefined);
      return {stdout: '', stderr};
    }});
    await assert.rejects(adapter.chat(request), /ChatGPT 계정 로그인/);
  }
});

test('Codex passes the evidence through stdin outside the workspace and cleans up after running', async () => {
  let directory;
  const adapter = createCodexChatAdapter({}, {locate: () => 'codex', run: async (_, args, options) => {
    if (args[0] === 'login') return {stderr: 'Logged in using ChatGPT', stdout: ''};
    assert.equal(args.at(-1), '-');
    assert.equal(args.includes(request.messages[0].content), false);
    assert.ok(args.includes('read-only') && args.includes('--ephemeral'));
    assert.ok(fs.existsSync(args[args.indexOf('--output-schema') + 1]));
    assert.ok(options.input.includes(request.sources[0].text));
    directory = options.cwd;
    assert.deepEqual(fs.readdirSync(directory), []);
    return {stdout: reply};
  }});
  const result = await adapter.chat(request);
  assert.deepEqual(result.sourceIds, ['E1']);
  assert.equal(fs.existsSync(directory), false);
});

test('Codex login opens its own executable and completes when that terminal closes', async () => {
  let close, options, shown = 0;
  const terminal = {show: () => shown++, exitStatus: {code:0}};
  const adapter = createCodexChatAdapter({window: {
    createTerminal(value) { options = value; return terminal; },
    onDidCloseTerminal(callback) { close = callback; return {dispose() {}}; }
  }}, {locate: () => '/bin/codex'});
  const pending = adapter.login();
  assert.equal(adapter.login(), pending);
  assert.equal(shown, 2);
  assert.equal(options.shellPath, '/bin/codex');
  assert.equal(options.shellArgs[0], 'login');
  assert.equal(options.env.OPENAI_API_KEY, null);
  close(terminal);
  await pending;
});

test('Codex validates the selected model and its effort against the CLI catalog before exec', async () => {
  const catalog={models:[{slug:'sample',display_name:'Sample',visibility:'list',supported_reasoning_levels:[{effort:'low'},{effort:'high'}]},
    {slug:'hidden',visibility:'hide'}]};
  let executions=0;
  const adapter=createCodexChatAdapter({}, {locate:()=> 'codex',run:async (_,args)=>{
    if(args[0]==='login')return {stdout:'Logged in using ChatGPT',stderr:''};
    if(args[0]==='debug')return {stdout:JSON.stringify(catalog)};
    assert.equal(args[args.indexOf('--model')+1],'sample');
    assert.ok(args.includes('model_reasoning_effort="high"'));executions++;return {stdout:reply};
  }});
  assert.deepEqual((await adapter.status()).models.map(m=>m.id),['sample']);
  const answer=await adapter.chat({...request,options:{modelId:'sample',effort:'high'}});
  assert.equal(answer.model,'Sample');assert.equal(answer.effort,'high');
  await assert.rejects(adapter.chat({...request,options:{modelId:'hidden'}}),/모델/);
  await assert.rejects(adapter.chat({...request,options:{modelId:'sample',effort:'max'}}),/깊이/);
  assert.equal(executions,1);
});

test('alternate Codex sign-in commits the new profile only after success and keeps it for subsequent requests', async t=>{
  const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'knitcode-profiles-'));
  t.after(()=>fs.promises.rm(dir,{recursive:true,force:true}));
  let selected,created,close,releases,changed=0;
  const workspaceState={get:()=>selected,update:async(_,slot)=>{selected=slot;}};
  const vscode={window:{
    createTerminal(options){created=options;return {show:()=>releases()};},
    onDidCloseTerminal(fn){close=fn;return {dispose(){}};}
  }};
  let lastProfile;
  const adapter=createCodexChatAdapter(vscode,{context:{storageUri:{fsPath:dir},workspaceState},locate:()=>'codex',
    onAccountChange:()=>changed++,run:async(_,args,options)=>{
      lastProfile=options.profile;
      return args[0]==='login'?{stdout:'Logged in with ChatGPT',stderr:''}:
        args[0]==='debug'?{stdout:'{"models":[]}'}:{stdout:reply};
    }});
  async function attempt(code){
    const ready=new Promise(resolve=>{releases=resolve;});
    const terminalWindow=vscode.window;
    let terminal;
    terminalWindow.createTerminal=options=>{created=options;terminal={show:()=>releases(),exitStatus:{code}};return terminal;};
    const task=adapter.login();await ready;close(terminal);return task;
  }
  await adapter.status();assert.equal(lastProfile,undefined);
  assert.equal(await attempt(1),false);assert.equal(selected,undefined);
  assert.equal(await attempt(0),true);const active=created.env.CODEX_HOME;
  assert.ok(active.startsWith(dir+path.sep));await adapter.chat(request);assert.equal(lastProfile,active);
  assert.equal(await attempt(1),false);assert.notEqual(created.env.CODEX_HOME,active);
  await adapter.chat(request);assert.equal(lastProfile,active);assert.equal(changed,1);
});

function copilot(models) {
  return {
    lm: {async selectChatModels(selector) { assert.deepEqual(selector, {vendor: 'copilot'}); return models; }},
    LanguageModelChatMessage: {User: content => ({role: 'user', content})},
    CancellationTokenSource: class {
      token = {isCancellationRequested: false};
      cancel() { this.token.isCancellationRequested = true; }
      dispose() {}
    }
  };
}

test('Claude uses an entitled Copilot model, streams into the existing citation validator and propagates cancellation', async () => {
  const abort = new AbortController();
  let testCancellation = false, result = reply;
  const model = {id: 'claude-sonnet', family: 'claude', name: 'Claude Sonnet',
    async sendRequest(messages, options, token) {
      assert.ok(messages[0].content.includes('return 42'));
      assert.deepEqual(options, {});
      if (testCancellation) {
        abort.abort();
        assert.ok(token.isCancellationRequested);
        throw new Error('cancelled');
      }
      return {text: (async function* () { yield '```json\n'; yield result; yield '\n```'; })()};
    }};
  const adapter = createClaudeChatAdapter(copilot([{id: 'other'}, model]));
  const gateway = createModelGateway({providers: [adapter], chatProvider: adapter.id});
  assert.equal((await adapter.status()).model, 'Claude Sonnet');
  assert.deepEqual((await gateway.chat(request)).sourceIds, ['E1']);
  result = JSON.stringify({text: '답변', sourceIds: ['forged']});
  await assert.rejects(gateway.chat(request), /근거 ID/);
  testCancellation = true;
  await assert.rejects(gateway.chat({...request, signal: abort.signal}), /cancelled/);
});

test('Claude reports missing access, never falls back to another model, and invokes Copilot sign-in on demand', async () => {
  await assert.rejects(createClaudeChatAdapter({}).status(), /업데이트/);
  const vscode = copilot([{id: 'gpt', sendRequest: () => assert.fail('unexpected provider')}]);
  await assert.rejects(createClaudeChatAdapter(vscode).chat(request), /이용 권한/);
  let command;
  vscode.commands = {
    getCommands: async () => ['workbench.action.chat.triggerSetup'],
    executeCommand: async id => { command = id; }
  };
  await createClaudeChatAdapter(vscode).login();
  assert.equal(command, 'workbench.action.chat.triggerSetup');
});

test('Claude selects the exact account model and forwards native thinking configuration only for supported levels',async()=>{
  let actual;
  const model=(id,extra={})=>({id,name:id,family:id,...extra,sendRequest:async(_,options)=>{
    actual={id,options};return {text:(async function*(){yield reply;})()};
  }});
  const vscode=copilot([model('claude-sonnet'),model('claude-opus',{capabilities:{supportsAdaptiveThinking:true}})]);
  vscode.version='1.148.0';
  const adapter=createClaudeChatAdapter(vscode);
  const catalog=await adapter.status();
  assert.equal(catalog.defaultId,'claude-sonnet');
  assert.deepEqual(catalog.models[1].efforts,['low','medium','high']);
  await adapter.chat({...request,options:{modelId:'claude-opus',effort:'high'}});
  assert.deepEqual(actual,{id:'claude-opus',options:{configuration:{reasoningEffort:'high'},modelOptions:{_enableThinking:true}}});
  await assert.rejects(adapter.chat({...request,options:{modelId:'claude-sonnet',effort:'high'}}),/깊이/);
  await assert.rejects(adapter.chat({...request,options:{modelId:'missing'}}),/모델/);
  vscode.version='1.85.0';assert.deepEqual((await adapter.status()).models[1].efforts,[]);
});

test('Claude account switch opens the Copilot account preference picker, including internal commands',async()=>{
  let action;
  const id='_manageAccountPreferencesForExtension';
  const adapter=createClaudeChatAdapter({commands:{
    getCommands:async filtered=>filtered?[]:[id],executeCommand:async(...args)=>{action=args;}
  }});
  assert.ok((await adapter.login(true)).needsCheck);assert.deepEqual(action,[id,'github.copilot-chat','github']);
});
