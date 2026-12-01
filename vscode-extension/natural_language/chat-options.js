'use strict';

// The host always validates the webview's selection against the active catalog.
function resolveChatOptions(models, selection = {}, defaultId) {
  const id = selection.modelId || defaultId;
  const model = models.find(item => item.id === id);
  if (id && !model) throw new Error('선택한 모델을 사용할 수 없습니다. 연결 확인 후 모델을 다시 선택하세요.');
  const effort = selection.effort || '';
  if (effort && !model?.efforts.includes(effort)) throw new Error('이 모델이 지원하는 추론 깊이를 선택하세요.');
  return {model, effort};
}

module.exports = {resolveChatOptions};
