'use strict';

const {execFile} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {accountPrompt, parseAccountAnswer} = require('./chat-prompt');
const {resolveChatOptions} = require('./chat-options');

function findCodex(vscode) {
  const windows = process.platform === 'win32';
  const name = windows ? 'codex.exe' : 'codex';
  const extra=[path.join(os.homedir(),'.local','bin'),'/opt/homebrew/bin','/usr/local/bin'];
  if(windows && process.env.LOCALAPPDATA)extra.push(path.join(process.env.LOCALAPPDATA,'Programs','OpenAI','Codex','bin'));
  for (const dir of [...(process.env.PATH || '').split(path.delimiter),...extra].filter(path.isAbsolute)) {
    const candidates = [path.join(dir, name)];
    // npm on Windows exposes a .cmd shim. Launch its native binary without a shell.
    if (windows) {
      const triple = (process.arch === 'arm64' ? 'aarch64' : 'x86_64') + '-pc-windows-msvc';
      const pkg = path.join(dir, 'node_modules', '@openai', 'codex');
      const vendorRoots = [path.join(pkg, 'node_modules', '@openai', 'codex-win32-' + process.arch),
        path.join(dir, 'node_modules', '@openai', 'codex-win32-' + process.arch), pkg];
      for (const root of vendorRoots) {
        for (const sub of ['bin', 'codex']) candidates.push(path.join(root, 'vendor', triple, sub, name));
      }
    }
    for (const file of candidates) {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return file;
      } catch { /* Try the next installation. */ }
    }
  }
  // GUI VS Code often inherits a minimal PATH. Reuse the installed official extension.
  const extension = vscode?.extensions?.getExtension('openai.chatgpt');
  const platform = {darwin:'macos',linux:'linux',win32:'windows'}[process.platform];
  const architecture = {arm64:'aarch64',x64:'x86_64'}[process.arch];
  if(extension?.extensionPath && platform && architecture){
    const file=path.join(extension.extensionPath,'bin',platform+'-'+architecture,name);
    try { fs.accessSync(file,fs.constants.X_OK); if(fs.statSync(file).isFile())return file; } catch {}
  }
  throw new Error('Codex CLI를 찾지 못했습니다. npm install -g @openai/codex 후 VS Code를 다시 열어주세요.');
}

const keyVariables = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'CODEX_ACCESS_TOKEN'];
function accountEnv(profile) {
  const env = {...process.env};
  for (const key of keyVariables) delete env[key];
  if (profile) env.CODEX_HOME = profile;
  return env;
}

