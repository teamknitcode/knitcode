# KnitCode 실행·수정 안내

채택한 코드맵·정밀 분석·전체 구조 화면과 로컬 AI 대화를 팀원이 실행하고 수정하기 위한 안내입니다. 정적·동적 분석 엔진은 기존 구현을 사용합니다.

## 설치해서 사용하기

1. 저장소 루트에서 `python scripts/package_extension.py`를 실행해 `dist/knitcode-static-0.5.9.vsix`를 만듭니다.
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
| 정밀 분석 호출 흐름 | `media/map.js`, `media/map.css` |
| 전체 구조 탐색 | `media/bmode.js`, `media/bmode.css` |
| 항목형 요약·대화 화면 | `media/natural_language/` |
| 모델 선택·교체 규약 | `natural_language/model-gateway.js`, `model-adapters.js` |
| 대화 맥락·요청 제어·Ollama 통신 | `natural_language/chat-context.js`, `chat-controller.js`, `ollama-chat.js` |
| 전체 구조 계정 연결 | `natural_language/codex-chat.js`, `claude-chat.js` |

위 경로는 `vscode-extension/` 기준입니다. **`media/code-map.js`는 생성 파일**입니다. `src/code-map/`을 수정한 뒤 `npm run build:map`으로 다시 생성하여 소스와 번들을 함께 커밋하세요. 반복 작업에는 `npm run watch:map`을 사용합니다. 수정 후 개발 창을 다시 로드하고 Code Map을 다시 여세요. 일반 JS/CSS는 번들링 없이 확장에 포함됩니다.

## 로컬 AI 준비

신뢰하는 프로젝트에서 **knitcode: Open Call Flow**를 열면 요약과 채팅 준비를 백그라운드에서 시작합니다. 다운로드 도중에도 코드 탐색과 정적 분석을 사용할 수 있습니다.

- 정밀 분석은 설치된 Python 3.11~3.13으로 전용 가상환경을 만들고 CodeT5와 한국어 번역 모델을 준비합니다. 인터프리터 위치는 `knitcodeStatic.localSetupPython`으로 지정할 수 있습니다.
- 전체 구조는 설정된 루프백 주소에서 Ollama 서버를 확인합니다. 서버가 꺼져 있으면 기존 실행 파일을 찾아 시작합니다. 실행 파일도 없으면 확장 전역 저장소에 운영체제와 아키텍처에 맞는 공식 배포본을 내려받아 SHA-256을 확인하고 설치합니다. x64·ARM64 Windows, macOS, Linux 배포본을 지원합니다. 확장이 시작한 서버는 다른 창에서도 재사용할 수 있도록 백그라운드에서 실행됩니다.
- 기본 주소는 `http://127.0.0.1:11434`, 모델은 `qwen3:8b`입니다. 서버에 모델이 없으면 자동으로 내려받습니다. VS Code 알림에서 진행률을 확인하거나 취소할 수 있습니다. 모델을 변경하려면 `knitcodeStatic.localChatModel`을 설정하세요.
- 전체 구조의 **연결 확인**으로 로컬 채팅 준비를 다시 시도할 수 있습니다. **knitcode: Set Up Local Code Model**은 요약과 채팅 준비를 함께 실행합니다.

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

패키지는 `dist/knitcode-static-0.5.9.vsix`에 생성됩니다. Python 분석기와 빌드된 Webview가 함께 포함되므로 사용자에게 `node_modules`를 전달할 필요가 없습니다. 모델·가상환경·개인 `out/` 결과는 공유하지 않습니다.

## 화면 참고

[팀 공유용 문서와 실제 화면 캡처](docs/notion-ui-share-20261129/KnitCode_UI_TEAM_SHARE_KO.md)를 참고하세요. [로컬 작업 기록](LOCAL_CODE_MAP_KO.md)의 `out/` 경로는 당시 개인 환경의 기록이며 새 체크아웃에 포함되지 않습니다. 현재 실행·개발 절차는 이 문서를 기준으로 합니다.

## Codex·Claude Code 자동 설치

신뢰한 프로젝트에서 KnitCode를 실행하면 Codex와 Claude Code 실행 파일을 확인하고, 없는 도구는 선택 창 없이 공식 네이티브 설치 프로그램으로 설치합니다. Node.js/npm 설치는 필요하지 않습니다. 이미 사용할 수 있는 CLI나 Codex 공식 확장의 실행 파일이 있으면 재설치하지 않습니다.

설치 상태·오류는 알림과 전용 설치 터미널에 표시됩니다. 완료 후 실행 파일을 다시 확인합니다. 실패하면 연결 확인 또는 로그인 버튼으로 재시도할 수 있습니다. 계정 로그인은 전체 구조에서 별도로 진행합니다. 설치 중에도 기존 정적 코드 탐색은 계속 사용할 수 있습니다.

공식 설치 안내: [Codex](https://github.com/openai/codex#installing-and-running-codex-cli) · [Claude Code](https://code.claude.com/docs/en/setup).
