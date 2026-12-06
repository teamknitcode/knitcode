'use strict';
const os=require('node:os');
function installerCommand(provider,platform=process.platform){
  const origin={claude:'https://claude.ai',codex:'https://chatgpt.com/codex'}[provider];
  if(!origin)throw new Error('Unknown CLI provider');
  if(platform==='win32')return{shellPath:'powershell.exe',shellArgs:['-NoProfile','-ExecutionPolicy','Bypass','-Command',`$ErrorActionPreference='Stop'; irm ${origin}/install.ps1 | iex`]};
  return{shellPath:'/bin/bash',shellArgs:['-c',`set -o pipefail; curl -fsSL ${origin}/install.sh | ${provider==='codex'?'sh':'bash'}`]};
}
function terminalExit(vscode,terminal){
  return new Promise(resolve=>{
    let done=false;
    const finish=code=>{if(done)return;done=true;clearInterval(timer);subscription.dispose();resolve(code);};
    const subscription=vscode.window.onDidCloseTerminal(closed=>{if(closed===terminal)finish(closed.exitStatus?.code);});
    const timer=setInterval(()=>{if(terminal.exitStatus)finish(terminal.exitStatus.code);},500);timer.unref?.();
    terminal.show();
  });
}
function createCliSetup(vscode,{provider,name,locate}){
  let pending,terminal,disposed=false;
  async function prepare(){
    if(disposed||!vscode.workspace.isTrusted)return false;
    try{locate();return true;}catch{}
    // Missing runtimes are mandatory dependencies; installation has no choice dialog.
    void vscode.window.showInformationMessage(`${name}가 없어 자동 설치를 시작합니다. 설치 터미널에서 진행 상황을 확인하세요.`);
    terminal=vscode.window.createTerminal({name:`KnitCode · ${name} 설치`,cwd:os.tmpdir(),...installerCommand(provider)});
    const code=await terminalExit(vscode,terminal);terminal=undefined;
    if(disposed)return false;
    if(code!==0)throw new Error(`${name} 자동 설치가 완료되지 않았습니다. 설치 터미널 오류를 확인하고 연결 확인 또는 로그인 버튼으로 다시 시도하세요.`);
    try{locate();}catch{throw new Error(`${name} 설치 후 실행 파일을 찾지 못했습니다. VS Code 재시작 후 다시 확인하세요.`);}
    void vscode.window.showInformationMessage(`${name} 설치 완료. 전체 구조의 '프로젝트에 질문하기'에서 계정 로그인을 진행하세요.`);
    return true;
  }
  return{
    ensure(){if(!pending)pending=prepare().finally(()=>{pending=undefined;});return pending;},
    dispose(){disposed=true;terminal?.dispose();}
  };
}
module.exports={createCliSetup,installerCommand,terminalExit};
