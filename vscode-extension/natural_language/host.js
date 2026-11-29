'use strict';
const {createLocalController} = require('./local-controller');

const {installs} = require('./local-provider');
const {createDefaultModelGateway} = require('./model-adapters');
const {createOllamaChatAdapter}=require('./ollama-chat');
const {createChatController}=require('./chat-controller');

function attachLocalAnalysis({vscode, context, folder, root, panel, getData, isBusy, safeFile}, deps = {}) {
  const adapter=deps.chatAdapter||createOllamaChatAdapter(()=>{const config=vscode.workspace.getConfiguration('knitcodeStatic');return{endpoint:config.get('localChatEndpoint','http://127.0.0.1:11434'),model:config.get('localChatModel','qwen3:8b'),timeout:config.get('localChatTimeout',120000)};});
  const gateway=deps.gateway||createDefaultModelGateway(adapter);
  const chat=createChatController({vscode,root,getData,isBusy,gateway,adapter,post:message=>panel.webview.postMessage(message),
    async openSource(file,start,end){const doc=await vscode.workspace.openTextDocument(await safeFile(file));const first=Math.max(0,Math.min(start-1,doc.lineCount-1)),last=Math.max(first,Math.min(end-1,doc.lineCount-1));await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,selection:new vscode.Range(doc.lineAt(first).range.start,doc.lineAt(last).range.end)});}});
  const controller = createLocalController({
    vscode, context, folder, root, getData, isBusy,
    post: message => panel.webview.postMessage(message),
    async openSource(file, start, end) {
      const doc = await vscode.workspace.openTextDocument(await safeFile(file));
      const range = new vscode.Range(doc.lineAt(start - 1).range.start, doc.lineAt(end - 1).range.end);
      await vscode.window.showTextDocument(doc, {viewColumn: vscode.ViewColumn.One, selection: range});
    }
  }, {gateway});
  function publishInstallation() {
    const config = vscode.workspace.getConfiguration('knitcodeStatic', folder.uri);
    const model = config.get('localModel', 'base');
    panel.webview.postMessage({type: 'localInstallation', ...gateway.installation({context, model})});
  }
  installs.on('change', publishInstallation);
  const listener = vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('knitcodeStatic.localModel', folder.uri)) publishInstallation();
    if(['localChatEndpoint','localChatModel','localChatTimeout'].some(key=>event.affectsConfiguration('knitcodeStatic.'+key))){chat.reset();chat.handle({type:'chatCheck'});}
  });
  panel.onDidDispose(() => {
    installs.off('change', publishInstallation);
    listener.dispose();
    controller.dispose();chat.dispose();
  });
  panel.webview.onDidReceiveMessage(m => {
    if(m&&['chatAsk','chatCancel','chatClear','chatCheck','chatOpen','chatNavigate'].includes(m.type))return chat.handle(m);
    if (m?.type === 'ready' || m?.type === 'roleLocalPrepare') publishInstallation();
    if (m && ['roleLocalSetup', 'roleLocalPrepare', 'roleLocalGenerate', 'roleLocalCancel', 'roleLocalOpen'].includes(m.type))
      return controller.handle(m);
  });
  return () => {
    controller.reset();chat.reset();
    panel.webview.postMessage({type: 'localReset'});
  };
}
module.exports = {attachLocalAnalysis};
