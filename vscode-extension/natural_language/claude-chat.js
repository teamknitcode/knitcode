'use strict';

const {accountPrompt, parseAccountAnswer} = require('./chat-prompt');
const {resolveChatOptions} = require('./chat-options');

function claudeEfforts(model, version) {
  // Copilot's per-request model configuration appeared with the 1.113 thinking picker.
  const [major, minor] = (version || '').split('.').map(Number);
  if (!(major > 1 || (major === 1 && minor >= 113))) return [];
  const declared = model.configurationSchema?.properties?.reasoningEffort?.enum;
  if (Array.isArray(declared)) return declared.filter(item => typeof item === 'string');
  // The public LanguageModelChat descriptor doesn't always expose the picker schema.
  // Offer the common adaptive-thinking levels, leaving provider-specific extras to its picker.
  return model.capabilities?.supportsAdaptiveThinking ? ['low', 'medium', 'high'] : [];
}

function createClaudeChatAdapter(vscode, {onAccountChange = () => {}} = {}) {
  async function catalog() {
    if (!vscode.lm?.selectChatModels) throw new Error('Claude 연결을 사용하려면 VS Code를 업데이트해주세요.');
    const models = await vscode.lm.selectChatModels({vendor: 'copilot'});
    const claude = models.filter(model => /claude/i.test(model.family + ' ' + model.id));
    if (!claude.length) throw new Error('사용 가능한 Claude 모델이 없습니다. GitHub Copilot 로그인과 계정의 모델 이용 권한을 확인해주세요.');
    const preferred = claude.find(model => /sonnet/i.test(model.family + ' ' + model.id)) || claude[0];
    return {claude, defaultId: preferred.id, models: claude.map(m => ({id: m.id, name: m.name, efforts: claudeEfforts(m, vscode.version)}))};
  }
  return {
    id: 'claude', name: 'Claude (GitHub Copilot)', version: '1',
    async status() {
      const {models, defaultId} = await catalog();
      return {model: models.find(m => m.id === defaultId).name, models, defaultId, accountLabel: 'GitHub Copilot'};
    },
    async login(switchAccount = false) {
      if (switchAccount) {
        const commands = await vscode.commands.getCommands(false);
        if (!commands.includes('_manageAccountPreferencesForExtension')) throw new Error('VS Code 계정 메뉴에서 확장 계정 기본 설정 관리 → GitHub Copilot Chat을 선택하세요.');
        onAccountChange();
        await vscode.commands.executeCommand('_manageAccountPreferencesForExtension', 'github.copilot-chat', 'github');
        // VS Code returns as soon as the account picker opens.
        return {needsCheck: true};
      }
      const commands = await vscode.commands.getCommands(true);
      const setup = ['workbench.action.chat.triggerSetupForceSignIn', 'workbench.action.chat.triggerSetup'].find(id => commands.includes(id));
      if (!setup) throw new Error('VS Code에서 GitHub Copilot Chat을 활성화하고 계정 메뉴에서 GitHub에 로그인한 뒤 연결 확인을 누르세요.');
      await vscode.commands.executeCommand(setup);
    },
    async chat(request) {
      const started = Date.now();
      const {models, defaultId, claude} = await catalog();
      const choice = resolveChatOptions(models, request.options, defaultId);
      const model = claude.find(m => m.id === choice.model.id);
      request.signal?.throwIfAborted();
      const cancellation = new vscode.CancellationTokenSource();
      const cancel = () => cancellation.cancel();
      request.signal?.addEventListener('abort', cancel, {once: true});
      const timeout = setTimeout(cancel, 180000);
      try {
        const messages = [vscode.LanguageModelChatMessage.User(accountPrompt(request))];
        // VS Code forwards request.configuration to the provider as modelConfiguration.
        // The Copilot Anthropic transport also requires thinking to be enabled for effort to take effect.
        const options = choice.effort ? {configuration: {reasoningEffort: choice.effort}, modelOptions: {_enableThinking: true}} : {};
        const response = await model.sendRequest(messages, options, cancellation.token);
        let text = '';
        for await (const part of response.text) {
          text += part;
          if (text.length > 64 * 1024) throw new Error('Claude 답변이 허용 크기를 초과했습니다.');
        }
        return {...parseAccountAnswer(text), model: model.name, effort: choice.effort, seconds: Math.round((Date.now() - started) / 100) / 10};
      } catch (error) {
        if (cancellation.token.isCancellationRequested && !request.signal?.aborted) throw new Error('Claude 응답 시간이 초과되었습니다.');
        throw error;
      } finally {
        clearTimeout(timeout);
        request.signal?.removeEventListener('abort', cancel);
        cancellation.dispose(true);
      }
    }
  };
}

module.exports = {createClaudeChatAdapter};
