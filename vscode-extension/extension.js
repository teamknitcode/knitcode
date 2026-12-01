const vscode = require("vscode");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const os = require("os");
const { execFile } = require("child_process");

function activate(context) {
  const claudeSetup = require('./natural_language/claude-setup').createClaudeSetup(vscode, context);
  const codexSetup = require('./natural_language/codex-setup').createCodexSetup(vscode, context);
  context.subscriptions.push(claudeSetup,codexSetup);
  if(vscode.workspace.isTrusted)for(const setup of [codexSetup,claudeSetup])void setup.ensure().catch(error=>vscode.window.showErrorMessage(error.message));
  const localProvider = require("./natural_language/local-provider");
  const localChat = require("./natural_language/ollama-setup").createManagedOllamaAdapter(vscode, context);
  context.subscriptions.push(localChat, { dispose: localProvider.closeWorker });

  function prepareModels(background) {
    if (!vscode.workspace.isTrusted) return;
    return Promise.all([
      localProvider.setup(vscode, context, undefined, { background }),
      localChat.status().catch(error => vscode.window.showErrorMessage(error.message)),
    ]);
  }

  context.subscriptions.push(
    vscode.commands.registerCommand("knitcodeStatic.setupLocalGpu", () =>
      localProvider.setup(vscode, context, "cuda"),
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("knitcodeStatic.setupLocalModel", () =>
      prepareModels(false),
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("knitcodeStatic.open", async () => {
      if (!vscode.workspace.isTrusted) return;
      if (
        (vscode.workspace.workspaceFolders || []).some(
          (f) => f.uri.scheme !== "file",
        )
      ) {
        vscode.window.showErrorMessage(
          "knitcode는 로컬 파일 시스템 프로젝트가 필요합니다.",
        );
        return;
      }
      const folders = vscode.workspace.workspaceFolders || [];
      const folder =
        folders.length === 1
          ? folders[0]
          : await vscode.window.showWorkspaceFolderPick();
      if (!folder) {
        vscode.window.showInformationMessage(
          "먼저 분석할 프로젝트 폴더를 열어주세요.",
        );
        return;
      }
      void prepareModels(true).catch(error => vscode.window.showErrorMessage(error.message));
      const root = folder.uri.fsPath;
      const activeFile = vscode.window.activeTextEditor?.document.uri;
      const initialFile =
        activeFile?.scheme === "file"
          ? path.relative(root, activeFile.fsPath).split(path.sep).join("/")
          : undefined;
      const media = vscode.Uri.joinPath(context.extensionUri, "media");
      const panel = vscode.window.createWebviewPanel(
        "knitcodeStatic.map",
        `knitcode · ${folder.name}`,
        vscode.ViewColumn.Beside,
        {
          enableScripts: true,
          localResourceRoots: [media],
          retainContextWhenHidden: true,
        },
      );
      panel.iconPath = vscode.Uri.joinPath(media, "icon.png");
      const nonce = crypto.randomBytes(16).toString("hex");
      const resource = (name) =>
        panel.webview.asWebviewUri(vscode.Uri.joinPath(media, name));
      panel.webview.html = `<!doctype html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}'; worker-src ${panel.webview.cspSource} blob:;"><link rel="stylesheet" href="${resource("map.css")}"><link rel="stylesheet" href="${resource("bmode.css")}"><link rel="stylesheet" href="${resource("code-map.css")}"><link rel="stylesheet" href="${resource("natural_language/a-view.css")}"><link rel="stylesheet" href="${resource("workbench.css")}"><link rel="stylesheet" href="${resource("natural_language/chat-view.css")}"></head><body>
      <header><div class="brand"><svg class="brand-logo" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><defs><linearGradient id="kc-logo-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4F8CFF"/><stop offset="1" stop-color="#7B61FF"/></linearGradient></defs><rect width="128" height="128" rx="30" fill="url(#kc-logo-g)"/><g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"><path d="M40 30V98"/><path d="M40 76L86 38"/><path d="M60 62L88 96"/></g><g fill="#fff"><circle cx="40" cy="30" r="11"/><circle cx="88" cy="38" r="10"/><circle cx="88" cy="96" r="10"/></g><circle cx="60" cy="60" r="10" fill="#6474FF" stroke="#fff" stroke-width="6"/></svg><b>knitcode</b><span class="brand-divider">/</span><span id="header-project">Python project</span></div><div class="header-actions"><button id="toggle-explorer" aria-controls="code-browser" aria-expanded="true">탐색기 접기</button>
      <button id="mode-map" aria-pressed="true">
  <svg viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="1.8"
       stroke-linecap="round" stroke-linejoin="round"
       aria-hidden="true">
    <circle cx="12" cy="4.5" r="2.5"/>
    <circle cx="4.5" cy="19" r="2.5"/>
    <circle cx="19.5" cy="19" r="2.5"/>
    <circle cx="12" cy="12" r="2.5"/>
    <path d="M12 7v2.5M10 13.5l-4 3.5M14 13.5l4 3.5"/>
  </svg>
  <span>코드맵</span>
</button>

<button id="mode-b" aria-pressed="false">
  <svg viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="1.8"
       stroke-linecap="round" stroke-linejoin="round"
       aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="2"/>
    <path d="M3 9h18M9 9v12"/>
  </svg>
  <span>전체 구조</span>
</button>

<button id="mode-a" aria-pressed="false">
  <svg viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="1.8"
       stroke-linecap="round" stroke-linejoin="round"
       aria-hidden="true">
    <path d="M4 8V5a1 1 0 0 1 1-1h3
             M16 4h3a1 1 0 0 1 1 1v3
             M20 16v3a1 1 0 0 1-1 1h-3
             M8 20H5a1 1 0 0 1-1-1v-3"/>
    <circle cx="11" cy="11" r="3.5"/>
    <path d="m14 14 3 3"/>
  </svg>
  <span>정밀 분석</span>
</button>



      <button id="toggle-history" aria-controls="git-sidebar" aria-expanded="true">Git 패널 접기</button><button id="refresh">재분석</button></div></header>
      <div class="analysis-bar"><section id="project-metrics" aria-label="프로젝트 분석 통계"><span class="metrics-loading">분석 결과를 준비하고 있습니다…</span></section><div id="analysis-progress" class="kc-analysis-progress" role="progressbar" aria-valuemin="0" aria-valuemax="6" aria-valuenow="0" aria-label="분석 단계 진행" hidden></div><span id="analysis-state" role="status" aria-live="polite">화면 준비 중…</span><details id="analysis-details"><summary title="분석 범위·파싱 제외·계산 한도 확인">분석 상세</summary><p id="status" role="status">분석 준비 중…</p></details></div>
      <section id="kc-loading" class="kc-loading" aria-live="polite"><div class="kc-loading-card"><svg class="kc-loading-logo" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><defs><linearGradient id="kc-logo-g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4F8CFF"/><stop offset="1" stop-color="#7B61FF"/></linearGradient></defs><rect width="128" height="128" rx="30" fill="url(#kc-logo-g2)"/><g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"><path d="M40 30V98"/><path d="M40 76L86 38"/><path d="M60 62L88 96"/></g><g fill="#fff"><circle cx="40" cy="30" r="11"/><circle cx="88" cy="38" r="10"/><circle cx="88" cy="96" r="10"/></g><circle cx="60" cy="60" r="10" fill="#6474FF" stroke="#fff" stroke-width="6"/></svg><h2 id="kc-loading-title">프로젝트를 읽고 있어요</h2><p id="kc-loading-text"></p><div class="kc-analysis-progress" role="progressbar" aria-valuemin="0" aria-valuemax="6" aria-valuenow="0" aria-label="분석 단계 진행"></div><small id="kc-loading-detail"></small><div class="kc-loading-actions" hidden><button id="kc-loading-retry" type="button">다시 시도</button></div></div></section><section id="code-map" hidden aria-label="함수 코드 지도"></section><main id="layout"><aside class="browser" id="code-browser"><div class="explorer-heading">
    <span class="panel-label">코드 탐색기</span>
    <button id="collapse-explorer"
            type="button"
            aria-controls="code-browser">
        ‹ 접기
    </button>
</div><div class="explorer-search"><span id="explorer-search-icon" aria-hidden="true"></span><input id="search" placeholder="파일·함수 검색" aria-label="파일·함수 검색"></div><div id="explorer-file-count" aria-live="polite"></div><div id="tree"></div></aside>
      <button id="reopen-explorer"
        type="button"
        title="탐색기 열기"
        aria-label="탐색기 열기"
        aria-controls="code-browser"
        hidden>›</button>

<div id="browser-resize" class="panel-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-label="파일 탐색 너비" aria-controls="code-browser"></div><section class="workspace">
<section id="project-introduction" aria-label="프로젝트 소개"></section>
  <section id="analysis-view-panel">

  <div id="analysis-view-header">
    <span id="analysis-view-title">프로젝트 탐색</span>

    <button id="toggle-map"
            type="button"
            role="switch"
            aria-checked="false"
            aria-label="함수 중심 보기">
      <span>함수 중심 보기</span>
      <span class="view-switch-track"
            aria-hidden="true"></span>
    </button>
  </div>

  <nav id="breadcrumbs"
       aria-label="현재 탐색 위치"></nav>

  <div id="focus"></div>

  <section id="project-map"
           aria-label="프로젝트 지도"
           hidden></section>

  <div id="local-flow-panel">
  <nav id="flow-controls" aria-label="호출 관계 조작">

  <h3>지역 호출 관계</h3>

  <div class="flow-controls-actions">
    <button id="back">← 이전 선택</button>
    <button id="less">− 단계</button>
    <span id="depth"></span>
    <button id="more">+ 단계</button>
    <button id="maximize-flow" type="button" class="graph-max-button" aria-pressed="false">최대화</button>
  </div>

</nav>

  <div id="flow"
       aria-label="함수 중심 호출 흐름"></div>
  </div>

  <section id="evidence"></section>

</section>

<section id="a-explanation"
         aria-label="AI 코드 해설"></section>

<section id="dynamic-analysis"
         aria-label="실행 관측 정보"></section>

</section>
      <div id="history-resize" class="panel-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Git 패널 너비" aria-controls="git-sidebar"></div>
      <aside class="history" id="git-sidebar"><div class="git-heading"><h2>파일의 변경 맥락</h2><button id="collapse-history" aria-label="Git 패널 접기" aria-controls="git-sidebar">접기 ›</button></div><p id="history-file"></p><div class="git-tabs" role="tablist" aria-label="Git 보기"><button id="cochange-tab" role="tab" aria-controls="history" aria-selected="true">함께 변경</button><button id="history-tab" role="tab" aria-controls="history" aria-selected="false" tabindex="-1">변경 이력</button><button id="insights-tab" role="tab" aria-controls="git-insights" aria-selected="false" tabindex="-1">심층 분석</button></div><div id="history" role="tabpanel" aria-labelledby="cochange-tab"></div><section id="git-insights" class="git-validation-section" role="tabpanel" aria-labelledby="insights-tab" hidden><section id="working-changes"></section><p>작성자별 변경 · 함수 핫스팟 · 공동 변경</p><button id="git-validation-run">Git 상세 분석 다시 실행</button> <button id="git-validation-report">정적분석 + Git 통합 보고서 ↗</button><p id="git-validation-status" role="status">분석 대기 중</p>
      <div id="git-validation-panel"></div></section>
</aside>

<button id="reopen-history"
        type="button"
        title="Git 패널 열기"
        aria-label="Git 패널 열기"
        aria-controls="git-sidebar"
        hidden>‹</button>

</main>
      <section id="b-mode" hidden aria-label="KnitCode B 모드 구조 이해">
        <div class="b-hero"><div><h1>프로젝트 전체 구조</h1><p id="b-overview">분석 결과를 불러오는 중입니다.</p></div><div class="b-kpis"><div><strong id="b-stat-files">—</strong><small>파일</small></div><div><strong id="b-stat-groups">—</strong><small>구성 영역</small></div><div><strong id="b-stat-links">—</strong><small>영역 간 호출 관계</small></div></div></div>
        <div class="b-top">
          <section id="b-map-panel" class="b-map-panel" aria-label="아키텍처 지도"><div class="b-panel-heading"><div><h2>전체 아키텍처 · 기능별 그룹</h2><p>함수·클래스 단위 역할 후보와 근거가 있는 정적 호출 연결선</p></div><div class="b-toolbar"><label>보기 방식 <select id="b-view-style" aria-label="아키텍처 분류 기준"><option value="roles">역할 계층</option><option value="folders">실제 폴더</option></select></label><label><input id="b-show-tests" type="checkbox"> 테스트 포함</label><button id="b-reset">전체 보기</button><button id="maximize-b" type="button" class="graph-max-button" aria-pressed="false">최대화</button></div></div><div id="b-map-scroll" class="b-map-scroll"><div id="b-canvas" class="b-canvas"><svg id="b-links" role="img" aria-label="구성 영역 사이의 호출 관계"></svg><div id="b-group-grid" class="b-group-grid"></div></div></div><p class="b-legend" id="b-legend">영역을 누르면 구성 파일과 함수를 볼 수 있습니다.</p></section>

        <section class="b-detail" aria-label="선택한 영역 상세 보기"><div class="b-panel-heading"><div><h2 id="b-selection-title">영역을 선택하세요</h2><p id="b-selection-subtitle">패키지 → 파일 → 함수 순서로 살펴볼 수 있습니다.</p></div><div class="b-detail-actions"><button id="b-open-a" disabled>선택 함수 정밀 분석</button><button id="b-open-code" disabled>소스코드 열기 ↗</button></div></div><div id="b-detail-content" class="b-detail-content"><p class="b-placeholder">지도에서 구성 요소를 선택하면 해당 위치의 파일과 함수가 이곳에 표시됩니다.</p></div></section>
        </div>
          <aside class="b-guide" aria-label="프로젝트 탐색 질문"><div class="b-panel-heading"><div><h2>무엇이 궁금한가요?</h2><p>추천 질문으로 선택한 AI 모델과 대화를 시작합니다.</p></div></div><div class="b-questions"><button data-b-question="entry">어디서부터 읽을까?</button><button data-b-question="service">핵심 처리 영역은?</button><button data-b-question="data">데이터 저장·조회는 어디서?</button><button data-b-question="external">외부 API 연동은?</button><button data-b-question="connected">어떤 영역이 많이 연결될까?</button><button data-b-question="files">파일이 많은 영역은?</button><button data-b-question="changes">최근 변경된 영역은?</button></div><details class="b-scope"><summary>분류와 연결의 해석 기준</summary><p class="b-disclaimer">기능 이름은 자동 분류 후보이며 AST 근거와 이름 추정을 구분합니다. 연결선은 정적 호출 후보로 실행 순서·데이터 흐름을 증명하지 않습니다.</p></details></aside>
        <section id="b-chat" aria-label="AI 프로젝트 대화">
          <div class="chat-heading"><h2>프로젝트에 질문하기</h2>
            <div class="chat-providers" role="group" aria-label="답변 모델 선택">
              <button data-provider="local" aria-pressed="true">Local</button>
              <button data-provider="codex" aria-pressed="false">ChatGPT (Codex)</button>
              <button data-provider="claude" aria-pressed="false">Claude</button>
            </div>
          </div>
          <div class="chat-heading chat-account"><p id="b-chat-connection" role="status">로컬 모델 연결 확인 중…</p>
            <div class="chat-tools"><button id="b-chat-login" hidden>로그인</button><button id="b-chat-switch" hidden>다른 계정으로 로그인</button><button id="b-chat-check">연결 확인</button><button id="b-chat-clear">대화 지우기</button></div>
          </div>
          <div id="b-chat-options" hidden>
            <label>모델 <select id="b-chat-model"></select></label>
            <label>추론 깊이 <select id="b-chat-effort"></select></label>
          </div>
          <p id="b-chat-scope" class="chat-footer">질문과 관련 소스 일부를 이 컴퓨터의 Ollama에 전달합니다.</p>
          <div id="b-chat-messages" role="log" aria-label="프로젝트 대화"><p class="chat-empty">프로젝트나 선택한 영역에 대해 질문해보세요. 답변에 사용한 파일과 함수 근거를 함께 표시합니다.</p></div>
          <div class="chat-composer"><textarea id="b-chat-input" maxlength="1500" rows="2" aria-label="프로젝트 질문" placeholder="예: 이 프로젝트의 요청 처리 흐름은 어떻게 되나요?"></textarea><button id="b-chat-cancel" hidden>취소</button><button id="b-chat-send">질문하기 ↗</button></div>
          <p id="b-chat-notice" role="status"></p><p class="chat-footer">Enter로 전송 · Shift+Enter로 줄바꿈</p>
        </section><details class="b-answer-panel" aria-label="질문 답변 및 영역 설명"><summary>정적 분석의 빠른 안내</summary><div class="b-answer-heading"><span>QUESTION &amp; AREA INSIGHT</span><h2 id="b-answer-heading">선택한 영역 요약</h2></div><div id="b-question-answer" class="b-question-answer" role="status">관심 있는 질문이나 지도 속 영역을 선택해보세요.</div></details>

      </section>
      <script nonce="${nonce}" src="${resource("workbench.js")}"></script><script nonce="${nonce}" src="${resource("natural_language/local-view.js")}"></script>
      <script nonce="${nonce}" src="${resource("natural_language/a-view.js")}"></script>
      <script nonce="${nonce}" src="${resource("map.js")}"></script><script nonce="${nonce}" src="${resource("bmode.js")}"></script><script nonce="${nonce}" src="${resource("code-map.js")}"></script><script nonce="${nonce}" src="${resource("natural_language/chat-view.js")}"></script></body></html>`;
      let child,
        gitChild,
        reportChild,
        disposed = false,
        data,
        busy = false;
      let latestStatus = {
        type: "status",
        state: "loading",
        text: "분석 준비 중…",
      };
      const analysisOutput =
        vscode.window.createOutputChannel("KnitCode Analysis");
      panel.onDidDispose(() => analysisOutput.dispose());
      let analysisStartedAt;
      function publishStatus(state, text, progress) {
        latestStatus = { type: "status", state, text, progress, startedAt: state === "loading" ? analysisStartedAt : undefined };
        panel.webview.postMessage(latestStatus);
        analysisOutput.appendLine(`[${state}] ${text}`);
      }
      panel.onDidDispose(() => {
        disposed = true;
        if (child) child.kill();
        if (gitChild) gitChild.kill();
        if (reportChild) reportChild.kill();
      });
      const resetLocal = require("./natural_language/host").attachLocalAnalysis(
        {
          vscode,
          context,
          folder,
          root,
          panel,
          getData: () => data,
          isBusy: () => busy,
          safeFile,
          chatAdapter: localChat,
          claudeSetup,
          codexSetup,
        },
      );
      function sendSnapshot() {
        if (data)
          panel.webview.postMessage({ type: "data", data, initialFile });
        if (!data || latestStatus.state !== "complete")
          panel.webview.postMessage(latestStatus);
      }
      async function analyze() {
        if (busy || disposed) return;
        busy = true;
        resetLocal();
        analysisStartedAt = Date.now();
        publishStatus("loading", "분석 준비 중…", {step:0,total:6});
        const config = vscode.workspace.getConfiguration(
          "knitcodeStatic",
          folder.uri,
        );
        const bundled = path.join(context.extensionPath, "vendor");
        const engine = fs.existsSync(path.join(bundled, "vscode_export.py"))
          ? bundled
          : path.dirname(context.extensionPath);
        const python =
          config.get("pythonPath") ||
          (process.platform === "win32" ? "python" : "python3");
        const started = Date.now();
        analysisOutput.appendLine(
          `Python: ${python} · 프로젝트: ${root} · 엔진: ${engine}`,
        );
        child = execFile(
          python,
          [
            "-I",
            "-B",
            path.join(engine, "vscode_export.py"),
            root,
            "--progress",
            "--days",
            String(config.get("historyDays")),
            "--limit",
            String(config.get("commitLimit")),
          ],
          {
            cwd: engine,
            env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
            maxBuffer: 64 * 1024 * 1024,
            timeout: 180000,
          },
          (error, stdout, stderr) => {
            busy = false;
            child = undefined;
            if (disposed) return;
            if (error) {
              const reason = error.killed
                ? "분석 시간 제한(180초)을 초과했습니다."
                : error.code === "ENOENT"
                  ? `Python 실행 파일을 찾지 못했습니다: ${python}`
                  : stderr || error.message;
              publishStatus(
                "error",
                `분석 실패: ${reason} · 출력 > KnitCode Analysis에서 확인하세요.`,
              );
              return;
            }
            try {
              data = JSON.parse(stdout);
              latestStatus = {
                type: "status",
                state: "complete",
                text: `분석 완료 · ${data.summary.files}개 Python 파일`,
              };
              analysisOutput.appendLine(
                `분석 완료: ${((Date.now() - started) / 1000).toFixed(1)}초 · ${data.nodes.length}개 노드 · ${Buffer.byteLength(stdout)} bytes`,
              );
              panel.webview.postMessage({ type: "data", data, initialFile });
              if (config.get("gitValidationAutoRun", true))
                analyzeGitValidation();
            } catch (e) {
              publishStatus("error", `결과를 읽지 못했습니다: ${e.message}`);
            }
          },
        );
        let progressBuffer = '';
        child?.stderr?.on('data', chunk => {
          progressBuffer += chunk.toString();
          const lines = progressBuffer.split('\n'); progressBuffer = lines.pop();
          for (const line of lines) {
            if (!line.startsWith('KNITCODE_PROGRESS ')) continue;
            try {
              const p = JSON.parse(line.slice(18));
              if (disposed || !busy || !Number.isInteger(p.step) || p.total !== 6 || p.step < 0 || p.step > 6 || typeof p.text !== 'string') continue;
              publishStatus('loading', `${p.text} · ${p.step}/${p.total}단계 완료`, p);
            } catch { /* Non-progress stderr is retained by execFile for error reporting. */ }
          }
        });
      }

      // KnitCode Git Validation UI PATCH v1: extra analysis never blocks static flow.
      async function analyzeGitValidation() {
        if (disposed || gitChild) return;
        const config = vscode.workspace.getConfiguration(
          "knitcodeStatic",
          folder.uri,
        );
        const bundled = path.join(context.extensionPath, "vendor");
        const engine = fs.existsSync(path.join(bundled, "vscode_export.py"))
          ? bundled
          : path.dirname(context.extensionPath);
        const script = path.join(
          engine,
          "git_validation",
          "vscode_json_cli.py",
        );
        if (!fs.existsSync(script)) {
          panel.webview.postMessage({
            type: "gitValidationStatus",
            text: "Git Validation 파일이 확장에 포함되지 않았습니다. 최신 VSIX를 다시 패키징하세요.",
          });
          return;
        }
        const python =
          config.get("pythonPath") ||
          (process.platform === "win32" ? "python" : "python3");
        panel.webview.postMessage({
          type: "gitValidationStatus",
          text: "Git 변경 이력과 함수 핫스팟 분석 중…",
        });
        gitChild = execFile(
          python,
          [
            "-I",
            "-B",
            script,
            root,
            "--commits",
            String(config.get("gitValidationCommitLimit", 50)),
          ],
          {
            cwd: engine,
            env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
            maxBuffer: 16 * 1024 * 1024,
            timeout: 180000,
          },
          (error, stdout, stderr) => {
            gitChild = undefined;
            if (disposed) return;
            if (error) {
              panel.webview.postMessage({
                type: "gitValidationStatus",
                text: `Git 분석 실패: ${stderr || error.message}`,
              });
              return;
            }
            try {
              panel.webview.postMessage({
                type: "gitValidation",
                data: JSON.parse(stdout),
              });
            } catch (e) {
              panel.webview.postMessage({
                type: "gitValidationStatus",
                text: `Git 분석 결과 파싱 실패: ${e.message}`,
              });
            }
          },
        );
      }
      async function openGitValidationReport() {
        if (disposed || reportChild) return;
        const config = vscode.workspace.getConfiguration(
          "knitcodeStatic",
          folder.uri,
        );
        const bundled = path.join(context.extensionPath, "vendor");
        const engine = fs.existsSync(path.join(bundled, "vscode_export.py"))
          ? bundled
          : path.dirname(context.extensionPath);
        const script = path.join(engine, "git_validation", "integrated_cli.py");
        if (!fs.existsSync(script)) {
          vscode.window.showErrorMessage(
            "Git Validation 통합 CLI가 없습니다. 전체 git_validation/ 파일과 패키징 상태를 확인하세요.",
          );
          return;
        }
        const python =
          config.get("pythonPath") ||
          (process.platform === "win32" ? "python" : "python3");
        const out = fs.mkdtempSync(
          path.join(os.tmpdir(), "knitcode-git-report-"),
        );
        panel.webview.postMessage({
          type: "gitValidationStatus",
          text: "동일 커밋의 정적분석 + Git 통합 보고서 생성 중…",
        });
        reportChild = execFile(
          python,
          [
            "-I",
            "-B",
            script,
            root,
            "--commits",
            String(config.get("gitValidationCommitLimit", 50)),
            "--output",
            out,
          ],
          {
            cwd: engine,
            env: {
              ...process.env,
              PYTHONDONTWRITEBYTECODE: "1",
              GIT_TERMINAL_PROMPT: "0",
            },
            maxBuffer: 16 * 1024 * 1024,
            timeout: 600000,
          },
          async (error, stdout, stderr) => {
            reportChild = undefined;
            if (disposed) return;
            if (error) {
              panel.webview.postMessage({
                type: "gitValidationStatus",
                text: `통합 보고서 생성 실패: ${stderr || error.message}`,
              });
              return;
            }
            const report = path.join(out, "index.html");
            if (!fs.existsSync(report)) {
              panel.webview.postMessage({
                type: "gitValidationStatus",
                text: "통합 보고서 파일을 찾을 수 없습니다.",
              });
              return;
            }
            panel.webview.postMessage({
              type: "gitValidationStatus",
              text: "통합 보고서 생성 완료 · 브라우저에서 열기",
            });
            try {
              await vscode.env.openExternal(vscode.Uri.file(report));
            } catch (e) {
              vscode.window.showErrorMessage(
                `보고서 열기 실패: ${e.message} · 위치: ${report}`,
              );
            }
          },
        );
      }
      async function safeFile(relative) {
        if (typeof relative !== "string" || path.isAbsolute(relative))
          throw new Error("잘못된 파일 경로");
        const target = await fs.promises.realpath(path.resolve(root, relative));
        const base = await fs.promises.realpath(root);
        const rel = path.relative(base, target);
        if (
          rel.startsWith(".." + path.sep) ||
          rel === ".." ||
          path.isAbsolute(rel)
        )
          throw new Error("프로젝트 밖의 파일");
        return vscode.Uri.file(target);
      }
      panel.webview.onDidReceiveMessage(async (message) => {
        try {
          if (!message || typeof message !== "object") return;
          if (message.type === "ready") {
            analysisOutput.appendLine("Webview ready 수신");
            if (data || busy) sendSnapshot();
            else await analyze();
          }
          if (message.type === "viewReady") {
            analysisOutput.appendLine("Code Map ready 수신");
            sendSnapshot();
          }
          if (message.type === "refresh") await analyze();
          if (message.type === "gitValidationRun") await analyzeGitValidation();
          if (message.type === "gitValidationReport")
            await openGitValidationReport();
          if (message.type === "open" && data) {
            const node = data.nodes.find((n) => n.id === message.id);
            if (!node) return;
            const line =
              Number.isInteger(message.line) &&
              (data.edges.some(
                (e) => e.source === node.id && e.lineno === message.line,
              ) ||
                data.call_statuses.some(
                  (c) =>
                    c.file === node.file &&
                    (node.type === "file" || c.caller_id === node.id) &&
                    c.line === message.line,
                ))
                ? message.line
                : node.lineno || 1;
            const document = await vscode.workspace.openTextDocument(
              await safeFile(node.file),
            );
            const position = new vscode.Position(
              Math.min(Math.max(0, line - 1), document.lineCount - 1),
              0,
            );
            await vscode.window.showTextDocument(document, {
              viewColumn: vscode.ViewColumn.One,
              selection: new vscode.Range(position, position),
            });
          }
          if (message.type === "commit" && data) {
            const commit = data.history.commits.find(
              (c) => c.sha === message.sha,
            );
            if (!commit) return;
            execFile(
              "git",
              [
                "-C",
                root,
                "show",
                "--format=fuller",
                "--stat",
                "--patch",
                commit.sha,
                "--",
                ".",
              ],
              { maxBuffer: 16 * 1024 * 1024, timeout: 30000 },
              async (error, text) => {
                if (error) {
                  vscode.window.showErrorMessage(error.message);
                  return;
                }
                const doc = await vscode.workspace.openTextDocument({
                  language: "diff",
                  content: text,
                });
                await vscode.window.showTextDocument(
                  doc,
                  vscode.ViewColumn.One,
                );
              },
            );
          }
        } catch (error) {
          vscode.window.showErrorMessage(`knitcode: ${error.message}`);
        }
      });
    }),
  );
}
module.exports = { activate };
