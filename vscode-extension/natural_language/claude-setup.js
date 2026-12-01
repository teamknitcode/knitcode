'use strict';
const {findClaude}=require('./claude-chat');
const {createCliSetup,installerCommand:command,terminalExit}=require('./cli-setup');
function createClaudeSetup(vscode,_context,{locate=findClaude}={}){
  return createCliSetup(vscode,{provider:'claude',name:'Claude Code',locate});
}
module.exports={createClaudeSetup,installerCommand:platform=>command('claude',platform),terminalExit};
