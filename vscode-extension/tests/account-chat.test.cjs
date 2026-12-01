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

const session = {loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email: 'user@example.test'};

test('Claude requires a first-party Claude account before sending evidence', async () => {
  for (const info of [{loggedIn: false}, {...session, authMethod: 'api_key'}, {...session, apiProvider: 'bedrock'}]) {
    const adapter = createClaudeChatAdapter({}, {locate: () => 'claude', run: async (_, args, options) => {
      assert.ok(args.includes('status'));
      assert.equal(options.input, undefined);
      return JSON.stringify(info);
    }});
    await assert.rejects(adapter.chat(request), /Claude 계정 로그인/);
  }
});

test('Claude sends only stdin evidence, disables tools and validates model, effort and citations', async () => {
  let cwd, answer = reply;
  const abort = new AbortController();
  const adapter = createClaudeChatAdapter({}, {locate: () => 'claude', run: async (_, args, options) => {
    if (args.includes('status')) return JSON.stringify(session);
    assert.deepEqual(fs.readdirSync(options.cwd), []);
    cwd = options.cwd;
    assert.ok(args.includes('--no-session-persistence') && args.includes('--strict-mcp-config'));
    assert.equal(args[args.indexOf('--tools') + 1], '');
    assert.equal(args[args.indexOf('--model') + 1], 'sonnet');
    assert.equal(args[args.indexOf('--effort') + 1], 'high');
    assert.ok(options.input.includes('return 42'));
    assert.equal(options.signal, abort.signal);
    return answer;
  }});
  assert.equal((await adapter.status()).accountLabel, session.email);
  const gateway = createModelGateway({providers: [adapter], chatProvider: 'claude'});
  const prompt = {...request, signal: abort.signal, options: {modelId: 'sonnet', effort: 'high'}};
  assert.deepEqual((await gateway.chat(prompt)).sourceIds, ['E1']);
  assert.equal(fs.existsSync(cwd), false);
  answer = JSON.stringify({text: '답변', sourceIds: ['forged']});
  await assert.rejects(gateway.chat(prompt), /근거 ID/);
  await assert.rejects(gateway.chat({...request, options: {modelId: 'invalid'}}), /모델/);
  await assert.rejects(gateway.chat({...request, options: {modelId: 'haiku', effort: 'high'}}), /깊이/);
  abort.abort();
  await assert.rejects(gateway.chat(prompt), /취소/);
});

test('Claude login shares one terminal, checks the actual session on exit, and refreshes only on success', async () => {
  let close, options, changed = 0, shown = 0, verified = 0, info = {loggedIn: false};
  const terminal = {show() { shown++; }, exitStatus: {code: 0}};
  const adapter = createClaudeChatAdapter({window: {
    createTerminal(value) { options = value; return terminal; },
    onDidCloseTerminal(fn) { close = fn; return {dispose() {}}; }
  }}, {locate: () => '/bin/claude', onAccountChange: () => changed++, run: async () => {
    verified++; return JSON.stringify(info);
  }});
  const first = adapter.login();
  assert.equal(adapter.login(), first);
  assert.equal(shown, 2);
  assert.equal(options.shellPath, '/bin/claude');
  assert.deepEqual(options.shellArgs.slice(-3), ['auth', 'login', '--claudeai']);
  close(terminal);
  await assert.rejects(first, /로그인/);
  assert.equal(changed, 0);
  info = session;
  const next = adapter.login(true); close(terminal);
  assert.equal(await next, true);
  assert.equal(changed, 1);
  terminal.exitStatus.code = 1;
  const cancelled = adapter.login(true); close(terminal);
  assert.equal(await cancelled, false);
  assert.equal(verified, 2);
});

test('Claude detects an account switched outside the extension before sending previous messages', async () => {
  let info = session, resets = 0;
  const adapter = createClaudeChatAdapter({}, {locate: () => 'claude', onAccountChange: () => resets++,
    run: async (_, args) => { assert.ok(args.includes('status')); return JSON.stringify(info); }});
  await adapter.status();
  info = {...session, email: 'other@example.test'};
  await assert.rejects(adapter.chat(request), /계정이 변경/);
  assert.equal(resets, 1);
});


test('Codex is discoverable through the official extension when GUI PATH has no CLI',()=>{
 const {findCodex}=require('../natural_language/codex-chat');
 const old=process.env.PATH,dir=fs.mkdtempSync(path.join(os.tmpdir(),'knitcode-codex-discovery-'));
 try{
  process.env.PATH='';
  const platform={darwin:'macos',linux:'linux',win32:'windows'}[process.platform];
  const arch={arm64:'aarch64',x64:'x86_64'}[process.arch];
  const file=path.join(dir,'bin',platform+'-'+arch,process.platform==='win32'?'codex.exe':'codex');
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'');fs.chmodSync(file,0o755);
  // Isolate discovery from any real CLI installed in ~/.local/bin or Homebrew.
  const isolated={exports:{}};
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../natural_language/codex-chat'),'utf8'),{
    module:isolated,process,require:name=>name==='node:fs'?{...fs,accessSync:p=>{if(p!==file)throw new Error('not installed');fs.accessSync(p);}}:
      name.startsWith('./')?require('../natural_language/'+name.slice(2)):require(name)
  });
  assert.equal(isolated.exports.findCodex({extensions:{getExtension:id=>id==='openai.chatgpt'?{extensionPath:dir}:undefined}}),file);
  assert.throws(()=>isolated.exports.findCodex({}),/CLI를 찾지/);
 }finally{if(old===undefined)delete process.env.PATH;else process.env.PATH=old;fs.rmSync(dir,{recursive:true,force:true});}
});
