# knitcode 0.5.0

Python 프로젝트의 구조, 함수 호출 관계와 Git 변경 맥락을 탐색하는 VS Code 확장입니다. **Code Map → A 정밀 분석 → B 구조 이해**로 연결되는 코드 탐색 화면과 선택적인 로컬 AI 요약·대화를 제공합니다.

- **[설치·실행·소스 수정 안내](DEVELOPMENT_KO.md)** — 팀원용 시작점, F5 개발 실행, 빌드·테스트, 모델 설정
- **[0.5.0 설치 파일](../releases/knitcode-0.5.0/knitcode-static-0.5.0.vsix)** — Download raw file로 내려받아 VS Code에서 설치
- **[화면과 기능 소개](docs/notion-ui-share-20261129/KnitCode_UI_TEAM_SHARE_KO.md)** — 팀 공유·노션용 문서와 실제 화면 캡처
- [기존 상세 사용 안내](USER_GUIDE_KO.md) · [기존 기능·데이터 구조](VISUALIZATION_KO.md) — 이전 화면 기준 설명도 포함

## 시작하기

VS Code 1.85+, Python 3.10+가 필요합니다. 확장 화면의 `… → Install from VSIX...`로 설치하고 `Developer: Reload Window`를 실행하세요. Python 프로젝트 폴더를 연 뒤 명령 팔레트에서 **`knitcode: Open Call Flow`**를 실행합니다. Python 경로는 `knitcodeStatic.pythonPath`로 지정할 수 있습니다.

| 화면 | 주요 기능 |
|---|---|
| Code Map | 원형 노드, 모듈별 색상, 함수 검색, 부드러운 카메라 이동, 호출자·호출 대상 강조, 확대 수준별 정보 표시 |
| A · 정밀 분석 | 코드 탐색, 호출 근거, 항목형 요약, 소스 이동, Git 변경 맥락 |
| B · 구조 이해 | 구조·폴더 탐색, 선택 영역 설명, 근거 링크가 있는 로컬 AI 질의응답 |
| 공통 | 다크·라이트 테마, 프로젝트 소개, 분석 상태·오류 표시, 화면 간 선택 연동 |

Code Map은 Sigma.js + Graphology + ForceAtlas2로 구현합니다. 기존 분석 결과를 재사용하며, 함수 선택만으로 전체 레이아웃을 다시 계산하지 않습니다. 정적·동적 분석 로직은 이번 UI 변경에서 수정하지 않습니다.

기본 탐색에는 추가 Python 패키지와 AI 모델이 필요하지 않습니다. A 모드 CodeT5 요약과 B 모드 Ollama 대화는 별도 설치하는 선택 기능입니다. 생성 설명은 분석 근거와 구분해서 읽어야 합니다. 호출 연결은 정적 분석 후보이며, 관찰되지 않은 실행까지 증명하지 않습니다.

## 개발 명령

저장소 루트에서 실행합니다. Node.js 22+와 npm이 필요합니다.

```bash
npm --prefix vscode-extension ci
npm --prefix vscode-extension run build:map
npm --prefix vscode-extension test
python3 scripts/package_extension.py
```

설치 파일은 `dist/knitcode-static-0.5.0.vsix`에 생성됩니다. 자세한 수정 위치, F5 실행과 로컬 AI 설정은 [개발 안내](DEVELOPMENT_KO.md)를 참고하세요.
