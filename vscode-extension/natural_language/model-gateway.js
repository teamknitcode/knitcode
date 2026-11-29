'use strict';

// Host-side model boundary. Adapters receive context, cancellation and bounded sources;
// UI/controllers do not depend on a model's transport or raw response format.
function createModelGateway({providers, summaryProvider, chatProvider} = {}) {
  const adapters = new Map();
  for (const adapter of providers || []) {
    if (!adapter || typeof adapter.id !== 'string' || !adapter.id || adapters.has(adapter.id) ||
        typeof adapter.version !== 'string') throw new Error('모델 어댑터 ID와 버전을 확인하세요.');
    adapters.set(adapter.id, adapter);
  }
  function resolve(operation) {
    if (!['summarize', 'chat'].includes(operation)) throw new Error('지원하지 않는 모델 작업입니다.');
    const adapter = adapters.get(operation === 'summarize' ? summaryProvider : chatProvider);
    if (!adapter || typeof adapter[operation] !== 'function')
      throw new Error(operation === 'chat' ? '대화용 모델이 연결되지 않았습니다.' : '요약용 모델이 연결되지 않았습니다.');
    return adapter;
  }
  function describe(operation = 'summarize') {
    const adapter = resolve(operation);
    return {id: adapter.id, name: adapter.name || adapter.id, version: adapter.version,
      inputNotice: adapter.inputNotice || null,
      notices: [...(adapter.notices || [])],
      capabilities: {summarize: typeof adapter.summarize === 'function', chat: typeof adapter.chat === 'function'}};
  }
  function cacheKey(operation, request) {
    const adapter = resolve(operation);
    return JSON.stringify([adapter.id, adapter.version, operation, request.model,
      adapter.cacheKey ? adapter.cacheKey(request) : request.preference || 'auto']);
  }
  async function invoke(operation, request) {
    const adapter = resolve(operation);
    if (request.signal?.aborted) throw new Error('모델 요청을 취소했습니다.');
    const result = await adapter[operation](request);
    if (request.signal?.aborted) throw new Error('모델 요청을 취소했습니다.');
    if (operation === 'summarize') {
      const sources = new Set(request.bundle.payload.sources.map(s => s.id));
      if (!Array.isArray(result?.summaries) || result.summaries.length !== sources.size)
        throw new Error('모델 요약의 근거 범위를 확인할 수 없습니다.');
      const seen = new Set();
      for (const item of result.summaries) {
        if (!sources.has(item.source) || seen.has(item.source) ||
            ![item.english, item.korean].some(text => typeof text === 'string' && text.trim()) ||
            [item.english, item.korean].some(text => text != null && (typeof text !== 'string' || text.length > 3000)))
          throw new Error('모델 요약의 출처 또는 내용 형식이 올바르지 않습니다.');
        seen.add(item.source);
      }
    } else {
      const allowed = new Set((request.sources || []).map(source => source.id));
      if (typeof result?.text !== 'string' || !result.text.trim() || result.text.length > 12000 ||
          !Array.isArray(result.sourceIds) || result.sourceIds.some(id => !allowed.has(id)))
        throw new Error('대화 응답의 내용 또는 근거 ID가 올바르지 않습니다.');
    }
    return result;
  }
  return {
    describe, cacheKey,
    summarize: request => invoke('summarize', request),
    chat: request => invoke('chat', request),
    installation(request) {
      const adapter = resolve('summarize');
      return {...(adapter.installation?.(request) || {codeReady: true, koReady: true}),
        setupAvailable: typeof adapter.setup === 'function', providerName: adapter.name || adapter.id};
    },
    async setup(request) {
      const adapter = resolve('summarize');
      if (typeof adapter.setup !== 'function') throw new Error('이 모델은 별도 설치 명령을 제공하지 않습니다.');
      return adapter.setup(request);
    }
  };
}
module.exports = {createModelGateway};