function runCodex(binary, args, {input, cwd = os.tmpdir(), profile, signal, timeout = 15000} = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, {cwd, env: accountEnv(profile), signal, timeout,
      windowsHide: true, maxBuffer: args.includes('models') ? 16 * 1024 * 1024 : 512 * 1024, encoding: 'utf8'}, (error, stdout, stderr) => {
      if (!error) return resolve({stdout, stderr});
      if (signal?.aborted) return reject(new Error('질문을 취소했습니다.'));
      if (error.killed) return reject(new Error('Codex 응답 시간이 초과되었습니다. 질문을 줄여 다시 시도하세요.'));
      if (error.code==='ENOENT') return reject(new Error('Codex 실행 파일을 찾지 못했습니다. VS Code를 다시 로드하고 Codex 확장 또는 CLI 설치를 확인하세요.'));
      const unsupported=stderr.match(/(?:unexpected argument|unknown (?:option|feature))[^\r\n]{0,160}/i);
      if(unsupported)return reject(new Error('설치된 Codex CLI와 실행 옵션이 호환되지 않습니다: '+unsupported[0]));
      if (args.includes('status')) return reject(new Error('ChatGPT 로그인이 필요합니다. 로그인 버튼을 눌러주세요.'));
      if (/usage limit|quota|rate limit|429/i.test(stderr)) return reject(new Error('ChatGPT 계정의 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요.'));
      reject(new Error('Codex 요청에 실패했습니다. 연결 상태와 Codex CLI 업데이트를 확인하세요.'));
    });
    // A failed or cancelled CLI can close its input before Node finishes writing.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function createCodexChatAdapter(vscode, {locate = () => findCodex(vscode), run = runCodex, context, onAccountChange = () => {}, ensureInstalled} = {}) {
  let loginTerminal, loginTask;
  const profileKey = 'bChat.codexProfile';
  const state = context?.workspaceState;
  const storage = context?.storageUri?.fsPath;
  const profilePath = slot => storage && ['a', 'b'].includes(slot) ? path.join(storage, 'codex-' + slot) : undefined;
  const currentProfile = () => profilePath(state?.get(profileKey));
  async function verifySession(profile, signal) {
    if(ensureInstalled && !await ensureInstalled())throw new Error('Codex 설치를 완료한 뒤 다시 연결하세요.');
    const {stdout, stderr} = await run(locate(), ['login', 'status'], {profile, signal});
    if (!/logged in (?:with|using) chatgpt/i.test(stdout + '\n' + stderr))
      throw new Error('ChatGPT 계정 로그인이 필요합니다. 로그인 버튼을 눌러주세요.');
  }
  async function listModels(profile, signal) {
    const {stdout} = await run(locate(), ['debug', 'models'], {profile, signal, timeout: 30000});
    return JSON.parse(stdout).models.filter(m => m.visibility === 'list' && typeof m.slug === 'string')
      .sort((a, b) => a.priority - b.priority)
      .map(m => ({id: m.slug, name: m.display_name || m.slug,
        efforts: (m.supported_reasoning_levels || []).map(level => level.effort).filter(e => typeof e === 'string'),
        defaultEffort: m.default_reasoning_level}));
  }
  async function status(signal) {
    const profile = currentProfile();
    await verifySession(profile, signal);
    const result = {model: 'ChatGPT (Codex)', accountLabel: profile ? 'KnitCode 로그인' : '기본 Codex 로그인'};
    try { return {...result, models: await listModels(profile, signal)}; }
    catch { return {...result, models: [], optionsNotice: '모델 목록을 불러오지 못했습니다. CLI 기본 설정으로 질문하거나 연결을 다시 확인하세요.'}; }
  }
  async function signIn() {
    if(ensureInstalled && !await ensureInstalled())return false;
    // Alternate between two extension-owned homes. A cancelled login cannot replace the active session.
    const slot = state?.get(profileKey) === 'a' ? 'b' : 'a';
    const profile = profilePath(slot);
    if (context && !profile) throw new Error('로그인 정보를 저장할 프로젝트 폴더를 먼저 열어주세요.');
    const env = Object.fromEntries(keyVariables.map(key => [key, null]));
    if (profile) {
      await fs.promises.mkdir(profile, {recursive: true, mode: 0o700});
      env.CODEX_HOME = profile;
    }
    const terminal = vscode.window.createTerminal({name: 'KnitCode · ChatGPT 로그인', shellPath: locate(),
      shellArgs: ['login', '-c', 'forced_login_method="chatgpt"'], cwd: os.tmpdir(), env});
    loginTerminal = terminal;
    const code = await new Promise(resolve => {
      const subscription = vscode.window.onDidCloseTerminal(closed => {
        if (closed === terminal) { subscription.dispose(); resolve(closed.exitStatus?.code); }
      });
      terminal.show();
    });
    if (code !== 0) return false;
    if (profile) {
      await verifySession(profile);
      await state.update(profileKey, slot);
    }
    onAccountChange();
    return true;
  }
  return {
    id: 'codex', name: 'ChatGPT (Codex)', version: '1', status,
    login() {
      if (loginTask) { loginTerminal?.show(); return loginTask; }
      loginTask = signIn().finally(() => { loginTask = loginTerminal = undefined; });
      return loginTask;
    },
    async chat(request) {
      if (loginTask) throw new Error('ChatGPT 계정 로그인을 마친 뒤 질문해주세요.');
      const profile = currentProfile();
      await verifySession(profile, request.signal);
      const choices = request.options || {};
      const {model, effort} = resolveChatOptions(choices.modelId || choices.effort ? await listModels(profile, request.signal) : [], choices);
      const started = Date.now();
      const cwd = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'knitcode-chat-'));
      try {
        const args = ['-a', 'never', 'exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check',
          '--sandbox', 'read-only', '-c', 'forced_login_method="chatgpt"', '-c', 'model_provider="openai"',
          '-c', 'web_search="disabled"', '--disable', 'shell_tool', '--disable', 'unified_exec',
          '--disable', 'apps', '--disable', 'plugins', '--disable', 'hooks', '--disable', 'multi_agent',
          '--output-schema', path.join(__dirname, 'chat-response.schema.json')];
        if (model) args.push('--model', model.id);
        if (effort) args.push('-c', 'model_reasoning_effort=' + JSON.stringify(effort));
        const {stdout} = await run(locate(), [...args, '-'], {cwd, profile, signal: request.signal, timeout: 180000, input: accountPrompt(request)});
        return {...parseAccountAnswer(stdout), model: model?.name || 'ChatGPT (Codex)', effort, seconds: Math.round((Date.now() - started) / 100) / 10};
      } finally {
        await fs.promises.rm(cwd, {recursive: true, force: true});
      }
    },
    dispose() { loginTerminal?.dispose(); }
  };
}

module.exports = {createCodexChatAdapter, findCodex};
