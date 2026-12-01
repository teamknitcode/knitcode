const test=require('node:test'),assert=require('node:assert/strict');
const {createClaudeSetup}=require('../natural_language/claude-setup');
const {createCodexSetup}=require('../natural_language/codex-setup');
const {installerCommand}=require('../natural_language/cli-setup');
function harness(factory){
 let installed=false,close,terminal,created=0,prompts=0;const notices=[];
 const vscode={workspace:{isTrusted:true},window:{
  // Deliberately never dismiss notifications: setup must not wait for user input.
  showInformationMessage:(message,...actions)=>{prompts+=actions.length;notices.push(message);return new Promise(()=>{});},
  createTerminal:options=>{created++;terminal={options,show(){},dispose(){terminal.exitStatus={code:1};close(terminal);}};return terminal;},
  onDidCloseTerminal:callback=>{close=callback;return{dispose(){}};}
 }};
 const setup=factory(vscode,{}, {locate:()=>{if(!installed)throw Error('missing');return '/cli';}});
 return{setup,vscode,notices,get created(){return created;},get prompts(){return prompts;},get terminal(){return terminal;},
  finish(code,available=code===0){installed=available;terminal.exitStatus={code};close(terminal);},install(){installed=true;}};
}
for(const [name,factory] of [['Claude',createClaudeSetup],['Codex',createCodexSetup]]){
 test(name+': missing runtime installs automatically without a choice dialog and shares concurrent requests',async()=>{
  const h=harness(factory),a=h.setup.ensure(),b=h.setup.ensure();assert.equal(a,b);
  assert.equal(h.created,1);assert.equal(h.prompts,0);assert(h.notices[0].includes('자동 설치'));
  h.finish(0);assert.equal(await a,true);assert.equal(await h.setup.ensure(),true);assert.equal(h.created,1);
 });
 test(name+': failed and unverifiable installs are retryable; existing runtime is left alone',async()=>{
  const h=harness(factory);const first=h.setup.ensure();h.finish(1);await assert.rejects(first,/설치가 완료되지/);
  const corrupt=h.setup.ensure();h.finish(0,false);await assert.rejects(corrupt,/실행 파일을 찾지/);
  const retry=h.setup.ensure();h.finish(0);assert.equal(await retry,true);
  const ready=harness(factory);ready.install();assert.equal(await ready.setup.ensure(),true);assert.equal(ready.created,0);assert.equal(ready.notices.length,0);
 });
 test(name+': untrusted workspaces and disposed extensions cannot start installers',async()=>{
  const h=harness(factory);h.vscode.workspace.isTrusted=false;assert.equal(await h.setup.ensure(),false);assert.equal(h.created,0);
  h.vscode.workspace.isTrusted=true;h.setup.dispose();assert.equal(await h.setup.ensure(),false);assert.equal(h.created,0);
 });
}
test('official native installers cover both platforms without npm or project-supplied commands',()=>{
 for(const provider of ['claude','codex']){
  const expected=provider==='claude'?'https://claude.ai':'https://chatgpt.com/codex';
  assert(installerCommand(provider,'win32').shellArgs.join(' ').includes(expected+'/install.ps1'));
  assert(installerCommand(provider,'darwin').shellArgs.join(' ').includes(expected+'/install.sh'));
 }
 assert.throws(()=>installerCommand('project-input'));
});
