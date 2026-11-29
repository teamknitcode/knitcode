# Code Map 로컬 시각화 비교

> 이 문서는 2026-11-26 로컬 작업 기록입니다. `out/` 파일은 공유 대상이 아닙니다. 팀 공유 버전의 실행·수정은 [DEVELOPMENT_KO.md](DEVELOPMENT_KO.md)를 기준으로 합니다.

기존 분석 결과를 공간적으로 탐색하는 Code Map을 추가했다. 분석 엔진과 데이터 형식은 유지하며, 기존 A·B 화면도 상단에서 계속 사용할 수 있다. 커밋·푸시·PR은 진행하지 않았다.

## B 모드 로컬 AI 대화

설치 파일: `out/local-chat-20261126/knitcode-local-chat.vsix`. 변경 전 소스·설치 파일은 같은 폴더의 `before-chat.zip`, `knitcode-before.vsix`에 보관했다.

**B · 구조 이해 → 프로젝트에 질문하기**에서 질문을 입력한다. 오른쪽의 기존 FAQ는 추천 질문으로 대화를 시작한다. 기존 규칙 기반 안내는 **정적 분석의 빠른 안내**에서 계속 확인할 수 있다.

- 현재 선택한 함수·파일·영역과 질문에 맞는 코드, README, 정적 호출 후보를 추려서 보낸다. 프로젝트 전체를 매번 보내거나 모델을 재학습하지 않는다.
- 최근 대화 맥락으로 후속 질문을 이어간다. **취소 / 대화 지우기 / 연결 확인**을 지원한다. 재분석하면 대화와 근거 연결을 초기화한다.
- 답변의 근거 파일을 클릭하면 코드를 열고, 함수 근거의 **A 모드 ↗**로 정밀 분석에 이동한다. 출처 ID와 현재 소스 버전을 확인한 뒤 이동한다.
- 소스가 분석 이후 변경됐거나 답변 생성 중 바뀌면 재분석을 요청한다. 근거 ID 검증은 내용의 정확성 검증이 아니며, 생성 설명과 조건 분기는 원문 코드와 대조해야 한다.

기본 대화 모델은 `qwen3:8b`다. 이번 36GB Apple Silicon 환경에서 사용했고, 실제 Flask 요청 처리·조건 분기·후속 질문을 원문과 대조했다. 모든 답변의 정확성을 보장하는 평가는 아니다.

모델 서버는 `127.0.0.1:11434`에서 실행한다. 이번 실험의 Ollama 실행 파일·모델은 `out/local-tools/ollama/`에 저장했고 시스템 PATH나 로그인 서비스는 변경하지 않았다. 서버를 다시 시작할 때 저장소 루트에서 실행한다.

```sh
bash scripts/start_local_chat.sh
```

