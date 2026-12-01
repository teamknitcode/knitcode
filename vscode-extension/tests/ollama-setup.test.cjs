const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createManagedOllamaAdapter} = require('../natural_language/ollama-setup');

function editor(settings = {}) {
  return {workspace: {isTrusted: true, getConfiguration: () => ({get: (k, fallback) => settings[k] ?? fallback})},
    ProgressLocation: {Notification: 1}, window: {withProgress: (_, fn) =>
      fn({report() {}}, {onCancellationRequested: () => ({dispose() {}})})}};
}
const fail = code => { throw Object.assign(new Error(code), {code}); };

test('cold start shares one installation, starts the server, pulls once and verifies before reporting ready', async () => {
  const actions = [];
  let state = 'offline';
  const deps = {
    probe: async config => {
      if (state === 'offline') fail('ECONNREFUSED');
      if (state === 'empty') fail('MODEL_MISSING');
      return {model: config.model};
    },
    locate: () => undefined,
    install: async () => { actions.push('install'); return '/portable/ollama'; },
    start: async binary => { actions.push(binary); state = 'empty'; },
    pull: async config => { actions.push(config.model); state = 'ready'; }
  };
  const adapter = createManagedOllamaAdapter(editor(), {}, deps);
  const pending = adapter.status();
  assert.equal(adapter.status(), pending);
  assert.deepEqual(await pending, {model: 'qwen3:8b'});
  await adapter.status();
  assert.deepEqual(actions, ['install', '/portable/ollama', 'qwen3:8b']);
  state = 'offline';
  deps.locate = () => '/system/ollama';
  deps.start = async binary => { actions.push(binary); state = 'ready'; };
  await adapter.status();
  assert.equal(actions.at(-1), '/system/ollama');
  assert.equal(actions.length, 4);
});

test('existing server pulls configured model, reports interrupted streams and retries without reinstalling', async t => {
  let attempts = 0, installed = false;
  const server = http.createServer(async (req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({models: installed ? [{name: 'test:latest'}] : []}));
    assert.equal(req.url, '/api/pull');
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.deepEqual(JSON.parse(body), {model: 'test', stream: true});
    res.write('{"status":"pulling","completed":50,"total":100}\n');
    if (++attempts === 2) { installed = true; res.write('{"status":"success"}\n'); }
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const config = {localChatEndpoint: 'http://127.0.0.1:' + server.address().port, localChatModel: 'test'};
  const adapter = createManagedOllamaAdapter(editor(config), {}, {locate: () => assert.fail('unexpected install')});
  await assert.rejects(adapter.status(), /중단/);
  assert.equal((await adapter.status()).model, 'test');
  await adapter.status();
  assert.equal(attempts, 2);
});

test('rejects unsafe configuration and untrusted workspaces before starting any installation', async () => {
  const config = {localChatEndpoint: 'http://example.com', localChatModel: 'qwen3:8b'};
  const vscode = editor(config);
  vscode.window.withProgress = () => assert.fail('unexpected install');
  const adapter = createManagedOllamaAdapter(vscode, {});
  await assert.rejects(adapter.status(), /로컬 주소/);
  config.localChatEndpoint = 'http://localhost:11434';
  config.localChatModel = 'qwen:cloud';
  await assert.rejects(adapter.status(), /모델 이름/);
  vscode.workspace.isTrusted = false;
  await assert.rejects(adapter.status(), /신뢰/);
});

test('cancellation releases the shared task and the next check can resume', async () => {
  const vscode = editor();
  let cancel;
  vscode.window.withProgress = (_, fn) => fn({report() {}}, {
    onCancellationRequested(cb) { cancel = cb; return {dispose() {}}; }
  });
  let ready = false;
  const adapter = createManagedOllamaAdapter(vscode, {}, {
    probe: async () => ready ? {model: 'ready'} : fail('MODEL_MISSING'),
    pull: async (_, __, signal) => { cancel(); signal.throwIfAborted(); }
  });
  await assert.rejects(adapter.status(), /취소/);
  ready = true;
  assert.equal((await adapter.status()).model, 'ready');
});
