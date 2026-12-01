'use strict';
const {findCodex}=require('./codex-chat');
const {createCliSetup}=require('./cli-setup');
function createCodexSetup(vscode,_context,{locate=()=>findCodex(vscode)}={}){
  return createCliSetup(vscode,{provider:'codex',name:'Codex',locate});
}
module.exports={createCodexSetup};