스크립트는 `OLLAMA_NO_CLOUD=1`로 클라우드 기능을 끄고 실행한다. 서버를 실행한 터미널에서 Ctrl+C로 중지할 수 있다. 다른 컴퓨터에서는 [공식 Ollama](https://ollama.com/download)를 설치하고 모델을 내려받아 같은 로컬 서버 주소로 실행하면 된다. 대화 어댑터는 외부 주소·클라우드 모델을 허용하지 않는다.

이번 컴퓨터에는 모델 다운로드까지 완료했다. 다른 컴퓨터나 모델을 지운 환경에서는 서버 실행 후 별도 터미널에서 `ollama pull qwen3:8b`를 실행한다. 이번 작업 폴더의 실행 파일을 직접 쓸 때는 `out/local-tools/ollama/ollama pull qwen3:8b`다. 처음 로드하는 질문은 후속 질문보다 오래 걸릴 수 있다.

VS Code 설정에서 `knitcodeStatic.localChatEndpoint`, `localChatModel`, `localChatTimeout`을 변경할 수 있다. CodeT5 함수 요약은 별도 모델로 유지한다. [Ollama Chat API](https://docs.ollama.com/api/chat)의 구조화 JSON 응답을 사용하며, 새 모델 서버를 지원하려면 기존 모델 게이트웨이에 다른 대화 어댑터를 연결하면 된다.

검증 자료는 `out/local-chat-20261126/`에 저장한다. `npm --prefix vscode-extension run test:chat`는 루프백 통신, 대화 맥락, 취소, 소스 변경, 가짜 인용, 실제 분석 자료의 수집 범위를 확인한다. `browser-check/`는 실제 Flask 자료와 로컬 모델로 질문·후속 질문·근거 파일·A 모드 이동을 확인한 화면과 결과다.

## A B Git 화면 개편

현재 설치 파일은 `out/ui-redesign-20261126/knitcode-workbench-local.vsix`다. 이번 개편 직전 소스와 설치 파일은 같은 폴더의 `workspace-before.zip`, `manifest.json`, `knitcode-before.vsix`에 별도로 보관했다.

업데이트 뒤에도 큰 로고의 이전 화면이 열려 있고 ‘분석 준비 중’에서 움직이지 않으면 기존 KnitCode 탭을 닫고 **Developer: Reload Window → knitcode: Open Call Flow**로 다시 연다. 설치된 파일과 이미 열린 Webview가 서로 다른 버전일 수 있다. 수정본은 진행·실패 상태를 상단과 Code Map에 표시하며, 화면이 늦게 준비되면 호스트의 완료 결과를 다시 요청한다. 호스트 로그는 VS Code **출력 → KnitCode Analysis**에서 확인한다.

Flask 실제 83파일을 설치된 분석기로 다시 분석하고, 지도 함수 1,457개·호출 관계 757개 렌더링 및 상태 표시·재전달 경로도 검증했다. 결과는 `out/ui-redesign-20261126/browser-check-flask/`에 있다.

- **공통:** 작은 프로젝트 헤더, 모드 탭, 재분석·패널 아이콘과 실제 프로젝트 통계 스트립을 적용했다. 기존 분석 상태·파싱 제외·계산 한도 설명은 **분석 상세**에서 확인한다.
- **A 탐색기:** 폴더 → 파일 → 클래스 → 메서드 계층, 짧은 이름, 전체 이름 툴팁, 선택 위치 스크롤, 검색 결과 없음 안내를 제공한다. 탐색기와 Git 패널은 접거나 너비를 조절할 수 있다.
- **A 중앙:** 선택 심볼 → 호출 지표 → 지역 호출 그래프 → AI 해설 → 실행 관측 → 상세 근거 순서다. 많은 관계는 처음 3개 이후 접어서 표시한다. 기존 호출 단계·되돌리기·필터·테스트 호출자·소스 이동 기능을 유지한다.
- **Code Map 연결:** A의 **Code Map에서 보기**로 해당 함수에 이동한다. 기존 지도 배치·카메라 애니메이션은 유지하며 공개 탐색 연결만 추가했다.
- **Git:** 기본 폭은 280px다. 변경 횟수와 커밋 타임라인을 강조하고, 공동 변경 파일명은 짧게 표시한다. 집계 기간·제외 조건·인과관계가 아니라는 설명과 심층 분석 탭은 보존한다. 좁은 화면에서는 열린 Git 패널이 중앙 화면 위에 겹쳐 표시된다.
- **B:** 역할 계층·실제 폴더 보기, 정적 연결, FAQ, 선택 영역의 심볼·파일 탐색을 유지한다. 대표 항목만 지도에 보여주고 분류 설명은 펼쳐서 읽는다.

지표는 단위를 구분한다. 프로젝트 내부/외부/미확정은 기존 `status_summary`의 **호출 지점 수**, 심볼 호출자·호출 대상은 **서로 다른 내부 노드 수**, 동적 값은 **검증된 프로파일 호출 이벤트 수**다. 실행 기록이 없으면 `—`이며 검증된 0회와 다르다. 부분 실행 기록 여부는 툴팁과 실행 관측 섹션에서 확인한다. 동적 값 흐름처럼 이 이벤트 횟수를 제공하지 않는 기록은 기존 근거 설명으로 표시하며 숫자를 만들지 않는다.

공통 디자인은 `media/workbench.css`, 표시 보조 함수와 자체 SVG 아이콘은 `media/workbench.js`에 있다. 외부 UI 프레임워크나 CDN을 추가하지 않았다. 기존 분석 Python 코드와 모델 추론·번역 구현은 변경하지 않았다.

실제 입력 84함수/63관계 및 2,128함수/2,852관계로 브라우저에서 통계 값, A 첫 진입, 검색·패널·탭, 소스 이동 메시지, Code Map 왕복·좌표 유지, B 보기 전환·FAQ, 다크/라이트와 800px 화면을 확인했다. 화면·결과는 `out/ui-redesign-20261126/browser-check/`, `browser-check-large/`에 저장한다. 실제 VS Code Extension Host 안에서의 사용감은 설치 후 확인한다.

```sh
npm --prefix vscode-extension run test:map
npm --prefix vscode-extension run test:summary
.venv/bin/python -m unittest tests.test_vscode_extension tests.test_vscode_changes tests.test_local_summary_device -q
npm --prefix vscode-extension run test:ui:browser
.venv/bin/python scripts/package_extension.py --output out/ui-redesign-20261126/knitcode-workbench-local.vsix
```

## 기존 버전 보존

기준 커밋: `5bb7634e3de9f7d82ff21b40bda8f83e91c7823e`. 작업 전 로컬 수정과 미추적 파일까지 포함한 1,173개 파일을 보관했다.

| 보관물 | 저장소 기준 경로 |
| --- | --- |
| 작업 전 소스 | `out/ui-baseline-20261126/workspace-before.zip` |
| 파일별 SHA256·기준 커밋 | `out/ui-baseline-20261126/manifest.json` |
| 기존 수정 사항·상태 | 같은 폴더의 `working-changes.patch`, `status.txt` |
| 기존 설치 파일 | `out/ui-baseline-20261126/knitcode-before.vsix` |
| 새 설치 파일 | `out/ui-baseline-20261126/knitcode-code-map-local.vsix` |

`out/`은 Git에서 제외된 로컬 보관 위치다. 비교할 때 두 VSIX를 번갈아 설치하면 된다. 소스를 되돌릴 때는 ZIP을 별도 폴더에 풀어 필요한 파일만 비교·복구한다. 기존 실험 파일을 덮어쓰지 않는다.

## 실행과 조작

1. VS Code 확장 화면의 `Install from VSIX…`에서 새 VSIX를 선택한다.
2. 창을 다시 로드하고 Python 프로젝트에서 `knitcode: Open Call Flow`를 실행한다.
3. 상단 **Code Map**에서 새 지도를, **A · 정밀 분석 / B · 구조 이해**에서 기존 화면을 비교한다.

- 프로젝트명 아래에 README에서 추출한 소개를 두 줄로 표시한다. 긴 소개는 **더 보기 / 접기**로 펼치며, 소개 위에 마우스를 올리면 출처 파일과 줄 번호를 확인할 수 있다. 소개가 없으면 이 영역을 숨긴다.
- 왼쪽 검색은 함수명·클래스·파일 경로를 대상으로 하며 모듈/파일별 접기·펼치기를 지원한다.
- 함수 선택 시 현재 카메라 위치에서 약 600–900ms 동안 이동·확대한다. 연속 선택은 이전 이동을 취소한다.
- 보라색은 선택 함수, 녹색은 caller, 황색은 callee다. Focus를 끄면 주변 전체 맥락을 볼 수 있다.
- 휠로 확대·축소하고 드래그로 이동한다. **Fit all**은 선택을 해제하고 전체 지도로 돌아간다.
- 축소하면 모듈 분포, 중간 배율에서는 함수명, 확대하면 선택·인접 함수의 시그니처와 경로를 표시한다.
- 노드 더블클릭 또는 선택 카드의 **소스 열기**로 코드에 이동한다. **A 모드 상세**에서 기존 분석 근거·Git 기능을 사용할 수 있다.
- 함수 선택으로 배치를 다시 계산하지 않는다. 우측 상단 `↻` 또는 새 분석 결과 로딩 시에만 배치를 새로 계산한다.

## 구현 범위

Sigma.js 3.0.2 + Graphology 0.26.0으로 WebGL 지도를 렌더링하고 ForceAtlas2 0.10.1 Worker로 초기 배치를 계산한다. 탐색 목록은 보이는 행만 생성하고, 레이블은 확대 수준과 충돌 조건에 따라 제한한다. 외부 CDN 없이 번들에 포함했다.

새 지도는 기존 `nodes`와 `edges`에서 함수·메서드·람다 및 함수 사이 호출 관계를 추출한다. 원래 ID와 소스 이동 경로를 재사용하며 정적·동적 분석 코드를 변경하지 않는다. 그래프에 표시되는 정적 호출 후보는 실제 실행이 확인된 호출과 구분해서 해석해야 한다.

주요 변경은 `src/code-map/`, `media/code-map.js`, `media/code-map.css`이며, 기존 `extension.js`와 `media/map.js`에는 탭·데이터·소스 이동 연결만 추가했다. 기존 A/B 렌더러는 유지했다.

## 확인 결과

| 실제 분석 입력 | 지도 함수 수 | 지도 호출 관계 수 | 결과 |
| --- | ---: | ---: | --- |
| `runtime_validation` | 84 | 63 | 통과 |
| 저장소의 실제 Python 소스 스냅샷 | 2,128 | 2,852 | 통과 |

큰 입력은 Git 추적 Python 파일 229개를 경로와 바이트 그대로 복사한 뒤 기존 분석기로 분석했다. 의도적으로 문법 오류가 있는 테스트 fixture 2개는 분석기가 제외했다. 원본 파일 해시는 `source-snapshot.json`에 보관했다.

브라우저 검증은 실제 Webview HTML·번들·CSP를 사용하고 VS Code 메시지 전달 부분만 대체했다. 연속 선택, 중간 애니메이션, 중앙 정렬, 좌표 유지, 상세 표시, 소스 이동 메시지, A/B 전환, 테마 변경, 동작 줄이기 설정과 좁은 화면을 확인했다. 두 입력 모두 콘솔 오류가 없었다. 기존 확장 테스트 5개와 지도 모델 테스트 3개도 통과했다.

결과와 화면 캡처: `out/ui-baseline-20261126/browser-check/`, `browser-check-large/`. Chrome headless 소프트웨어 WebGL 환경의 기능 검증이며 VS Code Extension Host 안에서의 최종 사용감과 하드웨어별 프레임 성능은 직접 확인이 필요하다.

## 재빌드

Node.js 22 이상에서 저장소 루트 기준으로 실행한다. 이번 작업에서 사용한 로컬 Node는 `out/local-tools/node-v22.16.0-darwin-arm64/bin`에 있다.

```sh
npm --prefix vscode-extension ci
npm --prefix vscode-extension run build:map
npm --prefix vscode-extension run test:map
.venv/bin/python -m unittest tests.test_vscode_extension tests.test_vscode_changes -q
.venv/bin/python scripts/package_extension.py --output out/ui-baseline-20261126/knitcode-code-map-local.vsix
```

지도 모델 테스트의 실제 입력이 없으면 먼저 생성한다. 브라우저 테스트는 로컬 Playwright와 Chrome이 필요하며 경로는 `KNITCODE_PLAYWRIGHT_MODULE`, `KNITCODE_CHROME` 환경변수로 바꿀 수 있다.

```sh
mkdir -p out/ui-baseline-20261126
.venv/bin/python -I -B vscode_export.py runtime_validation > out/ui-baseline-20261126/runtime-validation-data.json
npm --prefix vscode-extension run test:map:browser
```

## A 모드 설명과 모델 연결부

A 모드의 생성 설명은 **역할 · 모델 요약 / 주요 동작 · 정적 근거 / 입력·반환 선언**으로 표시한다. 역할은 생성 설명의 첫 문장을 사용하고, 원문 전체는 접어둔다. 주요 동작은 기존 AST 분석 근거를 최대 3개 사용하며, 입력·반환은 코드에 선언된 시그니처를 표시한다. 근거가 없는 항목은 만들지 않는다. 미완성·코드 형태의 모델 출력은 정상 역할 설명으로 제시하지 않는다.

현재 기본 모델은 기존 CodeT5다. `natural_language/model-gateway.js`가 공통 인터페이스를, `model-adapters.js`가 CodeT5 연결을 담당한다. 컨트롤러와 화면은 모델의 프로세스·통신 방식 대신 이 인터페이스를 사용한다. B 모드 대화 UI와 외부 모델 접속은 이번 변경에 포함하지 않았다.

새 모델을 연결할 때 어댑터에 다음 계약을 구현하고 `createModelGateway()`에 등록한다.

| 항목 | 계약 |
| --- | --- |
| 식별 | `id`, `name`, `version` |
| 요약 | `summarize({bundle, model, preference, context, signal})` → `{summaries, seconds?, deviceName?, reused?}` |
| 요약 항목 | `{source, english?, korean?, truncated?, outputTruncated?, codeLike?}`. `source`는 전달받은 `bundle.payload.sources`의 ID이며, 각 소스당 결과 하나가 필요하다. |
| 대화 | `chat({messages, sources, signal})` → `{text, sourceIds}`. 근거 ID는 전달한 `sources` 안에 있어야 한다. |
| 캐시 | 선택적인 `cacheKey(request)`. 실제 모델·장치·엔드포인트 등의 변경을 구분한다. API 키 같은 비밀값은 포함하지 않는다. |
| UI·설치 | 선택적인 `inputNotice`, `notices`, `installation(request)`, `setup(request)` |

요약과 대화에 서로 다른 어댑터를 지정할 수 있다. CodeT5는 요약 기능만 제공하며, 대화 모델을 등록하지 않은 상태의 대화 요청은 명시적으로 실패한다. 요청 취소와 응답 근거 ID 검증은 게이트웨이에서 처리한다. 실제 API/로컬 서버 통신과 인증은 새 어댑터에서 구현해야 한다.

```js
const gateway = createModelGateway({
  providers: [codeT5Adapter, chatAdapter], // chatAdapter는 별도 구현
  summaryProvider: 'codet5',
  chatProvider: chatAdapter.id
});
attachLocalAnalysis(options, {gateway});
```

검증 명령: `npm --prefix vscode-extension run test:summary`. 모델 교체·캐시 격리·취소·잘못된 근거 응답·항목형 렌더링을 확인한다. 실제 설치된 CodeT5-base와 Argos 번역으로 저장소의 함수 하나를 생성해 화면에서도 확인했다. 추론 성능 비교용 측정은 아니다. 변경 전 A 모드 파일은 `out/ui-baseline-20261126/a-mode-before-structured-summary.zip`에 보관했다.
