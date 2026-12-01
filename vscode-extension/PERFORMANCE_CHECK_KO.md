# 정밀 분석 UI 성능 확인 · 2026-12-01

실제 KnitCode 소스 분석 결과(227파일·2,764노드·8,550엣지)를 Chrome headless 환경에서 사용했습니다. Django 자체 측정은 아닙니다. 각 동작을 7회 동기 실행한 중앙값이며, 페인트 시간이나 실제 사용자 입력에서 화면 갱신까지의 전체 지연을 의미하지 않습니다.

| 동작 | 변경 전 | 변경 후 |
|---|---:|---:|
| 프로젝트 지도 갱신 | 16.5ms | 11.6ms |
| 동일 상태 탐색기 갱신 | 17.1ms | <0.1ms |
| 선택 변경 시 탐색기 갱신 | 16.4ms | <0.1ms |

프로젝트 지도는 파일·심볼 조회 인덱스와 파일 간 연결 집계를 분석 결과별로 캐시합니다. 탐색기는 같은 결과·검색어에서 함수 선택만 바뀌면 DOM을 재생성하지 않고 선택 표시와 펼침 상태를 갱신합니다. 새 분석 결과나 검색어가 들어오면 다시 구성합니다.

동일 측정 후 전체 DOM 11,624개, 지도 하위 요소 1,078개로 전후 동일합니다. 표시 노드나 관계를 삭제하지 않았으며 기존 지도 배치 방식은 유지합니다. 여전히 SVG 지도 전체 갱신과 많은 DOM의 비용은 남아 있습니다. Django 909파일에서의 사용감·GPU 페인트와 전체 분석 시간은 별도 확인이 필요합니다.

재측정은 실제 분석 JSON을 준비한 뒤 저장소 루트에서 실행합니다. Playwright Chromium을 설치하거나 `KNITCODE_CHROME`으로 설치된 Chrome을 지정하세요.

```bash
KNITCODE_UI_PROFILE=1 KNITCODE_MAP_DATA=/absolute/path/analysis.json KNITCODE_MAP_OUTPUT=/absolute/path/results node vscode-extension/tests/code-map.browser.cjs
```

수치는 `profile.json`에 저장됩니다. 기본 브라우저 회귀 검증은 함수 선택 시 DOM 재사용, 검색·중첩 클래스·화면 이동과 새 분석 결과의 캐시 무효화를 확인합니다.
