# knitcode 0.5.2

Python 프로젝트의 구조, 함수 호출 관계와 Git 변경 맥락을 탐색하는 VS Code 확장입니다. A 모드에서 코드를 요약하고 B 모드에서 프로젝트에 대해 질문할 수 있습니다.

- **[설치·실행·소스 수정 안내](DEVELOPMENT_KO.md)** — 팀원용 시작점, F5 개발 실행, 빌드·테스트, 모델 설정
- **0.5.2 설치 파일 만들기** — 저장소 루트에서 `python scripts/package_extension.py` 실행
- **[화면과 기능 소개](docs/notion-ui-share-20261129/KnitCode_UI_TEAM_SHARE_KO.md)** — 팀 공유·노션용 문서와 실제 화면 캡처
- [기존 상세 사용 안내](USER_GUIDE_KO.md) · [기존 기능·데이터 구조](VISUALIZATION_KO.md) — 이전 화면 기준 설명도 포함

## 시작하기

VS Code 1.85+, Python 3.10+가 필요합니다. 확장 화면의 `… → Install from VSIX...`로 설치하고 `Developer: Reload Window`를 실행하세요. Python 프로젝트 폴더를 연 뒤 명령 팔레트에서 **`knitcode: Open Call Flow`**를 실행합니다. Python 경로는 `knitcodeStatic.pythonPath`로 지정할 수 있습니다.

| 화면 | 주요 기능 |
|---|---|
| Code Map | 원형 노드, 모듈별 색상, 함수 검색, 부드러운 카메라 이동, 호출자·호출 대상 강조, 확대 수준별 정보 표시 |
| A · 정밀 분석 | 코드 탐색, 호출 근거, 항목형 요약, 소스 이동, Git 변경 맥락 |
| B · 구조 이해 | 구조·폴더 탐색, 선택 영역 설명, Local·ChatGPT·Claude 질의응답과 근거 링크 |
| 공통 | 다크·라이트 테마, 프로젝트 소개, 분석 상태·오류 표시, 화면 간 선택 연동 |

Code Map은 Sigma.js + Graphology + ForceAtlas2로 구현합니다. 기존 분석 결과를 재사용하며, 함수 선택만으로 전체 레이아웃을 다시 계산하지 않습니다. 정적·동적 분석 로직은 이번 UI 변경에서 수정하지 않습니다.

기본 탐색에는 추가 Python 패키지와 AI 모델이 필요하지 않습니다. A 모드 CodeT5 요약과 B 모드 Ollama 대화는 별도 설치하는 선택 기능입니다. 생성 설명은 분석 근거와 구분해서 읽어야 합니다. 호출 연결은 정적 분석 후보이며, 관찰되지 않은 실행까지 증명하지 않습니다.

## B 모드에서 모델 선택하기

**B · 구조 이해 → 프로젝트에 질문하기**에서 답변 모델을 선택하세요. 기본값은 Local입니다. 각 모델의 대화 기록과 작성 중인 질문은 패널을 열어 둔 동안 따로 보관됩니다.

| 선택 | 연결 방법 |
|---|---|
| Local | 이 컴퓨터에서 Ollama를 실행하고 사용할 모델을 내려받은 뒤 **연결 확인**을 누르세요. |
| ChatGPT (Codex) | 최신 Codex CLI를 설치한 뒤 **ChatGPT 로그인**으로 브라우저 로그인을 완료하세요. 이미 CLI에 ChatGPT 계정으로 로그인했다면 바로 질문할 수 있습니다. [Codex CLI](https://developers.openai.com/codex/cli/) |
| Claude | 최신 VS Code에서 GitHub Copilot Chat을 활성화하세요. **GitHub Copilot 로그인** 후 **연결 확인**을 누르고 VS Code의 모델 사용 요청을 허용하세요. 해당 계정에서 이용 가능한 Claude 모델을 사용합니다. [VS Code 모델 연결](https://code.visualstudio.com/api/extension-guides/ai/language-model) |

ChatGPT와 Claude를 선택하면 질문을 보낼 때 관련 코드 발췌, 분석 근거와 해당 모델의 최근 대화가 선택한 서비스로 전달됩니다. 후속 질문, 답변 취소, 근거 파일 열기는 같은 채팅창에서 사용할 수 있습니다.

연결한 뒤 **모델**을 선택하면 **추론 깊이**에서 해당 모델의 단계를 고를 수 있습니다. Codex는 CLI 모델 목록을, Claude는 현재 GitHub Copilot 계정의 모델을 사용합니다. Claude의 적응형 추론 모델에서는 기본·low·medium·high를 고를 수 있습니다. 추론 설정을 제공하지 않는 모델이나 이전 VS Code 버전에서는 모델 기본값을 사용합니다.

**다른 계정으로 로그인**을 누르면 ChatGPT는 브라우저에서 새로 로그인합니다. 새 로그인이 성공하면 이 VS Code 작업 영역의 KnitCode에 적용되고, 기존 터미널의 Codex 계정은 계속 사용할 수 있습니다. Claude는 VS Code의 GitHub Copilot Chat 계정 선택 창에서 원하는 GitHub 계정을 선택한 뒤 **연결 확인**을 누르세요. 계정을 전환하면 해당 제공자의 이전 대화 맥락을 지웁니다.

## 개발 명령

저장소 루트에서 실행합니다. Node.js 22+와 npm이 필요합니다.

```bash
npm --prefix vscode-extension ci
npm --prefix vscode-extension run build:map
npm --prefix vscode-extension test
python3 scripts/package_extension.py
```

설치 파일은 `dist/knitcode-static-0.5.2.vsix`에 생성됩니다. [개발 안내](DEVELOPMENT_KO.md)
