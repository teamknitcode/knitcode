'use strict';
const {createLocalController} = require('./local-controller');

const {installs} = require('./local-provider');
const {createDefaultModelGateway} = require('./model-adapters');
const {createOllamaChatAdapter}=require('./ollama-chat');
const {createCodexChatAdapter} = require('./codex-chat');
const {createClaudeChatAdapter} = require('./claude-chat');
const {createChatController}=require('./chat-controller');
const {EventEmitter} = require('node:events');
const accountChanges = new EventEmitter();
let sharedCodex;

function attachLocalAnalysis({vscode, context, folder, root, panel, getData, isBusy, safeFile}, deps = {}) {
  const adapter=deps.chatAdapter||createOllamaChatAdapter(()=>{const config=vscode.workspace.getConfiguration('knitcodeStatic');return{endpoint:config.get('localChatEndpoint','http://127.0.0.1:11434'),model:config.get('localChatModel','qwen3:8b'),timeout:config.get('localChatTimeout',120000)};});
  const gateway=deps.gateway||createDefaultModelGateway(adapter);
  if (!sharedCodex) {
    sharedCodex = createCodexChatAdapter(vscode, {context, onAccountChange: () => accountChanges.emit('changed', 'codex')});
    context.subscriptions.push(sharedCodex);
  }
  const claude = createClaudeChatAdapter(vscode, {onAccountChange: () => accountChanges.emit('changed', 'claude')});
  const chats = new Map();
  for (const [provider, chatAdapter] of [['local', adapter], ['codex', sharedCodex], ['claude', claude]]) {
    chats.set(provider, createChatController({vscode, root, getData, isBusy, adapter: chatAdapter,
      gateway: provider === 'local' ? gateway : createDefaultModelGateway(chatAdapter),
      post: message => panel.webview.postMessage({...message, provider}),
      async openSource(file, start, end) {
        const doc = await vscode.workspace.openTextDocument(await safeFile(file));
        const first = Math.max(0, Math.min(start - 1, doc.lineCount - 1));
        const last = Math.max(first, Math.min(end - 1, doc.lineCount - 1));
        await vscode.window.showTextDocument(doc, {viewColumn: vscode.ViewColumn.One,
          selection: new vscode.Range(doc.lineAt(first).range.start, doc.lineAt(last).range.end)});
      }
    }));
  }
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
    if(['localChatEndpoint','localChatModel','localChatTimeout'].some(key=>event.affectsConfiguration('knitcodeStatic.'+key))){chats.get('local').reset();chats.get('local').handle({type:'chatCheck'});}
  });
  const accountChanged = provider => chats.get(provider).accountChanged();
  accountChanges.on('changed', accountChanged);
  panel.onDidDispose(() => {
    installs.off('change', publishInstallation);
    listener.dispose();
    controller.dispose();
    for (const chat of chats.values()) chat.dispose();
    accountChanges.off('changed', accountChanged);
  });
  panel.webview.onDidReceiveMessage(m => {
    if(m&&['chatAsk','chatCancel','chatClear','chatCheck','chatLogin','chatSwitchAccount','chatOpen','chatNavigate'].includes(m.type))return chats.get(m.provider ?? 'local')?.handle(m);
    if (m?.type === 'ready' || m?.type === 'roleLocalPrepare') publishInstallation();
    if (m && ['roleLocalSetup', 'roleLocalPrepare', 'roleLocalGenerate', 'roleLocalCancel', 'roleLocalOpen'].includes(m.type))
      return controller.handle(m);
  });
  return () => {
    controller.reset();
    for (const chat of chats.values()) chat.reset();
    panel.webview.postMessage({type: 'localReset'});
  };
}
module.exports = {attachLocalAnalysis};
