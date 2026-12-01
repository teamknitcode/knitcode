'use strict';
const {execFile} = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {findExecutable} = require('./executable');
const {accountPrompt, parseAccountAnswer} = require('./chat-prompt');
const {resolveChatOptions} = require('./chat-options');

const models = [
  {id: 'sonnet', name: 'Claude Sonnet', efforts: ['low', 'medium', 'high']},
  {id: 'opus', name: 'Claude Opus', efforts: ['low', 'medium', 'high']},
  {id: 'haiku', name: 'Claude Haiku', efforts: []}
];
function findClaude() {
  const binary = findExecutable('claude', [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']);
  if (!binary) throw new Error('Claude Code CLI를 찾지 못했습니다. 공식 설치 안내(https://code.claude.com/docs/en/setup)에 따라 설치한 뒤 연결을 다시 확인하세요.');
  return binary;
}

// Login, status and print must all see the same Claude Code account and endpoint.
function accountEnv() {
  const env = {...process.env};
  for (const key of Object.keys(env)) {
    if (/^(ANTHROPIC_|CLAUDE_CODE_(?:USE_|OAUTH|API_KEY)|CLAUDECODE$)/i.test(key)) delete env[key];
  }
  return env;
}
const authFlags = ['--setting-sources='];
function runClaude(binary, args, {cwd = os.tmpdir(), signal, input, timeout = 15000} = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, {cwd, env: accountEnv(), signal, timeout, windowsHide: true, maxBuffer: 256 * 1024, encoding: 'utf8'},
      (error, stdout, stderr) => {
        if (signal?.aborted) return reject(new Error('질문을 취소했습니다.'));
        if (error?.killed) return reject(new Error('Claude Code 응답 시간이 초과되었습니다.'));
        // auth status also writes JSON when signed out (exit code 1).
        if (!error || (args.includes('status') && error.code === 1 && stdout.trim())) return resolve(stdout);
        const detail = stdout + stderr;
        if (/rate limit|usage limit|429/i.test(detail)) return reject(new Error('Claude 계정의 사용 한도에 도달했습니다.'));
        if (/not logged in|authentication_error|401/i.test(detail)) return reject(new Error('Claude Code에서 다시 로그인한 뒤 연결을 확인하세요.'));
        if (/model.*(access|available|exist)|403/i.test(detail)) return reject(new Error('이 Claude 계정에서 사용할 수 있는 모델을 선택하세요.'));
        reject(new Error('Claude Code 실행에 실패했습니다. CLI 버전과 네트워크 연결을 확인하세요.'));
      });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function createClaudeChatAdapter(vscode, {locate = findClaude, run = runClaude, onAccountChange = () => {}, ensureInstalled} = {}) {
  let loginTask, terminal, identity;
  async function session(signal) {
    if(ensureInstalled && !await ensureInstalled())throw new Error('Claude Code 설치를 완료한 뒤 다시 연결하세요.');
    let info;
    const raw = await run(locate(), [...authFlags, 'auth', 'status', '--json'], {signal});
    try { info = JSON.parse(raw); } catch { throw new Error('Claude Code 로그인 상태를 읽지 못했습니다. CLI를 업데이트해주세요.'); }
    if (info?.loggedIn !== true || info.authMethod !== 'claude.ai' || info.apiProvider !== 'firstParty') {
      throw new Error('Claude 계정 로그인이 필요합니다. Claude 로그인 버튼을 눌러주세요.');
    }
    return info;
  }
  function remember(info) {
    const next = JSON.stringify([info.email, info.orgId]);
    const changed = identity !== undefined && identity !== next;
    identity = next;
    return changed;
  }
  async function login() {
    if(ensureInstalled && !await ensureInstalled())return false;
    terminal = vscode.window.createTerminal({name: 'KnitCode · Claude 로그인', cwd: os.tmpdir(),
      shellPath: locate(), shellArgs: [...authFlags, 'auth', 'login', '--claudeai'], strictEnv: true, env: accountEnv()});
    const {terminalExit}=require('./claude-setup');
    const code = await terminalExit(vscode, terminal);
    if (code !== 0) return false;
    remember(await session());
    onAccountChange();
    return true;
  }
  return {
    id: 'claude', name: 'Claude Code', version: '2',
    async status(signal) {
      if (loginTask) await loginTask;
      const info = await session(signal);
      if (remember(info)) onAccountChange();
      return {model: 'Claude Code', accountLabel: info.email || 'Claude 계정', models};
    },
    login() {
      if (loginTask) { terminal?.show(); return loginTask; }
      loginTask = login().finally(() => { loginTask = terminal = undefined; });
      return loginTask;
    },
    async chat(request) {
      if (loginTask) throw new Error('Claude 로그인을 마친 뒤 질문해주세요.');
      const info = await session(request.signal);
      if (remember(info)) {
        onAccountChange();
        throw new Error('Claude 계정이 변경되었습니다. 새 계정으로 다시 질문하세요.');
      }
      const {model, effort} = resolveChatOptions(models, request.options);
      const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'knitcode-claude-'));
      try {
        const args = [...authFlags, '--safe-mode', '-p', '--output-format', 'text', '--tools', '',
          '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands', '--no-session-persistence'];
        if (model) args.push('--model', model.id);
        if (effort) args.push('--effort', effort);
        const started = Date.now();
        const answer = await run(locate(), args, {cwd, signal: request.signal, timeout: 180000, input: accountPrompt(request)});
        return {...parseAccountAnswer(answer), model: model?.name || 'Claude Code', effort, seconds: (Date.now() - started) / 1000};
      } finally { await fs.rm(cwd, {recursive: true, force: true}); }
    },
    dispose() { terminal?.dispose(); }
  };
}
module.exports = {createClaudeChatAdapter,findClaude};
