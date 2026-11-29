'use strict';
const local = require('./local-provider');
const {createModelGateway} = require('./model-gateway');

const codeT5Adapter = {
  id: 'codet5', name: 'CodeT5', version: local.VERSION,
  inputNotice: '함수당 입력 최대 512토큰·출력 최대 64토큰. 주석과 docstring을 제외한 본문을 요약하며, 입력이 길면 일부만 사용했다고 표시합니다.',
  notices: ['짧은 코드 표현에는 용어 규칙을 적용하고, 나머지 문장은 설치된 Argos 모델로 번역합니다.'],
  cacheKey: ({context, preference = 'auto'}) =>
    preference + ':' + local.execution(local.runtimePath(context), preference).backend,
  summarize: request => local.generate(request),
  installation: ({context, model}) => local.installation(context, model),
  setup: ({vscode}) => vscode.commands.executeCommand('knitcodeStatic.setupLocalModel')
};

// The host injects a local chat adapter; either route can be replaced independently.
// CodeT5 is a summarizer; it deliberately does not advertise chat capability.
function createDefaultModelGateway(chatAdapter) {
  return createModelGateway({providers:[codeT5Adapter,...(chatAdapter?[chatAdapter]:[])],summaryProvider:'codet5',chatProvider:chatAdapter?.id});
}
module.exports = {codeT5Adapter, createDefaultModelGateway};
