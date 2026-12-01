'use strict';
const {spawn} = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const {Readable} = require('node:stream');
const readline = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');
const {findExecutable} = require('./executable');
const {createOllamaChatAdapter, modelStatus, requestJSON, localEndpoint} = require('./ollama-chat');
const {runProcess} = require('./local-provider');

async function installRuntime(vscode, context, signal) {
  const config = vscode.workspace.getConfiguration('knitcodeStatic');
  const python = config.get('localSetupPython') || config.get('pythonPath') || (process.platform === 'win32' ? 'python' : 'python3');
  const storage = path.join(context.globalStorageUri.fsPath, 'ollama');
  const lock = path.join(storage, 'setup.lock');
  const {code, stdout, stderr} = await runProcess(python, ['-I', '-B', '-X', 'utf8', path.join(__dirname, 'setup_locked.py'), lock,
    path.join(__dirname, 'ollama_install.py'), storage], {cwd: __dirname, signal, timeout: 7200000});
  if (code !== 0) throw new Error('Ollama 설치 실패 · ' + stderr.trim().slice(-500));
  const binary = stdout.trim().split(/\r?\n/).at(-1);
  if (!binary || !path.isAbsolute(binary)) throw new Error('설치한 Ollama 실행 파일을 찾지 못했습니다.');
  return binary;
}

async function startServer(binary, endpoint, signal) {
  const origin = localEndpoint(endpoint);
  const child = spawn(binary, ['serve'], {cwd: os.tmpdir(), env: {...process.env, OLLAMA_HOST: origin.hostname + ':' + (origin.port || 80),
    OLLAMA_NO_CLOUD: '1'}, stdio: 'ignore', windowsHide: true, detached: true});
  let failure;
  child.once('error', error => { failure = error; });
  child.unref();
  try {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      try {
        const info = await requestJSON(endpoint, '/api/version', {signal, timeout: 2000});
        if (!info.version) throw new Error('설정된 포트에서 Ollama 버전을 확인하지 못했습니다.');
        return;
      } catch (error) {
        // A cold server can accept TCP before its first HTTP response is ready.
        if (!['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(error.code)) throw error;
      }
      if (failure || child.exitCode != null) throw new Error('Ollama 서버를 시작하지 못했습니다. 설정된 주소와 포트를 확인하세요.');
      await delay(500, undefined, {signal});
    }
    throw new Error('Ollama 서버 시작 시간이 초과되었습니다.');
  } catch (error) {
    if (child.pid && child.exitCode == null) child.kill();
    throw error;
  }
}

async function pullModel(config, report, signal) {
  const url = new URL('/api/pull', localEndpoint(config.endpoint));
  const response = await fetch(url, {method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({model: config.model, stream: true}), signal});
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(`Ollama 모델 다운로드 실패 (${response.status}) · ${detail.error || config.model}`);
  }
  let complete = false, lastMessage;
  const input = Readable.fromWeb(response.body);
  try {
    for await (const line of readline.createInterface({input, crlfDelay: Infinity})) {
      if (!line.trim()) continue;
      const step = JSON.parse(line);
      if (step.error) throw new Error('Ollama 모델 다운로드 실패 · ' + step.error);
      complete = step.status === 'success';
      const progress = step.total > 0 ? Math.floor(100 * (step.completed || 0) / step.total) + '%' : step.status;
      const message = `${config.model} · ${progress}`;
      if (message !== lastMessage) report({message});
      lastMessage = message;
    }
  } finally { input.destroy(); }
  if (!complete) throw new Error('모델 다운로드가 중단됐습니다. 연결 확인을 눌러 이어받으세요.');
}

function createManagedOllamaAdapter(vscode, context, deps = {}) {
  function settings() {
    const config = vscode.workspace.getConfiguration('knitcodeStatic');
    return {endpoint: config.get('localChatEndpoint', 'http://127.0.0.1:11434'),
      model: config.get('localChatModel', 'qwen3:8b'), timeout: config.get('localChatTimeout', 120000)};
  }
  const adapter = createOllamaChatAdapter(settings);
  const pending = new Map();
  const probe = deps.probe || modelStatus;
  async function prepare(config, controller) {
    const {signal} = controller;
    let offline;
    try { return await probe(config, signal); }
    catch (error) {
      offline = error.code === 'ECONNREFUSED';
      if (!offline && error.code !== 'MODEL_MISSING') throw error;
    }
    return vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title: 'KnitCode · 로컬 채팅 준비', cancellable: true},
      async (progress, token) => {
        const sub = token.onCancellationRequested(() => controller.abort());
        if (token.isCancellationRequested) controller.abort();
        try {
          signal.throwIfAborted();
          if (offline) {
            let binary = (deps.locate || findExecutable)('ollama', [
              process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama'),
              '/Applications/Ollama.app/Contents/Resources', '/opt/homebrew/bin', '/usr/local/bin']);
            if (!binary) {
              progress.report({message: 'Ollama 런타임 설치 중…'});
              binary = await (deps.install || installRuntime)(vscode, context, signal);
            }
            progress.report({message: 'Ollama 서버 시작 중…'});
            await (deps.start || startServer)(binary, config.endpoint, signal);
            try { return await probe(config, signal); }
            catch (error) { if (error.code !== 'MODEL_MISSING') throw error; }
          }
          progress.report({message: config.model + ' 다운로드 중…'});
          await (deps.pull || pullModel)(config, value => progress.report(value), signal);
          return await probe(config, signal);
        } catch (error) {
          if (signal.aborted) throw new Error('로컬 채팅 준비를 취소했습니다. 연결 확인을 눌러 다시 시작하세요.');
          throw error;
        } finally { sub.dispose(); }
      });
  }
  return {...adapter,
    status() {
      if (!vscode.workspace.isTrusted) return Promise.reject(new Error('로컬 모델 준비에는 신뢰하는 작업 영역이 필요합니다.'));
      const config = settings(), key = JSON.stringify([config.endpoint, config.model]);
      if (!pending.has(key)) {
        const controller = new AbortController();
        const task = prepare(config, controller).finally(() => pending.delete(key));
        pending.set(key, {controller, task});
      }
      return pending.get(key).task;
    },
    dispose() { for (const {controller} of pending.values()) controller.abort(); }
  };
}
module.exports = {createManagedOllamaAdapter};
