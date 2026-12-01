# KnitCode 실행·수정 안내

채택한 Code Map·A/B 화면과 로컬 AI 대화를 팀원이 실행하고 수정하기 위한 안내입니다. 정적·동적 분석 엔진은 기존 구현을 사용합니다.

## 설치해서 사용하기

1. 저장소 루트에서 `python scripts/package_extension.py`를 실행해 `dist/knitcode-static-0.5.2.vsix`를 만듭니다.
2. VS Code의 확장 화면에서 `… → Install from VSIX...`로 설치한 뒤 `Developer: Reload Window`를 실행합니다.
3. Python 프로젝트 폴더를 열고 명령 팔레트에서 `knitcode: Open Call Flow`를 실행합니다.

VS Code 1.85+, Python 3.10+가 필요합니다. Python을 찾지 못하면 `knitcodeStatic.pythonPath`를 지정하세요. 기본 시각화에는 Node.js·Ollama·추가 Python 패키지가 필요하지 않습니다. Git 기능에는 Git과 저장소 이력이 필요합니다.

## 소스로 실행하고 수정하기

개발에는 Node.js 22+와 npm을 추가로 사용합니다. 저장소를 받은 뒤 루트에서 실행하세요.

```bash
cd vscode-extension
npm ci
npm run build:map
code .
```

이 폴더를 연 VS Code에서 **F5 → Run KnitCode Extension**을 실행합니다. 새 Extension Development Host 창에 저장소의 실제 `runtime_validation` 폴더가 열립니다. 명령 팔레트에서 `knitcode: Open Call Flow`를 실행하세요. 다른 프로젝트를 검사하려면 새 창에서 원하는 폴더를 여세요.

터미널로 실행할 수도 있습니다. 아래 명령은 저장소 루트 기준입니다.

```bash
code --extensionDevelopmentPath="$PWD/vscode-extension" /path/to/python-project
```

| 수정할 부분 | 파일 |
|---|---|
| VS Code 명령·분석 실행·Webview 메시지·HTML | `extension.js` |
| Code Map 렌더링·카메라·선택 | `src/code-map/index.js` |
| 지도 데이터 변환·검색·탐색 목록 | `src/code-map/model.mjs` |
| 지도 스타일 | `media/code-map.css` |
| 공통 레이아웃·테마·아이콘 | `media/workbench.css`, `media/workbench.js` |
| A 모드 호출 흐름 | `media/map.js`, `media/map.css` |
| B 모드 구조 탐색 | `media/bmode.js`, `media/bmode.css` |
| 항목형 요약·대화 화면 | `media/natural_language/` |
| 모델 선택·교체 규약 | `natural_language/model-gateway.js`, `model-adapters.js` |
| 대화 맥락·요청 제어·Ollama 통신 | `natural_language/chat-context.js`, `chat-controller.js`, `ollama-chat.js` |
| B 모드 계정 연결 | `natural_language/codex-chat.js`, `claude-chat.js` |

위 경로는 `vscode-extension/` 기준입니다. **`media/code-map.js`는 생성 파일**입니다. `src/code-map/`을 수정한 뒤 `npm run build:map`으로 다시 생성하여 소스와 번들을 함께 커밋하세요. 반복 작업에는 `npm run watch:map`을 사용합니다. 수정 후 개발 창을 다시 로드하고 Code Map을 다시 여세요. 일반 JS/CSS는 번들링 없이 확장에 포함됩니다.

## 선택 기능: 로컬 AI

- **A 모드 요약:** `knitcode: Set Up Local Code Model`로 CodeT5와 번역 런타임을 준비합니다. 모델 설정용 Python은 3.11~3.13을 사용합니다. 정적 분석 근거와 모델 생성 설명은 화면에서 구분합니다.
- **B 모드 대화:** [Ollama](https://ollama.com/download)를 별도로 설치하고 `qwen3:8b`를 다운로드합니다. 가중치는 저장소·VSIX에 포함하지 않습니다.

macOS/Linux에서는 저장소 루트에서 다음과 같이 실행합니다. 이미 Ollama 서버가 실행 중이라면 기존 서버를 종료한 뒤 시작하세요.

```bash
sh scripts/start_local_chat.sh
# 서버를 켜 둔 채 다른 터미널에서 실행
ollama pull qwen3:8b
```

Windows PowerShell에서는 Ollama 서버를 종료한 뒤 아래 환경변수로 시작합니다. 모델 다운로드는 별도 터미널에서 같은 `ollama pull` 명령을 사용합니다.

```powershell
$env:OLLAMA_NO_CLOUD="1"
$env:OLLAMA_HOST="127.0.0.1:11434"
ollama serve
```

VS Code 설정 기본값은 `knitcodeStatic.localChatEndpoint=http://127.0.0.1:11434`, `knitcodeStatic.localChatModel=qwen3:8b`입니다. 로컬 모델을 바꾸려면 모델을 내려받고 설정을 변경합니다. 다른 제공자는 게이트웨이의 어댑터 규약에 맞춰 구현할 수 있습니다. 현재 Ollama 연결은 HTTP 루프백 주소와 로컬 모델만 허용합니다.

대화는 README, 정적 분석 결과, 선택 영역의 코드 일부와 최근 대화를 근거로 사용합니다. 전체 저장소나 동적 추적을 모두 읽는 기능은 아닙니다. 근거 링크는 소스 이동을 지원하지만 답변 내용의 정확성을 보증하지는 않습니다. 모델이 없어도 기본 탐색은 사용할 수 있습니다.

## 검증과 배포 파일 만들기

저장소 루트 기준입니다.

```bash
npm --prefix vscode-extension ci
npm --prefix vscode-extension run build:map
npm --prefix vscode-extension test
python3 -m unittest tests.test_vscode_extension tests.test_vscode_changes tests.test_local_summary_device -q
python3 scripts/package_extension.py
```

`npm test`는 저장소의 실제 `runtime_validation` 소스를 분석해 `out/ui-test/analysis.json`을 생성한 뒤 테스트합니다. Python 실행 경로는 `KNITCODE_PYTHON` 환경변수로 바꿀 수 있습니다. 테스트에 Ollama나 모델 다운로드는 필요하지 않습니다.

브라우저 검증은 별도입니다.

```bash
cd vscode-extension
npx playwright install chromium
npm run test:ui:browser
```

이미 설치한 Chrome을 쓰려면 `KNITCODE_CHROME`을 실행 파일 경로로 지정합니다. 기본 브라우저 검증은 실제 분석 결과로 지도·A/B 이동, 카메라, 테마, 레이아웃, 오류 표시를 확인합니다. 실제 VS Code 사용감과 모델 응답은 Extension Host에서도 확인하세요.

패키지는 `dist/knitcode-static-0.5.2.vsix`에 생성됩니다. Python 분석기와 빌드된 Webview가 함께 포함되므로 사용자에게 `node_modules`를 전달할 필요가 없습니다. 모델·가상환경·개인 `out/` 결과는 공유하지 않습니다.

## 화면 참고

[팀 공유용 문서와 실제 화면 캡처](docs/notion-ui-share-20261129/KnitCode_UI_TEAM_SHARE_KO.md)를 참고하세요. [로컬 작업 기록](LOCAL_CODE_MAP_KO.md)의 `out/` 경로는 당시 개인 환경의 기록이며 새 체크아웃에 포함되지 않습니다. 현재 실행·개발 절차는 이 문서를 기준으로 합니다.
