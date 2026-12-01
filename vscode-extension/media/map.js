/* Project content is rendered only as text. No project scripts are executed. */
const api = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
let lastAnalysisStatus;
let data,
  selected,
  depth = 1,
  tab = "cochange",
  trail = [];
let gitValidation;
let authorFilter = "";
let index = new Map(),
  calls = [];
let treeSelection;
let onlySelection = false,
  introExpanded = true;
const COMMIT_TYPES = {
  feature: "기능 추가",
  bugfix: "버그 수정",
  refactor: "리팩터링",
  test: "테스트",
  docs: "문서",
  chore: "빌드·설정",
  unknown: "분류 안 됨",
};
const IMPLICIT = {
  callback: "조건부 콜백 후보",
  property_get: "property 읽기 후보",
  property_set: "property 쓰기 후보",
  property_delete: "property 삭제 후보",
};
function el(tag, text, parent, action) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  if (action) node.addEventListener("click", action);
  return node;
}
function open(node, line) {
  api.postMessage({ type: "open", id: node.id, line });
}
function choose(id, remember = true, openFlow = false, origin = "selection") {
  if (!index.has(id)) return;
  const workspace = $("focus").closest(".workspace");
  const previousScroll = workspace.scrollTop;
  const flowTop = $("flow").getBoundingClientRect().top;
  if (remember && selected && selected !== id) trail.push({id: selected, scroll: previousScroll, mapMode});
  const selectionChanged = selected !== id;
  selected = id;
  window.KnitAExplanation?.select(id);
  const query = $("search").value.toLowerCase();
  const node = index.get(id);
  if (
    remember &&
    query &&
    !`${node.name} ${node.file}`.toLowerCase().includes(query)
  )
    $("search").value = "";
  if (remember && ["function", "method", "class"].includes(index.get(id).type))
    highlightedId = id;
  if (data) showMap(openFlow ? false : mapMode);
  if (!mapMode) render();
  if (shellMode !== "a" || !selectionChanged && !openFlow) return;
  if (origin === "flow") {
    if (!maxGraph) workspace.scrollTop += $("flow").getBoundingClientRect().top - flowTop;
  } else if (openFlow || !mapMode && origin === "tree") {
    scrollAnalysis(openFlow ? $("analysis-view-panel") : $("focus"));
  } else workspace.scrollTop = previousScroll;
}
function scrollAnalysis(target) {
  const workspace = $("focus").closest(".workspace");
  const offset = target === $("focus") ? $("analysis-view-header").offsetHeight : 0;
  workspace.scrollTop += target.getBoundingClientRect().top - workspace.getBoundingClientRect().top - offset;

}
function renderBreadcrumbs() {
  const box = $("breadcrumbs");
  box.replaceChildren();
  const path = el("div", undefined, box);
  path.className = "breadcrumb-path";
  path.hidden = mapMode;
  const node = index.get(selected);
  if (mapMode || !node) {
    el("span", "프로젝트 지도", path).setAttribute("aria-current", "page");
  } else {
    el("button", "프로젝트 지도", path, () => showMap(true));
    el("span", "›", path).setAttribute("aria-hidden", "true");
    if (node.type === "file")
      el("span", node.file, path).setAttribute("aria-current", "page");
    else {
      const directories = node.file.split("/").slice(0, -1);
      if (directories.length) {
        const folders = el("span", directories.join(" / "), path);
        folders.className = "breadcrumb-folders";
        folders.title = node.file;
        el("span", "/", path);
      }
      const fileLink = el("button", node.file.split("/").pop(), path, () =>
        choose("file:" + node.file),
      );
      fileLink.title = node.file;
      el("span", "›", path).setAttribute("aria-hidden", "true");
      const current = el(
        "span",
        window.KnitUI?.shortName(node) || node.name,
        path,
      );
      current.title = `${node.name} · ${node.file}`;
      current.setAttribute("aria-current", "page");
    }
  }
  const label = el("label", undefined, box);
  label.className = "selection-filter";
  const input = el("input", undefined, label);
  input.type = "checkbox";
  input.checked = onlySelection;
  input.setAttribute("aria-label", "선택한 흐름만 보기");
  el("span", "선택한 흐름만 보기", label);
  input.addEventListener("change", () => {
    onlySelection = input.checked;
    mapZoom.view = null;
    fileZoom.view = null;
    saveLayout();
    renderBreadcrumbs();
    if (mapMode) renderMap();
    else render();
  });
}
function selectionScope() {
  return selectionIsRoute()
    ? new Set(activeRoute.filter((id) => index.has(id)))
    : focusNeighborhood(highlightedId);
}
function selectionIsRoute() {
  return !highlightedId || activeRoute.includes(highlightedId);
}
function selectedCallEdges() {
  if (!onlySelection) return calls;
  const scope = selectionScope();
  return calls.filter(
    (e) =>
      scope.has(e.source) &&
      scope.has(e.target) &&
      (!selectionIsRoute() ||
        activeRoute.some(
          (id, i) => id === e.source && activeRoute[i + 1] === e.target,
        )),
  );
}
function restoreAllConnections(parent) {
  el("p", "선택한 흐름에 이 파일의 호출 관계가 없습니다.", parent);
  el("button", "전체 연결 보기", parent, () => {
    onlySelection = false;
    saveLayout();
    render();
  });
}
// Breadth-first distances on each directed side; cycles never expand indefinitely.
// pytest-style discovery: tests/ or test/ folders, test_*.py or *_test.py files.
const isTest = (node) =>
  /(^|\/)tests?\//.test(node.file) ||
  /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(node.file);
function layers(id, incoming, limit, skip) {
  const seen = new Set([id]),
    result = [];
  let frontier = [id];
  for (let step = 0; step < limit; step++) {
    const next = new Set();
    for (const edge of selectedCallEdges()) {
      const from = incoming ? edge.target : edge.source;
      const to = incoming ? edge.source : edge.target;
      if (
        frontier.includes(from) &&
        !seen.has(to) &&
        index.has(to) &&
        !skip?.(index.get(to))
      )
        next.add(to);
    }
    const ids = [...next].sort();
    ids.forEach((n) => seen.add(n));
    result.push(ids);
    frontier = ids;
  }
  return result;
}
// Rebuild immutable lookup tables only when a new analysis result arrives.
let uiLookup;
function lookup(){
  if(uiLookup?.data===data)return uiLookup;
  const byFile=new Map(),symbols=new Map(),files=[];
  for(const n of data.nodes){
    if(n.type==='file')files.push(n);
    else{if(!byFile.has(n.file))byFile.set(n.file,[]);byFile.get(n.file).push(n);}
    if(['function','method','class'].includes(n.type)){
      if(!symbols.has(n.file))symbols.set(n.file,[]);symbols.get(n.file).push(n);
    }
  }
  files.sort((a,b)=>a.file.localeCompare(b.file));
  return uiLookup={data,byFile,symbols,files,maps:new Map()};
}
const explorerOpen = new Map();
let explorerSnapshot;
const explorerButtons=new Map(),explorerFileSummaries=new Map();
function updateExplorerSelection(browser,changed){
  const old=explorerButtons.get(treeSelection),active=explorerButtons.get(selected);
  if(old && old!==active){old.classList.remove('active');old.removeAttribute('aria-current');}
  const oldFile=explorerFileSummaries.get(index.get(treeSelection)?.file);
  oldFile?.classList.remove('selected-file');
  explorerFileSummaries.get(index.get(selected)?.file)?.classList.add('selected-file');
  if(active){
    active.classList.add('active');active.setAttribute('aria-current','true');
    if(changed){
      let ancestor=active.closest('details');
      while(ancestor){ancestor.open=true;ancestor=ancestor.parentElement?.closest('details');}
      requestAnimationFrame(()=>{
        if(!active.isConnected)return;
        const panel=browser.getBoundingClientRect(),item=active.getBoundingClientRect();
        if(item.top<panel.top || item.bottom>panel.bottom)browser.scrollTop+=item.top-panel.top-panel.height/2+item.height/2;
      });
    }
  }
  treeSelection=selected;
}
function tree() {
  const browser = $("tree"),
    previousScroll = browser.scrollTop || 0,
    changed = treeSelection !== selected;
  const queryKey=$("search").value.toLowerCase();
  if(explorerSnapshot?.data===data && explorerSnapshot.query===queryKey){
    if(changed)updateExplorerSelection(browser,true);
    return;
  }
  explorerSnapshot={data,query:queryKey};explorerButtons.clear();explorerFileSummaries.clear();
  browser.replaceChildren();
  let activeButton;
  const query = queryKey,
    selectedNode = index.get(selected),
    folders = new Map([["", browser]]);
  const {byFile,files}=lookup();
  function group(parent, key, label, level, open, kind) {
    const detail = el("details", undefined, parent);
    detail.className = "explorer-group explorer-" + kind;
    detail.open =
      !!query ||
      (changed && open) ||
      (explorerOpen.has(key) ? explorerOpen.get(key) : open);
    detail.style.setProperty("--tree-level", level);
    const summary = el("summary", undefined, detail);
    summary.title = key.replace(/^(folder|file|class):/, "");
    if (window.KnitUI)
      summary.append(
        window.KnitUI.icon(
          kind === "folder"
            ? "folder-fill"
            : kind === "file"
              ? "file-fill"
              : kind,
        ),
      );
    el("span", label, summary);
    detail.addEventListener("toggle", () => explorerOpen.set(key, detail.open));
    return { detail, summary };
  }
  for (const file of files) {
    const children = byFile.get(file.file) || [],
      matches = (n) => `${n.name} ${n.file}`.toLowerCase().includes(query);
    if (!matches(file) && !children.some(matches)) continue;
    const parts = file.file.split("/");
    let parent = browser,
      path = "";
    for (let i = 0; i < parts.length - 1; i++) {
      path += (path ? "/" : "") + parts[i];
      if (!folders.has(path)) {
        const g = group(
          parent,
          "folder:" + path,
          parts[i],
          i,
          selectedNode?.file.startsWith(path + "/"),
          "folder",
        );
        folders.set(path, g.detail);
      }
      parent = folders.get(path);
    }
    const level = parts.length - 1,
      g = group(
        parent,
        "file:" + file.file,
        parts.at(-1),
        level,
        selectedNode?.file === file.file,
        "file",
      );
    explorerFileSummaries.set(file.file,g.summary);
    if (selectedNode?.file === file.file) g.summary.className = "selected-file";
    // The file's own screen opens from a small button on the file row instead of an extra tree line.
    const fileButton = el("button", "파일 보기", g.summary, (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      choose(file.id, true, true, "tree");
    });
    fileButton.className = "file-open";
    fileButton.title = `${file.file} · 파일 화면과 변경 맥락 보기`;
    const classes = children.filter((n) => n.type === "class"),
      classGroups = new Map();
    const classParent = (node) =>
      classes
        .filter(
          (c) =>
            c.id !== node.id &&
            c.lineno < node.lineno &&
            c.navigation_metadata?.end_lineno >=
              node.navigation_metadata?.end_lineno,
        )
        .sort((a, b) => b.lineno - a.lineno)[0];
    function classGroup(cls) {
      if (classGroups.has(cls.id)) return classGroups.get(cls.id);
      const owner = classParent(cls),
        parentGroup = owner ? classGroup(owner) : { detail: g.detail, level };
      const cg = group(
        parentGroup.detail,
        "class:" + cls.id,
        cls.name.split(".").pop(),
        parentGroup.level + 1,
        selectedNode?.id === cls.id ||
          (selectedNode?.file === cls.file &&
            selectedNode.lineno >= cls.lineno &&
            selectedNode.navigation_metadata?.end_lineno <=
              cls.navigation_metadata?.end_lineno),
        "class",
      );
      cg.level = parentGroup.level + 1;
      classGroups.set(cls.id, cg);
      return cg;
    }
    for (const node of children
      .filter((n) => n.type !== "module")
      .filter(
        (n) =>
          matches(file) ||
          matches(n) ||
          classes.some((c) => matches(c) && classParent(n)?.id === c.id),
      )
      .sort((a, b) => a.lineno - b.lineno)) {
      const owner = classParent(node),
        container =
          node.type === "class"
            ? classGroup(node)
            : owner
              ? classGroup(owner)
              : { detail: g.detail, level };
      const label = owner
        ? node.name.split(".").pop()
        : window.KnitUI?.shortName(node) ||
          node.name
            .split(".")
            .slice(node.type === "method" ? -2 : -1)
            .join(".");
      const isClass = node.type === "class";
      if (isClass) container.summary.replaceChildren();
      const button = el(
        "button",
        undefined,
        isClass ? container.summary : container.detail,
        (event) => {
          if (isClass) {
            event?.preventDefault?.();
            event?.stopPropagation?.();
          }
          choose(node.id, true, false, "tree");
        },
      );
      if (window.KnitUI) button.append(window.KnitUI.icon(node.type));
      el("span", label, button);
      button.className =
        "symbol" +
        (isClass ? " class-symbol" : "") +
        (node.id === selected ? " active" : "");
      explorerButtons.set(node.id,button);
      button.title = `${node.name} · ${node.file}:${node.lineno || 1}`;
      button.style.setProperty("--tree-level", container.level + 1);
      button.setAttribute("data-node-id", node.id);
      if (node.id === selected) {
        button.setAttribute("aria-current", "true");
        activeButton = button;
      }
    }
  }
  $("explorer-file-count").textContent = `분석 파일 ${files.length.toLocaleString()}개`;
  if (!browser.children.length)
    el("p", "검색 결과가 없습니다.", browser).className = "empty";
  browser.scrollTop = previousScroll;
  if (activeButton) {
    treeSelection = selected;
    if (changed)
      requestAnimationFrame(() => {
        if (activeButton.isConnected === false) return;
        const panel = browser.getBoundingClientRect(),
          item = activeButton.getBoundingClientRect();
        if (item.top < panel.top || item.bottom > panel.bottom)
          browser.scrollTop +=
            item.top - panel.top - panel.height / 2 + item.height / 2;
      });
  }
}
// node id -> commits that changed that function, from Git Validation. Rebuilt when either input reloads.
let changeCounts;
function functionChanges() {
  if (changeCounts || !gitValidation?.available || !data) return changeCounts;
  changeCounts = new Map();
  for (const [file, record] of Object.entries(gitValidation.files)) {
    const counts = new Map();
    for (const event of record.events || [])
      for (const name of event.functions)
        counts.set(name, (counts.get(name) || 0) + 1);
    const members = data.nodes.filter(
      (n) => n.file === file && ["function", "method"].includes(n.type),
    );
    for (const [name, count] of counts) {
      // Same rule as the hotspot list: only a unique match is linked to a card.
      const matches = members.filter(
        (n) => n.name === name || n.name.endsWith("." + name),
      );
      if (matches.length === 1) changeCounts.set(matches[0].id, count);
    }
  }
  return changeCounts;
}
function card(id, parent, center = false) {
  const node = index.get(id);
  const box = el("article", undefined, parent);
  box.className = "card" + (center ? " center" : "");
  box.dataset.nodeId = id;
  const head = el("div", undefined, box);
  head.className = "flow-card-head";
  if (window.KnitUI) head.append(window.KnitUI.icon(node.type));
  const name = el("button", node.name.split(".").pop(), head, () => choose(id, true, false, "flow"));
  name.className = "node-name";
  name.title = node.name;
  const source = el("button", "코드 ↗", head, () => open(node));
  if (window.KnitUI) window.KnitUI.iconButton(source, "source", "소스 열기");
  const foot = el("div", undefined, box);
  foot.className = "flow-card-foot";
  const location = el("p", `${node.file.split("/").pop()}:${node.lineno || 1}`, foot);
  location.title = node.file;
  if (!center) {
    const focus = el("button", "중심으로", foot, () => choose(id, true, false, "flow"));
    if (window.KnitUI) window.KnitUI.iconButton(focus, "focus", "중심으로 이동");
  }
  const changes = functionChanges()?.get(id);
  if (changes) {
    box.classList.add("changed");
    box.style.setProperty("--heat-level", String(Math.min(changes, 3) / 3));
    const badge = el("span", `변경 ${changes}회`, box);
    badge.className = "change-badge";
    badge.title = `최근 ${gitValidation.analyzed_commits}개 커밋 중 이 함수를 바꾼 커밋 수`;
  }
}
let flowScale = 1;
let flowObserver;

function flowScroller() {
  return $("flow").querySelector(".flow-viewport") || $("flow");
}

function flow() {
  const box = $("flow");
  const oldViewport = flowScroller();
  const previousCard = box.querySelector?.(".card.center");

  const previousVertical =
    previousCard?.dataset.nodeId === selected
      ? oldViewport.scrollTop
      : 0;

  flowObserver?.disconnect();

  let focusOffset;
  if (
    previousCard?.dataset.nodeId === selected &&
    previousCard.getClientRects().length
  ) {
        const bounds = oldViewport.getBoundingClientRect(),
      cardBounds = previousCard.getBoundingClientRect();
    if (cardBounds.left >= bounds.left && cardBounds.right <= bounds.right) {
      focusOffset = cardBounds.left + cardBounds.width / 2 - bounds.left;
    }
  }
  box.replaceChildren();
  const node = index.get(selected);
  // Step counts only mean something in the call flow, not on a file's graph.
  $("flow-controls").hidden = mapMode || node.type === "file";
  if (node.type === "file" && maxGraph?.id === "local-flow-panel") closeGraphMax();
  if (node.type === "file") {
    // A file shows its functions as a call graph; a function then opens the usual call flow.
    if (
      data.nodes.some(
        (n) =>
          n.file === node.file &&
          ["function", "method", "class"].includes(n.type),
      )
    )
      renderFileGraph(node, box);
    else el("p", "이 파일에는 분석된 함수·클래스가 없습니다.", box);
    return;
  }
  // Tests calling the focus are listed apart so they do not crowd the program flow.
  const skip = isTest(node) ? undefined : isTest;
  const incoming = layers(selected, true, depth, skip),
    outgoing = layers(selected, false, depth);
  const testCallers = skip
    ? [
        ...new Set(
          selectedCallEdges()
            .filter(
              (e) =>
                e.target === selected &&
                index.has(e.source) &&
                isTest(index.get(e.source)),
            )
            .map((e) => e.source),
        ),
      ].sort()
    : [];
    const viewport = el("div", undefined, box);
  viewport.className = "flow-viewport";

  const lanes = el("div", undefined, viewport);
  lanes.className = "lanes";
  function lane(ids, title, center = false, tests = []) {
    const col = el("section", undefined, lanes);
    col.className = "lane" + (center ? " center-lane" : "");
    el("h3", `${title} · ${ids.length}`, col);
    const content = el("div", undefined, col);
    content.className = "lane-content";
    if (!ids.length)
      el(
        "p",
        tests.length ? "테스트 외 내부 호출자 없음" : "확인된 내부 호출 없음",
        content,
      ).className = "empty";
    ids.slice(0, 3).forEach((id) => card(id, content, center));
    if (ids.length > 3) {
      const extra = el("details", undefined, content);
      el("summary", `나머지 ${ids.length - 3}개 펼치기`, extra);
      ids.slice(3).forEach((id) => card(id, extra));
    }
    if (tests.length) {
      const group = el("details", undefined, content);
      group.className = "test-callers";
      el(
        "summary",
        `🧪 이 함수를 직접 호출하는 테스트 ${tests.length}개`,
        group,
      );
      tests.forEach((id) => {
        const test = index.get(id);
        const button = el("button", `${test.name} ↗`, group, () => open(test));
        button.className = "test-caller";
        button.title = `${test.file}:${test.lineno || 1}`;
      });
    }
  }
  for (let i = depth - 1; i >= 0; i--)
    lane(
      incoming[i],
      `${i + 1}단계 호출자 →`,
      false,
      i === 0 ? testCallers : [],
    );
  lane([selected], "선택한 코드", true);
  for (let i = 0; i < depth; i++) lane(outgoing[i], `${i + 1}단계 호출 대상`);
    setupFlowZoom(box, viewport, lanes);

  requestAnimationFrame(() => {
    if (!viewport.isConnected) return;

    anchorFlowFocus(box, focusOffset);
    viewport.scrollTop = previousVertical;
    wires();
  });
  lanes.addEventListener("toggle", () => requestAnimationFrame(wires), true);
  const legend = el("div", undefined, box);
  legend.className = "flow-legend";
  const kinds = el("div", undefined, legend); kinds.className = "flow-legend-row";
  el("strong", "코드 유형", kinds);
  for (const [type, label] of [["function","함수"],["method","메서드"],["class","클래스"],["lambda","람다"],["external","외부·내장"],["unknown","미확정"]]) {
    const item = el("span", undefined, kinds);
    if (window.KnitUI) item.append(window.KnitUI.icon(type));
    el("span", label, item);
  }
  const relations = el("div", undefined, legend); relations.className = "flow-legend-row";
  el("strong", "연결 관계", relations);
  for (const [dash, label] of [["none","지원 범위 내 확정"],["5 4","조건부·범위 미표시"],["2 3","암묵 호출"]]) {
    const item = el("span", undefined, relations);
    const sample = svgEl("svg", {width:24,height:8, "aria-hidden":"true"}, item);
    svgEl("path", {d:"M0 4H24",stroke:"var(--ui-static)","stroke-width":1.5,"stroke-dasharray":dash}, sample);
    el("span", label, item);
  }
  const details = el("details", undefined, legend);
  el("summary", "분석 범위 및 상세 범례", details);
  el("small", "호출자는 왼쪽, 호출 대상은 오른쪽. 실제 실행을 보장하지 않으며 테스트 호출자는 별도로 접어 표시합니다.", details);
  if (functionChanges()?.size) {
    el("span", "Git 변경", relations).className = "flow-git-key";
    el("small", `테두리·배지: 최근 ${gitValidation.analyzed_commits}개 커밋에서 함수가 바뀐 횟수 (연함 1회 · 중간 2회 · 진함 3회 이상)`, details).className = "change-legend";
  }
  syncMaxButtons();
}

function anchorFlowFocus(box, preferredOffset) {
  const card = box.querySelector?.(".card.center");
  const viewport = box.querySelector(".flow-viewport");

  if (
    !viewport ||
    !card ||
    !card.getClientRects().length ||
    !viewport.clientWidth
  )
    return;

  const bounds = viewport.getBoundingClientRect(),
    cardBounds = card.getBoundingClientRect();

  const offset = Number.isFinite(preferredOffset)
    ? preferredOffset
    : viewport.clientWidth / 2;

  viewport.scrollLeft +=
    cardBounds.left +
    cardBounds.width / 2 -
    bounds.left -
    offset;
}
function setupFlowZoom(box, viewport, lanes) {
  const tools = el("div", undefined, box);
  tools.className = "flow-camera";

  const zoom = el("span", undefined, tools);
  zoom.className = "map-zoom";

  const minus = el(
    "button",
    "−",
    zoom,
    () => setZoom(flowScale / 1.2),
  );

  minus.setAttribute("aria-label", "호출 관계 축소");

  const value = el("output", "100%", zoom);
  value.setAttribute("aria-label", "호출 관계 배율");

  const plus = el(
    "button",
    "+",
    zoom,
    () => setZoom(flowScale * 1.2),
  );

  plus.setAttribute("aria-label", "호출 관계 확대");

  el("button", "전체 보기", tools, fit);

  el(
    "button",
    "100%",
    tools,
    () => setZoom(1),
  ).title = "기본 배율로 복귀";

  function apply() {
    lanes.style.zoom = String(flowScale);

    value.textContent =
      `${Math.round(flowScale * 100)}%`;

    minus.disabled = flowScale <= 0.1;
    plus.disabled = flowScale >= 2;

    wires();
  }

  function setZoom(next, x, y) {
    const bounds = viewport.getBoundingClientRect();

    x ??= bounds.left + viewport.clientWidth / 2;
    y ??= bounds.top + viewport.clientHeight / 2;

    const before = lanes.getBoundingClientRect();

    const px = (x - before.left) / flowScale;
    const py = (y - before.top) / flowScale;

    flowScale = Math.max(0.1, Math.min(2, next));

    apply();

    const after = lanes.getBoundingClientRect();

    viewport.scrollLeft +=
      after.left + px * flowScale - x;

    viewport.scrollTop +=
      after.top + py * flowScale - y;
  }

  function fit() {
    const height =
      parseFloat(getComputedStyle(viewport).maxHeight) ||
      viewport.clientHeight;

    setZoom(
      Math.min(
        1,
        Math.max(1, viewport.clientWidth - 4) /
          Math.max(1, lanes.offsetWidth),

        Math.max(1, height - 20) /
          Math.max(1, lanes.offsetHeight),
      ),
    );

    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
  }

  viewport.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;

      event.preventDefault();

      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? viewport.clientHeight
            : 1;

      const delta = Math.max(
        -60,
        Math.min(60, event.deltaY * unit),
      );

      setZoom(
        flowScale * Math.exp(-delta * 0.006),
        event.clientX,
        event.clientY,
      );
    },
    { passive: false },
  );

  let drag = null;

  viewport.addEventListener("pointerdown", (event) => {
    if (
      event.button !== 0 ||
      event.target.closest(
        ".card, button, summary, a, input",
      )
    )
      return;

    if (
      event.offsetX > viewport.clientWidth &&
      event.target === viewport
    )
      return;

    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };

    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("panning");
  });

  viewport.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;

    viewport.scrollLeft =
      drag.left - (event.clientX - drag.x);

    viewport.scrollTop =
      drag.top - (event.clientY - drag.y);
  });

  function stopDrag() {
    drag = null;
    viewport.classList.remove("panning");
  }

  viewport.addEventListener("pointerup", stopDrag);
  viewport.addEventListener("pointercancel", stopDrag);
  viewport.addEventListener(
    "lostpointercapture",
    stopDrag,
  );

  apply();

  if (typeof ResizeObserver !== "undefined") {
    flowObserver = new ResizeObserver(() => {
      if (lanes.isConnected) wires();
    });

    flowObserver.observe(lanes);
    flowObserver.observe(viewport);
  }
}
function wires() {
  const lanes = document.querySelector(".lanes");
  if (!lanes) return;
  lanes.querySelector(".wires")?.remove();
  const ns = "http://www.w3.org/2000/svg";
  function shape(tag, attrs, parent) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs))
      node.setAttribute(key, value);
    parent.append(node);
    return node;
  }
  const drawing = shape(
    "svg",
    {
      class: "wires",
      width: lanes.scrollWidth,
      height: lanes.scrollHeight,
      "aria-hidden": "true",
    },
    lanes,
  );
  const defs = shape("defs", {}, drawing);
  const marker = shape(
    "marker",
    {
      id: "flow-arrow",
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 5,
      markerHeight: 5,
      orient: "auto",
    },
    defs,
  );
  shape(
    "path",
    { d: "M 0 0 L 10 5 L 0 10 z", fill: "var(--ui-static,#779fb5)" },
    marker,
  );
  const origin = lanes.getBoundingClientRect();
  const columns = [...lanes.querySelectorAll(".lane")];
  for (let i = 0; i < columns.length - 1; i++) {
    const left = [...columns[i].querySelectorAll(".card")].filter(
      (n) =>
        !n.closest("details:not([open])") &&
        n.getClientRects().length > 0,
    );

    const right = [...columns[i + 1].querySelectorAll(".card")].filter(
      (n) =>
        !n.closest("details:not([open])") &&
        n.getClientRects().length > 0,
    );
    for (const a of left)
      for (const b of right) {
        const relation = selectedCallEdges().find(
          (e) => e.source === a.dataset.nodeId && e.target === b.dataset.nodeId,
        );
        if (!relation) continue;
        const ar = a.getBoundingClientRect(),
          br = b.getBoundingClientRect();
                const x1 =
            (ar.right - origin.left) / flowScale,

          y1 =
            (ar.top + ar.height / 2 - origin.top) /
            flowScale,

          x2 =
            (br.left - origin.left) / flowScale,

          y2 =
            (br.top + br.height / 2 - origin.top) /
            flowScale;
        shape(
          "path",
          {
            d: `M ${x1} ${y1} C ${x1 + 18} ${y1}, ${x2 - 18} ${y2}, ${x2} ${y2}`,
            fill: "none",
            stroke: "var(--ui-static,#779fb5)",
            "stroke-width": 1.2,
            "stroke-dasharray":
              relation.type === "calls_implicit"
                ? "2 3"
                : relation.evidence?.certainty ===
                    "definite_within_supported_flow"
                  ? "none"
                  : "5 4",
            "marker-end": "url(#flow-arrow)",
          },
          drawing,
        );
      }
  }
}
// Step C: pair the arguments written at a call site with the callee's parameters (declared hints only).
// Split on top-level commas, ignoring commas inside brackets and strings.
function splitTop(text) {
  const parts = [];
  let depth = 0,
    quote = null,
    start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}
// Text between the first "(" and its matching ")", or null.
function insideParens(text) {
  const open = text.indexOf("(");
  if (open < 0) return null;
  let depth = 0,
    quote = null;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return text.slice(open + 1, i);
  }
  return null;
}
function parseParams(signature) {
  const inner = insideParens(signature || "");
  if (inner == null) return null;
  return splitTop(inner).map((p) => {
    const star = p.match(/^\*{0,2}/)[0];
    const [head, def] = splitDefault(p.slice(star.length));
    const colon = head.indexOf(":");
    return {
      star,
      name: (colon < 0 ? head : head.slice(0, colon)).trim(),
      hint: colon < 0 ? "" : head.slice(colon + 1).trim(),
      default: def,
    };
  });
}
// "x: int=3" -> ["x: int", "3"]; an "=" inside brackets of the hint does not count.
function splitDefault(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if ("([{".includes(text[i])) depth++;
    else if (")]}".includes(text[i])) depth--;
    else if (text[i] === "=" && depth === 0 && text[i + 1] !== "=")
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
  }
  return [text.trim(), null];
}
// Arguments of the call that the edge points at: the last call in a chain such as a(x).b(y) is b(y).
function callArguments(source) {
  const text = source.trimEnd();
  if (!text.endsWith(")")) return insideParens(text);
  let depth = 0,
    quote = null;
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ")") depth++;
    else if (ch === "(" && --depth === 0) return text.slice(i + 1, -1);
  }
  return null;
}
// Returns rows {arg, param, hint, note}; null when the call text or signature cannot be read.
function bindArguments(edge, callee) {
  let target = callee;
  if (edge.type === "instantiates")
    target = index.get(callee.id.replace(/^CLASS:/, "METHOD:") + ".__init__");
  const meta = target?.navigation_metadata || {};
  const params = parseParams(meta.signature),
    argText = callArguments(edge.evidence?.source || "");
  if (!params || argText == null) return null;
  // A method reached through an instance or class receives self/cls implicitly.
  if (
    target.type === "method" &&
    ["instance", "class"].includes(meta.kind) &&
    !params[0]?.star
  )
    params.shift();
  const visible = params.filter(
    (p) => p.name && p.name !== "/" && !(p.star === "*" && !p.name),
  );
  const rows = [],
    used = new Set();
  const positional = params
    .filter((p) => !p.star)
    .slice(
      0,
      params.findIndex((p) => p.star) >= 0
        ? params.findIndex((p) => p.star)
        : undefined,
    );
  const varargs = params.find((p) => p.star === "*" && p.name),
    kwargs = params.find((p) => p.star === "**");
  let at = 0;
  const args = splitTop(argText),
    unpacked = args.some((a) => a.startsWith("*"));
  for (const arg of args) {
    if (
      arg.startsWith("**") ||
      (arg.startsWith("*") && !arg.startsWith("**"))
    ) {
      rows.push({
        arg,
        param: "",
        hint: "",
        note: "펼쳐서 전달 · 매개변수 대응 불확실",
      });
      continue;
    }
    const kw = arg.match(/^([A-Za-z_]\w*)\s*=(?!=)\s*([\s\S]*)$/);
    if (kw) {
      const p = visible.find((x) => x.name === kw[1] && !x.star);
      if (p) {
        used.add(p);
        rows.push({ arg: kw[2], param: p.name, hint: p.hint, note: "키워드" });
      } else
        rows.push({
          arg: kw[2],
          param: kwargs ? `**${kwargs.name}` : kw[1],
          hint: "",
          note: kwargs ? "키워드 → 나머지 키워드 인자" : "맞는 매개변수 없음",
        });
      continue;
    }
    const p = positional[at++];
    if (p) {
      used.add(p);
      rows.push({ arg, param: p.name, hint: p.hint, note: "" });
    } else
      rows.push({
        arg,
        param: varargs ? `*${varargs.name}` : "?",
        hint: "",
        note: varargs ? "나머지 위치 인자" : "매개변수보다 인자가 많음",
      });
  }
  for (const p of visible)
    if (!used.has(p) && !p.star && p.default != null)
      rows.push({
        arg: "",
        param: p.name,
        hint: p.hint,
        note: `기본값 ${p.default}`,
      });
  for (const p of visible)
    if (!used.has(p) && !p.star && p.default == null)
      rows.push({
        arg: "",
        param: p.name,
        hint: p.hint,
        note: unpacked
          ? "펼친 인자에서 올 수 있음"
          : "값이 넘어오지 않음 · 확인 필요",
      });
  return rows;
}
function argumentTable(edge, callee, parent) {
  const rows = bindArguments(edge, callee);
  if (!rows) {
    el(
      "small",
      "전달값: 받는 함수의 시그니처를 읽을 수 없습니다.",
      parent,
    ).className = "args-none";
    return;
  }
  const box = el("div", undefined, parent);
  box.className = "args";
  if (!rows.length) {
    el("small", "전달값 없음 (인자 없이 호출)", box);
    return;
  }
  el("small", "넘기는 값 → 받는 매개변수 (타입은 선언된 힌트)", box).className =
    "args-title";
  for (const r of rows) {
    const line = el("div", undefined, box);
    line.className =
      "args-row" + (/불확실|확인 필요|없음|많음/.test(r.note) ? " warn" : "");
    el("code", r.arg || "—", line);
    el("span", "→", line);
    el("code", r.param + (r.hint ? `: ${r.hint}` : ""), line);
    if (r.note) el("small", r.note, line);
  }
}
function evidence() {
  const host = $("evidence");
  host.replaceChildren();
  const box = el("details", undefined, host);
  el("summary", "호출 후보와 상세 분석 근거", box);
  const edges = selectedCallEdges().filter(
    (e) => e.source === selected || e.target === selected,
  );
  if (!edges.length) el("p", "확인된 내부 호출 관계가 없습니다.", box);
  const relationGroups = new Map();
  for (const edge of edges) {
    const source = index.get(edge.source),
      target = index.get(edge.target);
    if (!source || !target) continue;
    const label = edge.type === "calls_implicit" ? "암묵 호출 후보" : "내부 호출 관계";
    if (!relationGroups.has(label)) {
      const group = el("details", undefined, box); group.className = "evidence-group";
      const count = edges.filter(e => index.has(e.source) && index.has(e.target) && (e.type === "calls_implicit") === (edge.type === "calls_implicit")).length;
      el("summary", `${label} · ${count}개`, group);
      relationGroups.set(label, group);
    }
    const row = el("div", undefined, relationGroups.get(label));
    row.className = "evidence-row";
    el("button", `${source.name} → ${target.name}`, row, () =>
      choose(edge.source === selected ? edge.target : edge.source),
    );
    el(
      "button",
      `${source.file}:${edge.lineno || source.lineno || 1} ↗`,
      row,
      () => open(source, edge.lineno),
    );
    const proof = edge.evidence || {};
    el(
      "small",
      edge.type === "calls_implicit"
        ? IMPLICIT[proof.implicit_kind] || "암묵 호출 후보"
        : edge.type === "instantiates"
          ? "생성자 후보"
          : "호출 후보",
      row,
    );
    el("small", [proof.rule, proof.certainty].filter(Boolean).join(" · "), row);
    if (["calls", "instantiates"].includes(edge.type))
      argumentTable(edge, target, row);
  }
  const node = index.get(selected);
  const sites = (data.call_statuses || []).filter((c) =>
    node.type === "file" ? c.file === node.file : c.caller_id === selected,
  );
  const other = sites.filter((c) => c.status !== "RESOLVED_INTERNAL");
  if (other.length) {
    const group = el("div", undefined, box);
    group.className = "evidence-other";
    el(
      "p",
      "미확정은 내부 호출 누락을 뜻하지 않습니다. 호출 후보는 실제 실행을 보장하지 않습니다.",
      group,
    );
    const siteGroups = new Map();
    for (const site of other) {
      const label = site.status === "UNKNOWN" ? "미확정 호출" : "외부·내장 호출";
      if (!siteGroups.has(label)) {
        const section = el("details", undefined, group); section.className = "evidence-group";
        const count = other.filter(c => (c.status === "UNKNOWN") === (site.status === "UNKNOWN")).length;
        el("summary", `${label} · ${count}개`, section);
        siteGroups.set(label, section);
      }
      const row = el("div", undefined, siteGroups.get(label));
      row.className = "evidence-row";
      el(
        "button",
        `${site.callee_text} · ${site.file}:${site.line} ↗`,
        row,
        () => open(node, site.line),
      );
      el(
        "small",
        site.status === "UNKNOWN"
          ? "미확정"
          : `외부·내장 (${site.origin_kind})`,
        row,
      );
      el("small", site.evidence?.rule || "", row);
    }
  }
}
function commits(hashes, parent) {
  for (const hash of hashes) {
    const commit = data.history.commits.find((c) => c.sha === hash);
    if (!commit) continue;
    const button = el("button", undefined, parent, () =>
      api.postMessage({ type: "commit", sha: hash }),
    );
    button.className = "commit";
    button.title = `${commit.subject} · ${commit.date}`;
    el("span", commit.subject, button).className = "commit-subject";
    el(
      "span",
      `${hash.slice(0, 8)} · ${String(commit.date || "").slice(0, 10)}`,
      button,
    ).className = "commit-meta";
  }
}
function history() {
  const node = index.get(selected),
    box = $("history");
  box.replaceChildren();
  $("history-file").textContent = node.file.split("/").pop();
  $("history-file").title = node.file;
  updateGitTabs();
  if (tab === "insights") return;
  const h = data.history;
  if (!h.available) {
    el("p", "Git 이력 없음", box).className = "empty";
    if (h.error) {
      const d = el("details", undefined, box);
      el("summary", "이력을 읽지 못한 이유", d);
      el("small", h.error, d);
    }
    return;
  }
  const stat = el("div", undefined, box);
  stat.className = "git-stat";
  el("strong", String(node.changes), stat);
  el("span", "회 변경", stat);
  el("p", `최근 ${h.days}일 · 최대 ${h.limit}개 비병합 커밋`, box).className =
    "git-range";
  if (tab === "history") {
    const hashes = h.commits
      .filter((c) => c.files.includes(node.file))
      .map((c) => c.sha);
    if (!hashes.length)
      el("p", "관찰 범위에 변경 이력이 없습니다.", box).className = "empty";
    commits(hashes, box);
    return;
  }
  const pairs = data.edges
    .filter(
      (e) =>
        e.type === "cochange" &&
        (e.source === "file:" + node.file || e.target === "file:" + node.file),
    )
    .sort((a, b) => b.count - a.count);
  if (!pairs.length) el("p", "반복된 공동 변경 없음", box).className = "empty";
  for (const pair of pairs) {
    const other = index.get(
      pair.source === "file:" + node.file ? pair.target : pair.source,
    );
    if (!other) continue;
    const group = el("article", undefined, box);
    group.className = "cochange-card";
    const link = el("button", other.file.split("/").pop(), group, () =>
      choose(other.id),
    );
    link.className = "file-link";
    link.title = other.file;
    const meter = el("progress", undefined, group);
    meter.max = pairs[0].count;
    meter.value = pair.count;
    meter.setAttribute("aria-label", `${other.file} 공동 변경 ${pair.count}회`);
    el("span", ` ${pair.count}회`, group);
    const details = el("details", undefined, group);
    el("summary", "관련 커밋", details);
    commits(pair.commits, details);
  }
  const limits = el("details", undefined, box);
  limits.className = "git-limitations";
  el("summary", "공동 변경 집계 기준", limits);
  el(
    "small",
    `2회 이상 함께 변경된 현재 Python 파일. 50파일 초과 커밋 ${h.skipped_large_commits}개 제외. 파일 이름 변경은 추적하지 않습니다.`,
    limits,
  );
  el(
    "small",
    "공동 변경은 함께 살펴볼 단서이며 호출 관계나 인과관계를 뜻하지 않습니다.",
    box,
  );
}
function renderFunctionInfo(node, parent) {
  if (!node || !["function", "method", "class"].includes(node.type)) return;
  const info = el("section", undefined, parent);
  info.className = "function-info";
  info.setAttribute("aria-label", "선택한 코드의 전체 정보");
  el("small", "전체 이름", info);
  el("code", node.name, info).className = "function-full-name";
  el("button", `정의로 이동 · ${node.file}:${node.lineno || 1} ↗`, info, () =>
    open(node),
  ).className = "function-location";
  if (["function", "method"].includes(node.type)) {
    el("small", "선언된 시그니처", info);
    const signature = node.navigation_metadata?.signature;
    if (signature) {
      const code = el("pre", undefined, info);
      el("code", node.name.split(".").pop() + signature, code);
    } else el("p", "이 함수의 시그니처 정보를 찾지 못했습니다.", info);
  }
}
function renderSymbolMetrics(node) {
  const strip = el("section", undefined, $("focus"));
  strip.id = "symbol-metrics";
  strip.dataset.nodeId = node.id;
  strip.setAttribute("aria-label", "선택한 코드 호출 지표");
  if (!window.KnitUI) return;
  const incoming = new Set(
    calls
      .filter((e) => e.target === node.id && index.has(e.source))
      .map((e) => e.source),
  );
  const outgoing = new Set(
    calls
      .filter((e) => e.source === node.id && index.has(e.target))
      .map((e) => e.target),
  );
  const sites = Array.isArray(data.call_statuses)
    ? data.call_statuses.filter((c) =>
        node.type === "file" ? c.file === node.file : c.caller_id === node.id,
      )
    : null;
  window.KnitUI.metric(
    strip,
    "호출자",
    incoming.size,
    "callers",
    "직접 연결된 서로 다른 내부 호출자 후보 수 · 암묵 호출·생성자 후보 포함",
  );
  window.KnitUI.metric(
    strip,
    "호출 대상",
    outgoing.size,
    "callees",
    "직접 연결된 서로 다른 내부 호출 대상 후보 수",
  );
  window.KnitUI.metric(
    strip,
    "정적 호출 지점",
    sites?.length,
    "source",
    "선택 범위에서 분석한 호출 지점 수 · 함수 수와 다른 단위",
  );
  window.KnitUI.metric(
    strip,
    "동적 호출 이벤트",
    null,
    "dynamic",
    "검증된 실행 관측값 없음 · 0회와 구분",
  );
  window.KnitUI.metric(
    strip,
    "미확정",
    sites ? sites.filter((c) => c.status === "UNKNOWN").length : null,
    "unresolved",
    "선택 범위의 UNKNOWN 호출 지점 수",
  );
}
function render() {
  renderBreadcrumbs();
  const node = index.get(selected);
  if (!node) return;
  $("focus").replaceChildren();
  el(
    "small",
    `${node.type.toUpperCase()} · ${node.file.split("/").pop()}:${node.lineno || 1}`,
    $("focus"),
  );
  const symbolHeader = el("div", undefined, $("focus"));
  symbolHeader.className = "symbol-header";

  el(
    "h1",
    node.type === "file"
      ? node.name
      : node.name
          .split(".")
          .slice(node.type === "method" ? -2 : -1)
          .join("."),
    symbolHeader,
  );

  const symbolActions = el("div", undefined, symbolHeader);
  symbolActions.className = "symbol-actions";

  const sourceButton = el(
    "button",
    "소스",
    symbolActions,
    () => open(node),
  );

  sourceButton.title = "소스 열기";

  if (window.KnitUI)
    sourceButton.prepend(window.KnitUI.icon("source"));

  if (["function", "method", "lambda"].includes(node.type)) {
    const mapButton = el(
      "button",
      "코드맵",
      symbolActions,
      () => {
        setShellMode("map");
        window.KnitCodeMap?.focusNode(node.id);
      },
    );

    mapButton.title = "코드맵에서 보기";

    if (window.KnitUI)
      mapButton.prepend(window.KnitUI.icon("map"));
  }
  const declaration = el("details", undefined, $("focus"));
  declaration.className = "symbol-declaration";
  el("summary", "전체 이름과 선언", declaration);
  renderFunctionInfo(node, declaration);
  renderSymbolMetrics(node);
  // Same edge types as node.callers (calls, instantiates), so the test share never exceeds the total.
  const testCallerCount = isTest(node)
    ? 0
    : new Set(
        calls
          .filter(
            (e) =>
              e.target === node.id &&
              ["calls", "instantiates"].includes(e.type) &&
              index.has(e.source) &&
              isTest(index.get(e.source)),
          )
          .map((e) => e.source),
      ).size;
  el(
    "p",
    `${node.file}:${node.lineno || 1} · 서로 다른 호출자 ${node.callers}개${testCallerCount ? ` (테스트 ${testCallerCount}개)` : ""} · 저장된 소스 기준`,
    $("focus"),
  );
  $("depth").textContent = `${depth}단계`;
  $("less").disabled = depth <= 1;
  $("more").disabled = depth >= 3;
  $("back").disabled = !trail.length;
  tree();

  if (!mapMode) {
    flow();
    evidence();
  }

  history();
  renderGitValidation();
  renderWorkingChanges();
  window.KnitCodeLocalView?.applyObservation?.(selected);
}

// KnitCode Git Validation UI PATCH v1. Render source-derived text, never HTML.
function renderGitValidation() {
  const box = $("git-validation-panel");
  if (!box) return;
  box.replaceChildren();
  if (!gitValidation) return;
  if (!gitValidation.available) {
    el(
      "p",
      "Git 저장소 정보가 없습니다. ZIP 대신 git clone으로 받은 프로젝트를 열어주세요.",
      box,
    );
    if (gitValidation.error) el("small", gitValidation.error, box);
    return;
  }
  const node = index.get(selected);
  el(
    "p",
    `분석 커밋 ${gitValidation.analyzed_commits}개 · 작성자 ${gitValidation.authors.length}명`,
    box,
  );
  const record = node && gitValidation.files[node.file];
  if (!record) {
    el("p", "선택된 파일의 커밋 변경 이력이 없거나 분석 범위 밖입니다.", box);
    return;
  }
  el("strong", `${record.commits}개 커밋에서 변경된 파일`, box);
  const authors = el("details", undefined, box);
  el("summary", `수정 작성자 ${record.authors.length}명 보기`, authors);
  record.authors.forEach((a) =>
    el("p", `${a.name} · ${a.count}개 커밋`, authors),
  );
  const label = el("label", "작성자별 함수·커밋 보기", box);
  const filter = el("select", undefined, label);
  filter.setAttribute("aria-label", "작성자 필터");
  const all = el("option", "모든 작성자", filter);
  all.value = "";
  const availableAuthors = [
    ...new Set((record.events || []).map((e) => e.author)),
  ];
  if (!availableAuthors.includes(authorFilter)) authorFilter = "";
  for (const author of availableAuthors) {
    const option = el("option", author, filter);
    option.value = author;
  }
  filter.value = authorFilter;
  filter.addEventListener("change", () => {
    authorFilter = filter.value;
    renderGitValidation();
  });
  const events = (record.events || []).filter(
    (e) => !authorFilter || e.author === authorFilter,
  );
  el("p", `선택 범위: ${events.length}개 커밋`, box);
  // Estimated from commit-message rules; follows the author filter like the hotspots below.
  const typeCounts = new Map();
  for (const event of events)
    typeCounts.set(event.type, (typeCounts.get(event.type) || 0) + 1);
  el("small", "수정 유형 (커밋 메시지로 추정)", box);
  const types = el("div", undefined, box);
  types.className = "type-chips";
  [...typeCounts]
    .sort((a, b) => (a[0] === "unknown") - (b[0] === "unknown") || b[1] - a[1])
    .forEach(([kind, count]) => {
      el("span", `${COMMIT_TYPES[kind] || kind} ${count}`, types).className =
        "type-chip" + (kind === "unknown" ? " muted" : "");
    });
  const hot = new Map();
  for (const event of events)
    for (const name of event.functions) hot.set(name, (hot.get(name) || 0) + 1);
  const hotspots = [...hot]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));
  const fn = el("details", undefined, box);
  fn.open = true;
  el("summary", `변경된 함수 핫스팟 ${hotspots.length}개`, fn);
  if (!hotspots.length)
    el(
      "p",
      "선택한 커밋에서 바뀐 함수가 없습니다. 모듈 수준 코드나 주석·공백만 바뀐 커밋일 수 있습니다.",
      fn,
    ).className = "empty";
  // One scale for every author filter: the file's most-changed function across all authors.
  const allCounts = new Map();
  for (const event of record.events || [])
    for (const name of event.functions)
      allCounts.set(name, (allCounts.get(name) || 0) + 1);
  const most = Math.max(1, ...allCounts.values());
  const hotspotRow = (f, parent) => {
    const matches = data.nodes.filter(
      (n) =>
        n.file === node.file &&
        ["function", "method"].includes(n.type) &&
        (n.name === f.name || n.name.endsWith("." + f.name)),
    );
    const linked = matches.length === 1;
    const row = el(
      linked ? "button" : "div",
      undefined,
      parent,
      linked
        ? () => {
            choose(matches[0].id);
            open(matches[0]);
          }
        : undefined,
    );
    row.className = "hotspot" + (linked ? "" : " unmatched");
    row.title = linked
      ? "호출 흐름 중심으로 선택하고 코드 열기"
      : "현재 소스에서 위치 확인 불가";
    el("span", f.name, row).className = "hotspot-name";
    const bar = el("span", undefined, row);
    bar.className = "hotspot-bar";
    bar.style.setProperty("--ratio", String(f.count / most));
    el("span", `${f.count}회`, row).className = "hotspot-count";
  };
  hotspots.slice(0, 10).forEach((f) => hotspotRow(f, fn));
  if (hotspots.length > 10) {
    const more = el("details", undefined, fn);
    more.className = "hotspot-more";
    el("summary", `나머지 ${hotspots.length - 10}개 펼치기`, more);
    hotspots.slice(10).forEach((f) => hotspotRow(f, more));
  }
  const eventList = el("details", undefined, box);
  el("summary", "선택 작성자의 커밋", eventList);
  events.forEach((event) =>
    el(
      "p",
      `${event.sha.slice(0, 8)} · ${event.author} · ${COMMIT_TYPES[event.type] || event.type}`,
      eventList,
    ),
  );
  const joint = el("details", undefined, box);
  el(
    "summary",
    `동시 수정 파일 ${record.cochanges.length}개 (전체 작성자 기준)`,
    joint,
  );
  record.cochanges.forEach((f) =>
    el(
      "p",
      `${f.file} · ${f.count}회 (관측 비율 ${(f.confidence * 100).toFixed(0)}%)`,
      joint,
    ),
  );
  // Cross-reference the team's call graph with Git co-change evidence.
  const structural = new Set();
  for (const edge of data.edges) {
    if (!["calls", "instantiates"].includes(edge.type)) continue;
    const from = index.get(edge.source),
      to = index.get(edge.target);
    if (!from || !to) continue;
    if (from.file === node.file && to.file !== node.file)
      structural.add(to.file);
    if (to.file === node.file && from.file !== node.file)
      structural.add(from.file);
  }
  const overlap = record.cochanges.filter((f) => structural.has(f.file));
  if (overlap.length) {
    const both = el("details", undefined, box);
    el(
      "summary",
      `호출 관계 + 공동변경 근거가 모두 있는 파일 ${overlap.length}개 (전체 작성자 기준)`,
      both,
    );
    overlap.forEach((f) =>
      el("p", `${f.file} · 공동변경 ${f.count}회 · 정적 호출 경로 관측`, both),
    );
  }
  el("small", gitValidation.note, box);
}
function renderWorkingChanges() {
  const box = $("working-changes");
  box.replaceChildren();
  el("h3", "미커밋 변경 영향 후보", box);
  const changes = data?.working_changes;
  if (!changes?.available) {
    el("p", changes?.error || "Git 변경 정보를 사용할 수 없습니다.", box);
    return;
  }
  el("small", changes.basis, box);
  if (!changes.files.length) el("p", "저장된 Python 변경이 없습니다.", box);
  for (const warning of changes.warnings) el("p", warning, box);
  for (const file of changes.files) {
    const group = el("details", undefined, box);
    el("summary", `${file.file} · ${file.functions.length}개 함수 변경`, group);
    if (file.error) el("p", `분석 제외: ${file.error}`, group);
    if (!file.error && !file.functions.length)
      el(
        "p",
        "함수 AST 변경 없음. 주석·공백·모듈 수준 변경일 수 있습니다.",
        group,
      );
    for (const fn of file.functions) {
      const node = index.get(fn.node_id);
      const kind = { added: "추가", modified: "수정", deleted: "삭제" }[
        fn.kind
      ];
      if (node)
        el("button", `${fn.name} · ${kind} ↗`, group, () => {
          choose(node.id);
          open(node);
        }).className = "commit";
      else el("p", `${fn.name} · ${kind} · 현재 위치 연결 불가`, group);
      el("small", fn.facts.join(" · "), group);
      if (!node)
        el(
          "p",
          "삭제·이름 변경 함수의 이전 호출자는 현재 그래프로 확인할 수 없습니다.",
          group,
        );
      else if (!fn.callers.length)
        el("p", "현재 그래프에서 확인된 직접 호출자 없음", group);
      for (const id of fn.callers) {
        const caller = index.get(id);
        if (caller)
          el("button", `호출자: ${caller.name} ↗`, group, () => {
            choose(id);
            open(caller);
          }).className = "commit";
      }
    }
    const pairs = data.history.pairs.filter(
      (p) => p.source === file.file || p.target === file.file,
    );
    if (pairs.length) el("p", "함께 검토할 공동 변경 파일", group);
    for (const pair of pairs) {
      const other = pair.source === file.file ? pair.target : pair.source;
      const node = data.nodes.find(
        (n) => n.type === "file" && n.file === other,
      );
      if (node)
        el("button", `${other} · ${pair.commits.length}회`, group, () =>
          choose(node.id),
        ).className = "commit";
      else el("p", other, group);
    }
  }
  el(
    "small",
    "직접 호출자와 공동 변경은 검토 후보입니다. 실행 영향·전이 영향·삭제 전 호출 관계를 보장하지 않습니다. 저장 후 재분석하세요.",
    box,
  );
}
$("git-validation-run").addEventListener("click", () =>
  api.postMessage({ type: "gitValidationRun" }),
);
$("git-validation-report").addEventListener("click", () =>
  api.postMessage({ type: "gitValidationReport" }),
);
if (window.KnitUI) $("explorer-search-icon").append(window.KnitUI.icon("search"));
$("search").addEventListener("input", () => {
  if (data) tree();
});
$("more").addEventListener("click", () => {
  if (data && depth < 3) {
    depth++;
    render();
  }
});
$("less").addEventListener("click", () => {
  if (data && depth > 1) {
    depth--;
    render();
  }
});
$("back").addEventListener("click", () => {
  if (trail.length) {
    const previous = trail.pop();
    showMap(previous.mapMode);
    choose(previous.id, false);
    $("focus").closest(".workspace").scrollTop = previous.scroll;
  }
});
$("refresh").addEventListener("click", () =>
  api.postMessage({ type: "refresh" }),
);

let mapMode = true;
let maxGraph = null;
function syncMaxButtons() {
  for (const [buttonId, targetId] of [["maximize-flow","local-flow-panel"],["maximize-project","project-map"],["maximize-b","b-map-panel"]]) {
    const button = $(buttonId); if (!button) continue;
    const active = maxGraph?.id === targetId;
    button.textContent = active ? "최대화 해제" : "최대화";
    button.setAttribute("aria-pressed", String(active));
  }
}
function refreshGraphGeometry() {
  requestAnimationFrame(() => {
    if (shellMode === "a") {
      if (mapMode) mapZoom.refresh?.();
      else if (index.get(selected)?.type === "file") fileZoom.refresh?.();
      else wires();
    } else if (shellMode === "b") window.KnitB?.onResize();
  });
}
function closeGraphMax() {
  if (!maxGraph) return;
  const previous = maxGraph; maxGraph = null;
  $(previous.id)?.classList.remove("graph-maximized");
  for (const element of previous.inert) element.inert = false;
  syncMaxButtons(); refreshGraphGeometry();
  if (previous.id === "project-map" && previous.camera) { mapZoom.view = previous.camera; mapZoom.refresh?.(); }
    if (
    previous.id === "local-flow-panel" &&
    selected === previous.selected &&
    depth === previous.depth
  ) {
    flowScroller().scrollLeft = previous.horizontal;
    flowScroller().scrollTop = previous.vertical;
  }
  if (previous.id === "b-map-panel") { $("b-map-scroll").scrollLeft = previous.horizontal; $("b-map-scroll").scrollTop = previous.vertical; }
  previous.scroller.scrollTop = previous.scroll;
  previous.button && $(previous.button)?.focus({preventScroll:true});
}
function toggleGraphMax(id, button) {
  if (maxGraph?.id === id) { closeGraphMax(); return; }
  closeGraphMax();
  const target = $(id); if (!target || target.hidden) return;
  const scroller = id === "b-map-panel" ? $("b-mode") : $("focus").closest(".workspace");
  const inert = [];
  for (let child = target; child && child !== document.body; child = child.parentElement) {
    for (const sibling of child.parentElement.children) {
      if (sibling !== child && !sibling.inert && !["SCRIPT","STYLE"].includes(sibling.tagName)) { sibling.inert = true; inert.push(sibling); }
    }
  }
  maxGraph = {id, button, scroller, scroll:scroller.scrollTop, inert, selected, depth,
    camera:id === "project-map" && mapZoom.view ? {...mapZoom.view} : null,
        horizontal:
      id === "b-map-panel"
        ? $("b-map-scroll").scrollLeft
        : flowScroller().scrollLeft,

    vertical:
      id === "b-map-panel"
        ? $("b-map-scroll").scrollTop
        : flowScroller().scrollTop
  };
  target.classList.add("graph-maximized"); syncMaxButtons(); refreshGraphGeometry();
  $(button)?.focus({preventScroll:true});
}
$("maximize-flow").addEventListener("click", () => toggleGraphMax("local-flow-panel", "maximize-flow"));
$("maximize-b").addEventListener("click", () => toggleGraphMax("b-map-panel", "maximize-b"));
document.addEventListener("keydown", event => { if (event.key === "Escape" && maxGraph) { event.preventDefault(); closeGraphMax(); } });
function showMap(on) {
  if (maxGraph && ((on && maxGraph.id === "local-flow-panel") || (!on && maxGraph.id === "project-map"))) closeGraphMax();
  mapMode = on;

  $("focus").hidden = !index.has(selected);

  for (const id of ["flow-controls", "flow", "evidence"]) {
    $(id).hidden = on;
  }

  $("project-map").hidden = !on;

  $("analysis-view-title").textContent = on
    ? "프로젝트 탐색"
    : "함수 중심 분석";

  $("toggle-map").setAttribute("aria-checked", String(!on));

  $("toggle-map").title = on
    ? "선택한 코드의 호출 관계 분석"
    : "프로젝트 탐색으로 돌아가기";

  $("analysis-view-header").classList.toggle("function-view", !on);

  $("analysis-view-panel").classList.toggle("function-view", !on);

  $("layout").classList.toggle("map-mode", on);

  if (!on) $("focus").before($("breadcrumbs"));

  renderBreadcrumbs();
  applyLayout();

  if (on) {
    if (index.has(selected)) render();
    renderMap();
  } else {
    renderProjectIntro();
  }
}
// Step 2 of the overview: aggregate the function-level analysis into one record per file.
const OTHER_FILE = /^(docs?|examples?|scripts?|benchmarks?)\/|^setup\.py$/;
const CALL_TYPES = [
  "calls",
  "calls_override",
  "instantiates",
  "calls_implicit",
];
const LINK_TYPES = [...CALL_TYPES, "imports", "inherits", "references"];
function buildProjectMap(limit) {
  const cached=lookup().maps.get(limit);if(cached)return {...cached};
  const files = new Map();
  for (const n of data.nodes)
    if (n.type === "file")
      files.set(n.file, {
        id: n.id,
        path: n.file,
        name: n.file.split("/").pop(),
        changes: data.history.changes?.[n.file] || 0,
        funcs: 0,
        group: isTest(n) ? "test" : OTHER_FILE.test(n.file) ? "other" : "code",
        depth: null,
        rank: null,
        entry: [],
      });
  for (const n of data.nodes)
    if (["function", "method"].includes(n.type) && files.has(n.file))
      files.get(n.file).funcs++;
  const moduleFile = new Map(
    data.nodes.filter((n) => n.type === "module").map((n) => [n.id, n.file]),
  );
  for (const m of data.reading_order?.modules || []) {
    const f = files.get(moduleFile.get(m.id));
    if (f)
      Object.assign(f, {
        depth: m.min_depth ?? null,
        rank: m.rank ?? null,
        entry: m.entry || [],
      });
  }
  // Calls keep direction (a -> b); "linked" is any code relation either way, used to spot hidden coupling.
  const fileOf = new Map(data.nodes.map((n) => [n.id, n.file]));
  const calls = new Map(),
    linked = new Set();
  for (const e of data.edges) {
    const a = fileOf.get(e.source),
      b = fileOf.get(e.target);
    if (!a || !b || a === b) continue;
    if (CALL_TYPES.includes(e.type))
      calls.set(a + "\n" + b, (calls.get(a + "\n" + b) || 0) + 1);
    if (LINK_TYPES.includes(e.type)) linked.add([a, b].sort().join("\n"));
  }
  // Co-change counts only commits touching 2..limit files; bulk commits (type hints, moves) add noise.
  const pairs = new Map();
  for (const c of data.history.commits || []) {
    if (c.files.length < 2 || c.files.length > limit) continue;
    for (let x = 0; x < c.files.length; x++)
      for (let y = x + 1; y < c.files.length; y++) {
        const key = [c.files[x], c.files[y]].sort().join("\n");
        pairs.set(key, (pairs.get(key) || 0) + 1);
      }
  }
  const cochange = [...pairs]
    .filter(([, n]) => n >= 2)
    .map(([key, n]) => {
      const [a, b] = key.split("\n");
      return { a, b, count: n, hidden: !linked.has(key) };
    });
  const result = {
    files,
    calls: [...calls].map(([key, n]) => {
      const [a, b] = key.split("\n");
      return { a, b, count: n };
    }),
    cochange,
  };
  lookup().maps.set(limit,result);
  return {...result};
}
// Step 3: one column per distance from the entry points; colour = how often the file changed.
// Test and other files get their own columns, shown only on request.
const MAP_COLUMNS = [
  [
    "탐색 입구",
    "공개 함수 · 실행 코드 후보",
    (f) => f.group === "code" && f.depth === 0,
  ],
  [
    "1걸음",
    "입구에서 한 단계 연결",
    (f) => f.group === "code" && f.depth === 1,
  ],
  ["2걸음", "", (f) => f.group === "code" && f.depth === 2],
  ["3걸음 이상", "", (f) => f.group === "code" && f.depth >= 3],
  [
    "거리 미확인",
    "입구 기준 경로 미확인",
    (f) => f.group === "code" && f.depth == null,
  ],
  ["테스트", "", (f) => f.group === "test", true],
  ["기타", "docs · setup", (f) => f.group === "other", true],
];
let mapShowTests = false,
  mapLimit = 6;
const expandedFiles = new Set();
let routeStart,
  activeRoute = [],
  highlightedId,
  routeHighlight = true;
let primaryOutgoing = new Map();
function representativePath(id) {
  const path = [],
    seen = new Set();
  while (index.has(id) && !seen.has(id) && path.length < 5) {
    path.push(id);
    seen.add(id);
    const next = [...(primaryOutgoing.get(id) || [])].filter(
      (n) => !seen.has(n) && !isTest(index.get(n)),
    );
    const short = (n) => index.get(n).name.split(".").pop();
    next.sort(
      (a, b) =>
        (short(b) === short(id)) - (short(a) === short(id)) ||
        Number(short(a).startsWith("_")) - Number(short(b).startsWith("_")) ||
        (primaryOutgoing.get(b)?.size || 0) -
          (primaryOutgoing.get(a)?.size || 0) ||
        a.localeCompare(b),
    );
    id = next[0];
  }
  return path;
}
function entryReason(entry) {
  const reasons = {
    main_call: [
      "직접 실행 코드",
      '__main__.py 또는 __name__ == "__main__" 조건문 안에서 이 함수를 호출하는 코드가 있습니다.',
    ],
    main_guard: [
      "직접 실행 코드",
      '이 모듈에 __name__ == "__main__" 실행 조건문이 있습니다.',
    ],
    main_module: [
      "패키지 실행 코드",
      "python -m 실행에 사용되는 __main__.py입니다.",
    ],
    console_script: [
      "설치된 명령의 연결 대상",
      "패키지 설정의 명령 이름과 이 함수를 연결한 선언을 찾았습니다.",
    ],
    cli_command: [
      "명령 등록 후보",
      "CLI 명령·콜백 데코레이터 또는 등록 구문을 근거로 명령을 처리할 함수로 추정했습니다.",
    ],
    route: [
      "웹 요청 처리 후보",
      "라우트 데코레이터 또는 URL 등록 구문을 근거로 요청을 처리할 함수로 추정했습니다.",
    ],
    web_hook: [
      "웹 이벤트 처리 후보",
      "프레임워크 훅 등록 구문을 근거로 요청 전후 등의 이벤트를 처리할 함수로 추정했습니다.",
    ],
    task: [
      "작업 등록 후보",
      "태스크 등록 구문을 근거로 작업을 처리할 함수로 추정했습니다.",
    ],
  };
  if (entry.kind === "public_api")
    return entry.confidence === "certain"
      ? {
          label: "외부에 공개한 함수",
          why: "__all__ 공개 목록에 포함된 이름을 이 함수로 연결했습니다. 외부 사용자가 호출할 수 있는 입구라서 읽기 후보로 제안합니다.",
        }
      : {
          label: "패키지에서 노출한 함수 후보",
          why: "__init__.py가 비공개 이름이 아닌 이름으로 가져오는 함수를 찾았습니다. 외부 사용자가 접근할 수 있는 입구로 추정합니다.",
        };
  const [label, why] = reasons[entry.kind] || [
    "기타 탐색 후보",
    "정적 분석에서 탐색 후보로 분류했습니다. 실행 여부는 확인하지 않았습니다.",
  ];
  return { label, why };
}
function introductoryEntries() {
  const unique = new Map();
  for (const entry of data.entry_points || []) {
    if (
      !index.has(entry.id) ||
      isTest(index.get(entry.id)) ||
      !["function", "method"].includes(index.get(entry.id).type)
    )
      continue;
    if (!unique.has(entry.id))
      unique.set(entry.id, {
        ...entry,
        path: representativePath(entry.id),
        reasons: [],
      });
    unique.get(entry.id).reasons.push(entry);
  }
  return [...unique.values()].sort(
    (a, b) =>
      (b.path.length >= 3) - (a.path.length >= 3) ||
      (b.kind === "public_api") - (a.kind === "public_api") ||
      b.path.length - a.path.length ||
      a.id.localeCompare(b.id),
  );
}
function renderProjectIntro() {
  const box = $("project-introduction");
  box.replaceChildren();

  if (data) renderIntroduction(box);
}
let entryDetailsExpanded = false;

function renderIntroduction(box) {
  const entries = introductoryEntries();
  const description = (data.project?.description || "").trim();

  if (!entries.some((e) => e.id === routeStart)) {
    routeStart = entries[0]?.id;
    activeRoute = routeStart ? representativePath(routeStart) : [];
  }

  if (!description && !entries.length) return;

  const intro = el("details", undefined, box);
  intro.className = "project-intro";
  intro.open = introExpanded;

  const summary = el("summary", undefined, intro);
  summary.className = "intro-heading";

  el("strong", "프로젝트 이해하기", summary);

  el("span", data.project?.name || "프로젝트 개요", summary).className =
    "intro-project-name";

  const action = el(
    "span",
    introExpanded ? "설명 접기" : "설명 펼치기",
    summary,
  );
  action.className = "intro-summary-action";

  intro.addEventListener("toggle", () => {
    if (!intro.isConnected) return;

    introExpanded = intro.open;
    action.textContent = introExpanded
      ? "설명 접기"
      : "설명 펼치기";

    saveLayout();
  });

  const content = el("div", undefined, intro);
  content.className = "intro-content";

  // README 소개가 존재하는 경우에만 출력
  if (description) {
    el("p", description, content).className =
      "intro-description";

    if (data.project?.source) {
      el(
        "small",
        `${data.project.source}:${data.project.line} · README 원문 발췌`,
        content,
      ).className = "intro-source";
    }
  }

  if (!entries.length) return;

  // 추천 탐색 시작점
  const selector = el("div", undefined, content);
  selector.className = "entry-selector";

  const label = el("label", "추천 탐색 시작점", selector);
  label.htmlFor = "entry-start-select";

  const select = el("select", undefined, selector);
  select.id = "entry-start-select";

  const groups = new Map();

  for (const entry of entries) {
    const reason = entryReason(entry);

    if (!groups.has(reason.label)) {
      const group = el("optgroup", undefined, select);
      group.label = reason.label;
      groups.set(reason.label, group);
    }

    const node = index.get(entry.id);
    const option = el(
      "option",
      node.name,
      groups.get(reason.label),
    );

    option.value = entry.id;
  }

  select.value = routeStart || "";

  select.addEventListener("change", () => {
    routeStart = select.value;
    activeRoute = representativePath(routeStart);
    highlightedId = undefined;
    routeHighlight = true;

    if (mapMode) {
      renderMap();
    } else {
      renderProjectIntro();
      render();
    }
  });

  // 선택한 추천 함수의 상세 분석 열기
  const analyze = el(
    "button",
    "분석하기 →",
    selector,
    () => choose(routeStart, true, true),
  );

  analyze.className = "entry-analyze";
  analyze.type = "button";
  analyze.title = "선택한 시작점의 함수 중심 분석 열기";

  if (!activeRoute.length && routeStart)
    activeRoute = representativePath(routeStart);

  // 추천 근거와 대표 호출 경로 접이식 영역
  const details = el("details", undefined, content);
  details.className = "entry-details";
  details.open = entryDetailsExpanded;

  const heading = el("summary", undefined, details);

  el("span", "추천 근거 및 대표 호출 경로", heading);

  el(
    "small",
    `${activeRoute.length}개 함수`,
    heading,
  ).className = "entry-route-count";

  details.addEventListener("toggle", () => {
    if (details.isConnected)
      entryDetailsExpanded = details.open;
  });

  const chosen = entries.find((e) => e.id === routeStart);

  if (chosen) {
    const proof = el("section", undefined, details);
    proof.className = "entry-proof";

    el("h3", "이 함수를 제안한 이유", proof);

    for (const entry of chosen.reasons) {
      const reason = entryReason(entry);

      el("strong", reason.label, proof);
      el("p", reason.why, proof);

      if (entry.detail)
        el("small", `발견한 등록 정보: ${entry.detail}`, proof);

      el(
        "small",
        entry.confidence === "certain"
          ? "코드 표기 확인"
          : entry.confidence === "heuristic"
            ? "코드 관례에 따른 후보"
            : "정적 추정 후보",
        proof,
      );
    }

    const node = index.get(chosen.id);

    el(
      "button",
      `함수 정의 보기 · ${node.file}:${node.lineno || 1} ↗`,
      proof,
      () => open(node),
    );
  }

  const route = el("ol", undefined, details);
  route.className = "intro-route";

  for (const id of activeRoute) {
    const node = index.get(id);
    if (!node) continue;

    const item = el("li", undefined, route);

    el(
      "button",
      node.name
        .split(".")
        .slice(node.type === "method" ? -2 : -1)
        .join("."),
      item,
      () => choose(id, true, true),
    );

    el("small", node.file, item);
  }

  el(
    "p",
    "정적 호출 관계 기반 탐색 후보입니다. 실제 실행 순서를 보장하지 않습니다. 경로의 함수를 누르면 상세 흐름을 엽니다.",
    details,
  ).className = "map-lede";
}
function focusNeighborhood(id) {
  const seen = new Set(id ? [id] : []);
  let front = [...seen];
  for (let depth = 0; depth < 2; depth++) {
    const next = [];
    for (const edge of calls)
      if (front.includes(edge.source) || front.includes(edge.target)) {
        for (const n of [edge.source, edge.target])
          if (index.has(n) && !isTest(index.get(n)) && !seen.has(n)) {
            seen.add(n);
            next.push(n);
          }
      }
    front = next;
  }
  return seen;
}
const HEAT = [
  [0, 0, "0"],
  [1, 2, "1–2"],
  [3, 5, "3–5"],
  [6, 10, "6–10"],
  [11, Infinity, "11+"],
];
const heatOf = (n) => HEAT.findIndex(([lo, hi]) => n >= lo && n <= hi);
function svgEl(tag, attrs, parent, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
// Pan and zoom shared by the project map and the file graph; each keeps its own state object.
const mapZoom = { view: null, dragged: false, startWide: true },
  fileZoom = { view: null, dragged: false, file: null };
const GESTURE_SPEEDS = {
  slow: { label: "느리게", pan: 1, zoom: 0.003 },
  normal: { label: "보통", pan: 1.8, zoom: 0.006 },
  fast: { label: "빠르게", pan: 2.8, zoom: 0.01 },
};
let gestureSpeed = "normal";
function setupZoom(zoom, svg, view, width, height, controls) {
  zoom.observer?.disconnect();
  const project = zoom === mapZoom;
  // Keep the drawing on screen: panning stops at the map's edges instead of sliding it out of view.
  const clamp = (v) => {
    const pad = 10,
      W = svg.clientWidth,
      H = svg.clientHeight;
    if (!W || !H) return v;
    const range = (size, viewSize) => {
      const far = viewSize - size * v.k - pad;
      return [Math.min(pad, far), Math.max(pad, far)];
    };
    const [x0, x1] = range(width, W),
      [y0, y1] = range(height, H);
    return {
      k: v.k,
      x: Math.min(x1, Math.max(x0, v.x)),
      y: Math.min(y1, Math.max(y0, v.y)),
    };
  };
  const apply = () => {
    if (!svg.isConnected || !zoom.view) return;
    zoom.view = clamp(zoom.view);
    view.setAttribute(
      "transform",
      `translate(${zoom.view.x} ${zoom.view.y}) scale(${zoom.view.k})`,
    );
    controls.value.textContent = `${Math.round(zoom.view.k * 100)}%`;
    zoom.onZoom?.(zoom.view.k);
  };
  let pending = false;
  const scheduleApply = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      apply();
    });
  };
  // "whole" fits everything; otherwise only the width, so a tall map opens readable at the top.
  const fit = (whole = true) => {
    const w = svg.clientWidth,
      h = svg.clientHeight;
    const k =
      w && h
        ? Math.min(w / (width + 20), whole ? h / (height + 20) : Infinity, 1.5)
        : 1;
    zoom.view = { k, x: project ? Math.max(10, (w - width*k)/2) : 10, y: project ? Math.max(10, (h-height*k)/2) : 10 };
    apply();
  };
  // Zoom around a point (the cursor or the centre) so that point stays where it is.
  const zoomAt = (factor, cx, cy) => {
    const v = zoom.view,
      k = Math.min(3, Math.max(0.05, v.k * factor));
    zoom.view = {
      k,
      x: cx - ((cx - v.x) * k) / v.k,
      y: cy - ((cy - v.y) * k) / v.k,
    };
    scheduleApply();
  };
  if (zoom.view) apply();
  else if (project) {
    const w = svg.clientWidth, h = svg.clientHeight;
    if (w && h) {
      const k = Math.min(1.15, Math.max(.85, Math.min(w/(width+20), h/(height+20))));
      zoom.view = {k, x: width*k <= w-20 ? (w-width*k)/2 : 10-(zoom.initialX || 0)*k, y:Math.max(10,(h-height*k)/2)};
      apply();
    } else fit(true);
  } else fit(!zoom.startWide);
  zoom.refresh = () => { if (svg.isConnected && svg.clientWidth && svg.clientHeight && zoom.view) apply(); };
  if (typeof ResizeObserver !== "undefined") {
    zoom.observer = new ResizeObserver(zoom.refresh); zoom.observer.observe(svg);
  }
  svg.addEventListener(
    "wheel",
    (event) => {
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? svg.clientHeight
            : 1;
      const speed = GESTURE_SPEEDS[gestureSpeed];
      if (event.ctrlKey || event.metaKey) {
        // Chromium delivers trackpad pinch as Ctrl+wheel. Scale by movement,
        // not event count, so a burst of tiny trackpad events stays gentle.
        const delta = Math.max(-60, Math.min(60, event.deltaY * unit));
        const box = svg.getBoundingClientRect();
        const exponent = Math.max(-0.25, Math.min(0.25, -delta * speed.zoom));
        zoomAt(
          Math.exp(exponent),
          event.clientX - box.left,
          event.clientY - box.top,
        );
      } else {
        // A two-finger scroll pans in screen pixels without changing scale.
        const next = clamp({
          ...zoom.view,
          x: zoom.view.x - event.deltaX * unit * speed.pan,
          y: zoom.view.y - event.deltaY * unit * speed.pan,
        });
        // At the map's edge the wheel goes back to the page, so the page can still scroll.
        if (
          Math.abs(next.x - zoom.view.x) < 0.5 &&
          Math.abs(next.y - zoom.view.y) < 0.5
        )
          return;
        zoom.view = next;
        scheduleApply();
      }
      event.preventDefault();
    },
    { passive: false },
  );
  let drag = null;
  svg.addEventListener("pointerdown", (event) => {
    zoom.dragged = false;
    if (event.button === 0)
      drag = {
        x: event.clientX,
        y: event.clientY,
        vx: zoom.view.x,
        vy: zoom.view.y,
        moved: false,
      };
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      svg.setPointerCapture(event.pointerId);
      svg.classList.toggle("panning", true);
    }
    zoom.view = { ...zoom.view, x: drag.vx + dx, y: drag.vy + dy };
    apply();
  });
  // A drag that started on a box must not also open it.
  const end = () => {
    if (drag?.moved) zoom.dragged = true;
    drag = null;
    svg.classList.toggle("panning", false);
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  const center = () => [svg.clientWidth / 2, svg.clientHeight / 2];
  controls.zoomIn.addEventListener("click", () => zoomAt(1.15, ...center()));
  controls.zoomOut.addEventListener("click", () =>
    zoomAt(1 / 1.15, ...center()),
  );
  controls.fit.addEventListener("click", () => fit(true));
}
function zoomControls(parent) {
  const tools = el("div", undefined, parent);
  tools.className = "map-tools";
  const fit = el("button", "전체 보기", tools);
  fit.className = "map-fit";
  fit.title = "이동·확대 상태를 초기화하고 지도 전체를 화면에 맞춥니다";
  const zoom = el("span", undefined, tools);
  zoom.className = "map-zoom";
  const controls = {
    zoomOut: el("button", "−", zoom),
    value: el("output", "100%", zoom),
    zoomIn: el("button", "+", zoom),
    fit,
  };
  controls.value.setAttribute("aria-label", "지도 배율");
  const label = el("label", "조작 감도 ", tools);
  const sensitivity = el("select", undefined, label);
  sensitivity.setAttribute("aria-label", "지도 조작 감도");
  sensitivity.setAttribute("data-gesture-speed", "true");
  for (const [key, speed] of Object.entries(GESTURE_SPEEDS)) {
    const option = el("option", speed.label, sensitivity);
    option.value = key;
  }
  sensitivity.value = gestureSpeed;
  sensitivity.addEventListener("change", () => {
    if (!GESTURE_SPEEDS[sensitivity.value]) return;
    gestureSpeed = sensitivity.value;
    for (const control of document.querySelectorAll?.("[data-gesture-speed]") ||
      [])
      control.value = gestureSpeed;
    saveLayout();
  });
  el(
    "small",
    "두 손가락으로 이동 · 핀치 또는 Ctrl+휠로 확대·축소",
    parent,
  ).className = "map-gestures";
  controls.zoomOut.setAttribute("aria-label", "축소");
  controls.zoomIn.setAttribute("aria-label", "확대");
  return controls;
}

// Project map, function level: every function is a node, drawn inside the box of the file it belongs to.
// Boxes keep the column layout (distance from entry points); zooming out hides names and shows file-level lines.
const BW = 230,
  BCOL = 290,
  BHEAD = 46,
  BROW = 22,
  BPAD = 8,
  BGAP = 18,
  BTOP = 52,
  FAR = 0.6;
let mapItems = new Map(),
  mapLines = [];
function mapFocus(id) {
  const focused = id || (routeHighlight ? highlightedId : undefined);
  const ids = focused
    ? focusNeighborhood(focused)
    : new Set(routeHighlight ? activeRoute : []);
  if (focused && index.get(focused)?.type === "file") {
    for (const line of mapLines)
      if (line.a === focused || line.b === focused) {
        ids.add(line.a);
        ids.add(line.b);
      }
  }
  const fileIds = new Set(
    [...ids]
      .filter((n) => index.has(n))
      .map((n) => "file:" + index.get(n).file),
  );
  for (const line of mapLines) {
    const routeEdge = activeRoute.some(
      (n, i) => n === line.a && activeRoute[i + 1] === line.b,
    );
    const fileEdge = activeRoute.some(
      (n, i) =>
        activeRoute[i + 1] &&
        "file:" + index.get(n)?.file === line.a &&
        "file:" + index.get(activeRoute[i + 1])?.file === line.b,
    );
    const on = focused
      ? (ids.has(line.a) && ids.has(line.b)) ||
        (fileIds.has(line.a) && fileIds.has(line.b))
      : !!ids.size && (routeEdge || fileEdge);
    line.node.classList.toggle("near", on);
  }
  for (const [key, g] of mapItems)
    g.classList.toggle("near", ids.has(key) || fileIds.has(key));
  document
    .querySelector("#project-map svg")
    ?.classList.toggle("dim", !!ids.size);
}
function renderMap() {
  const workspace = $("project-map").closest(".workspace");
  const previousScroll = workspace?.scrollTop;
  const locationBar = $("breadcrumbs");
  const box = $("project-map");
  const settingsOpen = box.querySelector(".project-map-settings")?.open || false;
  box.replaceChildren();
  if (!data) {
    el("p", "분석이 끝나면 지도가 나타납니다.", box);
    return;
  }
  const map = buildProjectMap(mapLimit),
    changes = functionChanges();
  renderProjectIntro();
  const scope = selectionScope(),
    viewCalls = selectedCallEdges();
  const scopeFiles = new Set([...scope].map((id) => index.get(id)?.file));
  if (onlySelection) {
    const counts = new Map();
    for (const edge of viewCalls) {
      const a = index.get(edge.source)?.file,
        b = index.get(edge.target)?.file;
      if (a && b && a !== b) {
        const key = a + "\n" + b;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    map.calls = [...counts].map(([key, count]) => {
      const [a, b] = key.split("\n");
      return { a, b, count };
    });
    map.cochange = [];
  }
  const heading = el("div", undefined, box);
  heading.className = "map-heading";
  el("h2", "프로젝트 지도", heading);
  heading.append(locationBar);
  const maximize = el("button", "최대화", heading, () => toggleGraphMax("project-map", "maximize-project"));
  maximize.id = "maximize-project"; maximize.className = "graph-max-button";
  syncMaxButtons();
  renderBreadcrumbs();
  const help = el("details", undefined, box); help.className = "project-map-help";
  el("summary", "지도 사용법 및 분석 범위", help);
  el("p", "파일 상자는 접어서 시작합니다. ‘함수 펼치기’로 선택한 파일만 확장하세요. 열은 전체 탐색 입구 후보와의 정적 연결 거리이며 실행 순서가 아닙니다. 강조된 선은 위에서 선택한 흐름입니다.", help).className = "map-lede";
  if (onlySelection)
    el(
      "p",
      selectionIsRoute()
        ? "표시 범위: 위 소개 경로에 포함된 함수와 호출. 공동 변경 선은 숨겼습니다."
        : "표시 범위: 선택 함수와 두 단계 이내 주변 호출. 공동 변경 선은 숨겼습니다.",
      box,
    ).className = "filter-summary";
  const options = el("div", undefined, box);
  options.className = "map-options";
  const testsLabel = el("label", undefined, options);
  const tests = el("input", undefined, testsLabel);
  tests.type = "checkbox";
  tests.checked = mapShowTests;
  el("span", "테스트·기타 파일", testsLabel);
  tests.addEventListener("change", () => {
    mapShowTests = tests.checked;
    renderMap();
  });
  const settings = el("details", undefined, options); settings.className = "project-map-settings"; settings.open = settingsOpen;
  el("summary", "지도 설정", settings);
  const settingsBody = el("div", undefined, settings); settingsBody.className = "map-options";
  const limitLabel = el("label", "함께 변경 집계 ", settingsBody);
  const limit = el("select", undefined, limitLabel);
  for (const [value, text] of [
    [6, "작은 커밋만 (파일 6개 이하)"],
    [50, "함께 변경 탭과 같은 기준 (파일 50개 이하)"],
  ]) {
    const option = el("option", text, limit);
    option.value = String(value);
  }
  limit.value = String(mapLimit);
  limit.addEventListener("change", () => {
    mapLimit = Number(limit.value);
    renderMap();
  });
  el("button", "모든 파일 접기", options, () => {
    expandedFiles.clear();
    renderMap();
  });
  const highlight = el(
    "button",
    routeHighlight ? "경로 강조 끄기" : "경로 강조 켜기",
    options,
    () => {
      routeHighlight = !routeHighlight;
      renderMap();
    },
  );
  highlight.setAttribute("aria-pressed", String(routeHighlight));
  highlight.title =
    "선택 경로를 밝게 표시하거나 일반 표시로 되돌립니다. 선택과 표시 범위는 유지합니다.";
  const controls = zoomControls(settingsBody);

  const cols = MAP_COLUMNS.filter(([, , , extra]) => mapShowTests || !extra)
    .map(([title, sub, test]) => ({
      title,
      sub,
      files: [...map.files.values()]
        .filter((f) => test(f) && (!onlySelection || scopeFiles.has(f.path)))
        .sort(
          (a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.changes - a.changes,
        ),
    }))
    .filter((col) => !onlySelection || col.files.length);
  const shownFiles = new Set(cols.flatMap((c) => c.files.map((f) => f.path)));
  // Function nodes: functions, methods and classes of the shown files that take part in at least one call.
  const fnCalls = viewCalls.filter(
    (e) =>
      index.has(e.source) &&
      index.has(e.target) &&
      e.source !== e.target &&
      shownFiles.has(index.get(e.source).file) &&
      shownFiles.has(index.get(e.target).file) &&
      ["function", "method", "class"].includes(index.get(e.source).type) &&
      ["function", "method", "class"].includes(index.get(e.target).type),
  );
  const linked = new Set([
    ...fnCalls.flatMap((e) => [e.source, e.target]),
    ...(onlySelection ? scope : []),
  ]);
  const symbolsByFile=lookup().symbols;
  const fnsOf = path => {
    const nodes=symbolsByFile.get(path)||[];
    return onlySelection?nodes.filter(n=>scope.has(n.id)):nodes;
  };

  // Layout: boxes stacked per column; rows are the linked functions, most changed first, then source order.
  const pos = new Map(),
    boxes = [];
  let bottom = 0;
  cols.forEach((col, c) => {
    let y = BTOP;
    for (const f of col.files) {
      const all = fnsOf(f.path),
        rows = (
          expandedFiles.has(f.path) ? all.filter((n) => linked.has(n.id)) : []
        ).sort(
          (a, b) =>
            (changes?.get(b.id) || 0) - (changes?.get(a.id) || 0) ||
            (a.lineno || 0) - (b.lineno || 0),
        );
      const rest = all.length - rows.length,
        height = BHEAD + rows.length * BROW + BROW + BPAD;
      boxes.push({ f, x: c * BCOL, y, height, rows, rest });
      pos.set(f.path, { x: c * BCOL, y, height });
      rows.forEach((n, r) =>
        pos.set(n.id, {
          x: c * BCOL,
          y: y + BHEAD + r * BROW + BROW / 2,
          file: f.path,
        }),
      );
      y += height + BGAP;
    }
    bottom = Math.max(bottom, y);
  });
  const width = (Math.max(1, cols.length) - 1) * BCOL + BW + 60,
    height = bottom;

  const viewport = el("div", undefined, box); viewport.className = "project-map-frame";
  const svg = svgEl(
    "svg",
    {
      class: "project-map",
      role: "group",
      "aria-label": "함수 단위 프로젝트 지도",
    },
    viewport,
  );
  const marker = svgEl(
    "marker",
    {
      id: "map-arrow",
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 6,
      markerHeight: 6,
      orient: "auto",
    },
    svgEl("defs", {}, svg),
  );
  svgEl("path", { d: "M0 0 L10 5 L0 10 z", class: "map-arrow" }, marker);
  const view = svgEl("g", { class: "map-viewport" }, svg);
  cols.forEach((col, c) => {
    svgEl(
      "text",
      { x: c * BCOL, y: 16, class: "map-col" },
      view,
      `${col.title} ${col.files.length}`,
    );
    if (col.sub)
      svgEl("text", { x: c * BCOL, y: 34, class: "map-sub" }, view, col.sub);
  });
  // A line leaves the right side of its start and enters the left side of its end;
  // when the end is not further right, it bends around the right side instead.
  const curve = (x1, y1, x2, y2) => {
    if (x2 > x1) {
      const a = x1 + BW,
        mid = (x2 - a) / 2;
      return `M ${a} ${y1} C ${a + mid} ${y1}, ${x2 - mid} ${y2}, ${x2} ${y2}`;
    }
    const right = Math.max(x1, x2) + BW,
      bend = 24 + Math.min(Math.abs(y1 - y2) * 0.12, 60);
    return `M ${x1 + BW} ${y1} C ${right + bend} ${y1}, ${right + bend} ${y2}, ${x2 + BW} ${y2}`;
  };
  const lines = svgEl("g", {}, view);
  mapLines = [];
  const seen = new Set();
  for (const e of fnCalls) {
    const p = pos.get(e.source),
      q = pos.get(e.target),
      key = e.source + ">" + e.target;
    if (!p || !q || seen.has(key)) continue;
    seen.add(key);
    // Calls inside one file only show up when one of their ends is in focus.
    mapLines.push({
      a: e.source,
      b: e.target,
      node: svgEl(
        "path",
        {
          d: curve(p.x, p.y, q.x, q.y),
          class: "map-edge call fn" + (p.file === q.file ? " inner" : ""),
          "marker-end": "url(#map-arrow)",
        },
        lines,
      ),
    });
  }
  // Zoomed out: file-level calls and co-change between box headers.
  const head = (path) => ({
    x: pos.get(path).x,
    y: pos.get(path).y + BHEAD / 2,
  });
  for (const e of map.calls)
    if (shownFiles.has(e.a) && shownFiles.has(e.b)) {
      const p = head(e.a),
        q = head(e.b);
      mapLines.push({
        a: "file:" + e.a,
        b: "file:" + e.b,
        node: svgEl(
          "path",
          {
            d: curve(p.x, p.y, q.x, q.y),
            class:
              "map-edge call file-level" +
              (!expandedFiles.has(e.a) || !expandedFiles.has(e.b)
                ? " summary-link"
                : ""),
            "stroke-width": Math.min(1 + Math.log2(e.count) * 0.55, 4),
            "marker-end": "url(#map-arrow)",
          },
          lines,
        ),
      });
    }
  for (const e of map.cochange)
    if (shownFiles.has(e.a) && shownFiles.has(e.b)) {
      const p = head(e.a),
        q = head(e.b);
      mapLines.push({
        a: "file:" + e.a,
        b: "file:" + e.b,
        node: svgEl(
          "path",
          {
            d: curve(p.x, p.y, q.x, q.y),
            class: "map-edge co" + (e.hidden ? " hidden-link" : ""),
            "stroke-width": Math.min(1.2 + (e.count - 2) * 0.6, 4),
          },
          lines,
        ),
      });
    }

  mapItems = new Map();
  const opener = (g, id, label, action) => {
    g.setAttribute("tabindex", 0);
    g.setAttribute("role", "button");
    g.setAttribute("aria-label", label);
    g.addEventListener("pointerenter", () =>
      mapFocus(index.has(id) ? id : null),
    );
    g.addEventListener("pointerleave", () => mapFocus(null));
    g.addEventListener("focus", () => mapFocus(index.has(id) ? id : null));
    g.addEventListener("blur", () => mapFocus(null));
    const go = () => {
      if (!mapZoom.dragged) action();
    };
    g.addEventListener("click", go);
    g.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        go();
      }
    });
    mapItems.set(id, g);
  };
  for (const { f, x, y, height: h, rows, rest } of boxes) {
    const group = svgEl(
      "g",
      { class: "map-box", transform: `translate(${x} ${y})` },
      view,
    );
    svgEl(
      "rect",
      { class: "map-box-frame", width: BW, height: h, rx: 7 },
      group,
    );
    // Header = the file: colour by change count, a click opens the file graph.
    const header = svgEl(
      "g",
      { class: `map-box-head heat-${heatOf(f.changes)}` },
      group,
    );
    svgEl(
      "title",
      {},
      header,
      `${f.path}\n변경 ${f.changes}회 · 함수 ${f.funcs}개`,
    );
    svgEl("rect", { width: BW, height: BHEAD - 6, rx: 7 }, header);
    svgEl(
      "text",
      { x: 10, y: 17, class: "map-name" },
      header,
      f.name.length > 24 ? f.name.slice(0, 23) + "…" : f.name,
    );
    svgEl(
      "text",
      { x: 10, y: 34, class: "map-meta" },
      header,
      onlySelection
        ? `변경 ${f.changes}회 · 선택 범위 ${fnsOf(f.path).length}개`
        : `변경 ${f.changes}회 · 함수 ${f.funcs}`,
    );
    if (f.entry.length)
      svgEl(
        "text",
        { x: BW - 9, y: 17, class: "map-entry", "text-anchor": "end" },
        header,
        "★",
      );
    opener(
      header,
      "file:" + f.path,
      `${f.path}, 변경 ${f.changes}회, 함수 ${f.funcs}개`,
      () => {
        if (index.has(f.id)) {
          choose(f.id, true, true);
        }
      },
    );
    // Rows = the functions; a click opens that function's call flow.
    rows.forEach((n, r) => {
      const count = changes?.get(n.id) || 0;
      const row = svgEl(
        "g",
        {
          class: "map-fn" + (count ? " changed" : ""),
          transform: `translate(0 ${BHEAD + r * BROW})`,
        },
        group,
      );
      svgEl("title", {}, row, `${n.name}\n${n.file}:${n.lineno || 1}`);
      svgEl(
        "rect",
        { x: 4, y: 1, width: BW - 8, height: BROW - 2, rx: 4 },
        row,
      );
      const label = n.name
        .split(".")
        .slice(n.type === "method" ? -2 : -1)
        .join(".");
      // Kind badge (F function · M method · C class · λ lambda), the same letters and colours as the explorer.
      const kind = ["method", "class", "lambda"].includes(n.type)
        ? n.type
        : "function";
      const badge = svgEl("g", { class: "map-kind", "data-kind": kind }, row);
      svgEl(
        "rect",
        { x: 9, y: BROW / 2 - 7, width: 14, height: 14, rx: 3 },
        badge,
      );
      svgEl(
        "text",
        { x: 16, y: BROW / 2 + 3.5, "text-anchor": "middle" },
        badge,
        { method: "M", class: "C", lambda: "λ" }[kind] || "F",
      );
      // The name fits the row: leave room for the badge and, when present, the change count.
      const room = Math.max(8, Math.floor((BW - 40 - (count ? 54 : 6)) / 8.4));
      svgEl(
        "text",
        { x: 29, y: BROW / 2 + 4, class: "map-fn-name" },
        row,
        label.length > room ? label.slice(0, room - 1) + "…" : label,
      );
      if (count)
        svgEl(
          "text",
          {
            x: BW - 10,
            y: BROW / 2 + 4,
            class: "map-fn-badge",
            "text-anchor": "end",
          },
          row,
          `변경 ${count}`,
        );
      opener(row, n.id, `${n.name}, ${f.path}`, () => {
        highlightedId = n.id;
        choose(n.id);
      });
    });
    const toggle = svgEl(
      "g",
      {
        class: "map-expand",
        transform: `translate(0 ${BHEAD + rows.length * BROW})`,
      },
      group,
    );
    svgEl("rect", { x: 4, y: 0, width: BW - 8, height: BROW, rx: 4 }, toggle);
    svgEl(
      "text",
      { x: 12, y: 16, class: "map-sub" },
      toggle,
      expandedFiles.has(f.path)
        ? `− 접기${rest ? ` · 미연결 ${rest}개는 파일 화면에서` : ""}`
        : `+ 함수 펼치기 (${fnsOf(f.path).length}개)`,
    );
    opener(
      toggle,
      "expand:" + f.path,
      `${f.path} 함수 ${expandedFiles.has(f.path) ? "접기" : "펼치기"}`,
      () => {
        if (expandedFiles.has(f.path)) expandedFiles.delete(f.path);
        else expandedFiles.add(f.path);
        saveLayout();
        renderMap();
      },
    );
  }
  // Semantic zoom: below FAR the names are unreadable, so the map switches to its file-level picture.
  mapZoom.onZoom = (k) => svg.classList.toggle("far", k < FAR);
  mapZoom.startWide = expandedFiles.size > 0;
  // Start at the first occupied column rather than an empty entry lane.
  mapZoom.initialX = boxes.length ? Math.min(...boxes.map(b => b.x)) : 0;
  const toolbar = el("div", undefined, viewport); toolbar.className = "project-map-camera";
  toolbar.append(controls.zoomOut.parentElement, controls.fit);
  setupZoom(mapZoom, svg, view, width, height, controls);
  mapFocus(null);

  const legend = el("div", undefined, box);
  legend.className = "map-legend";
  el("span", "상자 머리 색 = 파일 변경 횟수", legend);
  HEAT.forEach(([, , label], level) => {
    el("span", label, legend).className = `map-bin heat-${level}`;
  });
  el("span", "★ 탐색 입구 후보", legend);
  el(
    "span",
    "── 함수 호출 (확대 시) · 파일 간 호출 (축소 시)",
    legend,
  ).className = "map-key call";
  el(
    "span",
    `- - 함께 변경 (파일 ${mapLimit}개 이하 커밋, 2회 이상)`,
    legend,
  ).className = "map-key co";
  el("span", "같은 파일 안 호출은 함수에 마우스를 올렸을 때만", legend);
  if (workspace && Number.isFinite(previousScroll))
    workspace.scrollTop = previousScroll;
}
// File graph: the functions of one file as nodes, ordered by the calls between them (left calls right),
// with the functions of other files that call in (far left) or are called (far right).
const GW = 210,
  GH = 46,
  GCOL = 270,
  GROW = 60,
  GTOP = 40,
  GMAX = 12;
const GKIND = { function: "함수", method: "메서드", class: "클래스" };
function renderFileGraph(file, box) {
  if (fileZoom.file !== file.file)
    Object.assign(fileZoom, { view: null, file: file.file });
  const scope = selectionScope(),
    graphCalls = selectedCallEdges();
  const members = new Set(
    data.nodes
      .filter(
        (n) =>
          n.file === file.file &&
          ["function", "method", "class"].includes(n.type) &&
          (!onlySelection || scope.has(n.id)),
      )
      .map((n) => n.id),
  );
  if (!members.size && onlySelection) {
    restoreAllConnections(box);
    return;
  }
  const inner = graphCalls.filter(
    (e) =>
      members.has(e.source) &&
      members.has(e.target) &&
      e.source !== e.target &&
      index.has(e.target),
  );
  const into = graphCalls.filter(
    (e) =>
      members.has(e.target) &&
      !members.has(e.source) &&
      index.has(e.source) &&
      index.get(e.source).type !== "module",
  );
  const out = graphCalls.filter(
    (e) =>
      members.has(e.source) && !members.has(e.target) && index.has(e.target),
  );
  const tests = new Set(
    into.filter((e) => isTest(index.get(e.source))).map((e) => e.source),
  );
  // External neighbours, most connected first; tests are counted, not drawn.
  const rank = (edges, key) => {
    const n = new Map();
    for (const e of edges) n.set(e[key], (n.get(e[key]) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  };
  const callersAll = rank(
      into.filter((e) => !tests.has(e.source)),
      "source",
    ),
    calleesAll = rank(out, "target");
  const callers = callersAll.slice(0, GMAX),
    callees = calleesAll.slice(0, GMAX);
  const linked = new Set([
    ...inner.flatMap((e) => [e.source, e.target]),
    ...into.map((e) => e.target),
    ...out.map((e) => e.source),
  ]);
  // Layer = breadth-first distance from the file's own starting functions (not called inside the file).
  const calledInside = new Set(inner.map((e) => e.target));
  const layer = new Map(),
    queue = [...members].filter(
      (id) => linked.has(id) && !calledInside.has(id),
    );
  queue.forEach((id) => layer.set(id, 0));
  for (let i = 0; i < queue.length; i++)
    for (const e of inner)
      if (e.source === queue[i] && !layer.has(e.target)) {
        layer.set(e.target, Math.min(layer.get(queue[i]) + 1, 5));
        queue.push(e.target);
      }
  for (const id of linked)
    if (members.has(id) && !layer.has(id)) layer.set(id, 0); // pure cycles
  const layers = [];
  for (const [id, l] of layer) (layers[l] ||= []).push(id);
  // Order each layer by where its callers sit, which keeps lines from crossing too much.
  const row = new Map(),
    changes = functionChanges();
  layers.forEach((ids, l) => {
    const weight = (id) => {
      const ys = inner
        .filter((e) => e.target === id && row.has(e.source))
        .map((e) => row.get(e.source));
      return ys.length ? ys.reduce((a, b) => a + b) / ys.length : -1;
    };
    ids.sort((a, b) =>
      l
        ? weight(a) - weight(b)
        : (changes?.get(b) || 0) - (changes?.get(a) || 0) ||
          index.get(a).lineno - index.get(b).lineno,
    );
    ids.forEach((id, r) => row.set(id, r));
  });
  const columns = [callers, ...layers, callees];
  const pos = new Map();
  columns.forEach((ids, c) =>
    ids.forEach((id, r) => {
      if (!pos.has(id)) pos.set(id, { x: c * GCOL, y: GTOP + r * GROW });
    }),
  );
  const width = (columns.length - 1) * GCOL + GW + 40,
    height = GTOP + Math.max(1, ...columns.map((c) => c.length)) * GROW + 30;

  const head = el("div", undefined, box);
  head.className = "map-options";
  el(
    "span",
    `${file.file} · 함수 ${members.size}개 · 파일 안 호출 ${inner.length}개`,
    head,
  );
  const controls = zoomControls(head);
  el(
    "p",
    "왼쪽이 이 파일을 부르는 다른 파일의 함수, 가운데가 이 파일의 함수(왼쪽이 오른쪽을 호출), 오른쪽이 이 파일이 부르는 다른 파일의 함수입니다. 함수를 누르면 그 함수의 호출 흐름으로 들어갑니다.",
    box,
  ).className = "map-lede";
  const svg = svgEl(
    "svg",
    {
      class: "project-map file-graph",
      role: "group",
      "aria-label": `${file.file}의 함수 흐름`,
    },
    box,
  );
  const marker = svgEl(
    "marker",
    {
      id: "file-arrow",
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 6,
      markerHeight: 6,
      orient: "auto",
    },
    svgEl("defs", {}, svg),
  );
  svgEl("path", { d: "M0 0 L10 5 L0 10 z", class: "map-arrow" }, marker);
  const view = svgEl("g", { class: "map-viewport" }, svg);
  const titles = [
    `이 파일을 부르는 함수 ${callersAll.length}`,
    ...layers.map((_, l) => (l ? `파일 안 ${l}단계` : "이 파일의 시작 함수")),
    `이 파일이 부르는 함수 ${calleesAll.length}`,
  ];
  titles.forEach((t, c) =>
    svgEl("text", { x: c * GCOL, y: 16, class: "map-col" }, view, t),
  );
  const lines = svgEl("g", {}, view),
    edges = [],
    nodes = new Map();
  const path = (p, q) => {
    if (p.x >= q.x) {
      const x = Math.max(p.x, q.x) + GW,
        bend = 30 + Math.abs(p.y - q.y) * 0.15;
      return `M ${p.x + GW} ${p.y + GH / 2} C ${x + bend} ${p.y + GH / 2}, ${x + bend} ${q.y + GH / 2}, ${q.x + GW} ${q.y + GH / 2}`;
    }
    const x1 = p.x + GW,
      x2 = q.x,
      mid = (x2 - x1) / 2;
    return `M ${x1} ${p.y + GH / 2} C ${x1 + mid} ${p.y + GH / 2}, ${x2 - mid} ${q.y + GH / 2}, ${x2} ${q.y + GH / 2}`;
  };
  const seen = new Set();
  for (const e of [...into, ...inner, ...out]) {
    const key = e.source + ">" + e.target;
    if (seen.has(key) || !pos.has(e.source) || !pos.has(e.target)) continue;
    seen.add(key);
    edges.push({
      a: e.source,
      b: e.target,
      node: svgEl(
        "path",
        {
          d: path(pos.get(e.source), pos.get(e.target)),
          class:
            "map-edge call" + (e.type === "calls_implicit" ? " implicit" : ""),
          "marker-end": "url(#file-arrow)",
        },
        lines,
      ),
    });
  }
  const focus = (id) => {
    const near = id
      ? focusNeighborhood(id)
      : new Set(routeHighlight ? activeRoute.filter((n) => pos.has(n)) : []);
    for (const e of edges) {
      const on = near.has(e.a) && near.has(e.b);
      if (on) {
        near.add(e.a);
        near.add(e.b);
      }
      e.node.classList.toggle("near", on);
    }
    for (const [n, g] of nodes) g.classList.toggle("near", near.has(n));
    svg.classList.toggle("dim", !!near.size);
  };
  for (const [id, { x, y }] of pos) {
    const n = index.get(id),
      own = members.has(id),
      count = changes?.get(id) || 0;
    const g = svgEl(
      "g",
      {
        class:
          "graph-node" + (own ? "" : " external") + (count ? " changed" : ""),
        transform: `translate(${x} ${y})`,
        tabindex: 0,
        role: "button",
        "aria-label": `${n.name}, ${n.file}:${n.lineno || 1}`,
      },
      view,
    );
    svgEl("title", {}, g, `${n.name}\n${n.file}:${n.lineno || 1}`);
    svgEl("rect", { width: GW, height: GH, rx: 6 }, g);
    // Functions show their own name; methods show Class.method (the module prefix only repeated the file).
    const label = n.name
      .split(".")
      .slice(n.type === "method" ? -2 : -1)
      .join(".");
    // Kind badge, the same letters and colours as the explorer and the project map.
    const kind = ["method", "class", "lambda"].includes(n.type)
      ? n.type
      : "function";
    const badge = svgEl("g", { class: "map-kind", "data-kind": kind }, g);
    svgEl("rect", { x: 9, y: 7, width: 15, height: 15, rx: 3 }, badge);
    svgEl(
      "text",
      { x: 16.5, y: 18, "text-anchor": "middle" },
      badge,
      { method: "M", class: "C", lambda: "λ" }[kind] || "F",
    );
    const room = Math.floor((GW - 40) / 7.3);
    svgEl(
      "text",
      { x: 31, y: 19, class: "graph-name" },
      g,
      label.length > room ? "…" + label.slice(-(room - 1)) : label,
    );
    svgEl(
      "text",
      { x: 10, y: 36, class: "graph-file" },
      g,
      own
        ? `${GKIND[n.type]} · ${n.lineno || 1}번째 줄`
        : `${n.file.split("/").pop()}:${n.lineno || 1}`,
    );
    if (count)
      svgEl(
        "text",
        { x: GW - 8, y: 36, class: "graph-badge", "text-anchor": "end" },
        g,
        `변경 ${count}회`,
      );
    g.addEventListener("pointerenter", () => focus(id));
    g.addEventListener("pointerleave", () => focus(null));
    g.addEventListener("focus", () => focus(id));
    g.addEventListener("blur", () => focus(null));
    const enter = () => {
      if (!fileZoom.dragged) {
        highlightedId = id;
        choose(id);
      }
    };
    g.addEventListener("click", enter);
    g.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        enter();
      }
    });
    nodes.set(id, g);
  }
  const bottom = GTOP + Math.max(callers.length, callees.length) * GROW + 14;
  if (callersAll.length > GMAX)
    svgEl(
      "text",
      { x: 0, y: bottom, class: "map-sub" },
      view,
      `외 ${callersAll.length - GMAX}개`,
    );
  if (calleesAll.length > GMAX)
    svgEl(
      "text",
      { x: (columns.length - 1) * GCOL, y: bottom, class: "map-sub" },
      view,
      `외 ${calleesAll.length - GMAX}개`,
    );
  setupZoom(fileZoom, svg, view, width, height, controls);
  focus(null);
  if (tests.size)
    el(
      "small",
      `이 파일을 직접 호출하는 테스트 ${tests.size}개는 그림에서 뺐습니다.`,
      box,
    );
  // Functions without any call found are still listed, so nothing in the file goes missing.
  const loose = [...members].filter((id) => !linked.has(id));
  if (loose.length) {
    const more = el("details", undefined, box);
    el("summary", `호출 관계가 확인되지 않은 함수 ${loose.length}개`, more);
    loose.forEach((id) => {
      el(
        "button",
        index.get(id).name.split(".").slice(-2).join("."),
        more,
        () => choose(id),
      ).className = "commit";
    });
  }
}
$("toggle-map").addEventListener("click", () => {
  if (!data) return;

  showMap(!mapMode);

  if (!mapMode) render();
});
const gitTabs = ["cochange", "history", "insights"];
function updateGitTabs() {
  for (const name of gitTabs) {
    const button = $(name + "-tab");
    button.setAttribute("aria-selected", String(tab === name));
    button.tabIndex = tab === name ? 0 : -1;
  }
  $("history").hidden = tab === "insights";
  $("git-insights").hidden = tab !== "insights";
  $("history").setAttribute("aria-labelledby", tab + "-tab");
}
function selectGitTab(name) {
  tab = name;
  updateGitTabs();
  if (selected) history();
  saveLayout();
}
for (const [i, name] of gitTabs.entries()) {
  const button = $(name + "-tab");
  button.addEventListener("click", () => selectGitTab(name));
  button.addEventListener("keydown", (event) => {
    let next;
    if (event.key === "ArrowRight") next = (i + 1) % gitTabs.length;
    if (event.key === "ArrowLeft")
      next = (i + gitTabs.length - 1) % gitTabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = gitTabs.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    selectGitTab(gitTabs[next]);
    $(gitTabs[next] + "-tab").focus();
  });
}

// Remember panel widths and visibility for this webview across reloads.
const savedLayout = api.getState?.() || {};
onlySelection = savedLayout.onlySelection === true;
introExpanded = true;
if (Object.hasOwn(GESTURE_SPEEDS, savedLayout.gestureSpeed))
  gestureSpeed = savedLayout.gestureSpeed;
let browserWidth = Number.isFinite(savedLayout.browserWidth)
  ? savedLayout.browserWidth
  : 280;
let historyWidth = Number.isFinite(savedLayout.historyWidth)
  ? savedLayout.historyWidth
  : 280;
let explorerCollapsed = savedLayout.explorerCollapsed === true;
let historyCollapsed = savedLayout.historyCollapsed !== false;
if (gitTabs.includes(savedLayout.tab)) tab = savedLayout.tab;
function saveLayout() {
  api.setState?.({
    explorerCollapsed,
    browserWidth,
    historyWidth,
    historyCollapsed,
    tab,
    gestureSpeed,
    onlySelection,
    introExpanded,
  });
}
function applyLayout() {
  const layout = $("layout");
  const collapsed = historyCollapsed;
  layout.style.setProperty("--browser-width", `${browserWidth}px`);
  layout.style.setProperty("--history-width", `${historyWidth}px`);
  layout.classList.toggle("history-collapsed", collapsed);
  $("git-sidebar").hidden = collapsed;
  $("history-resize").hidden = collapsed;
  $("reopen-history").hidden = !collapsed;
  const gitLabel = collapsed ? "Git 패널 열기" : "Git 패널 접기";
  if (window.KnitUI)
    window.KnitUI.iconButton($("toggle-history"), "panel", gitLabel);
  else $("toggle-history").textContent = gitLabel;
  layout.classList.toggle("explorer-collapsed", explorerCollapsed);
  $("code-browser").hidden = explorerCollapsed;
  $("browser-resize").hidden = explorerCollapsed;
  if ($("reopen-explorer")) {
    $("reopen-explorer").hidden = !explorerCollapsed;
  }
  if ($("toggle-explorer")) {
    $("toggle-explorer").setAttribute(
      "aria-expanded",
      String(!explorerCollapsed),
    );
    if (window.KnitUI)
      window.KnitUI.iconButton(
        $("toggle-explorer"),
        "explorer",
        explorerCollapsed ? "탐색기 열기" : "탐색기 접기",
      );
  }
  $("toggle-history").setAttribute("aria-expanded", String(!collapsed));
  for (const [id, width, min, max] of [
    ["browser-resize", browserWidth, 150, 420],
    ["history-resize", historyWidth, 240, 480],
  ]) {
    $(id).setAttribute("aria-valuenow", String(width));
    $(id).setAttribute("aria-valuemin", String(min));
    $(id).setAttribute("aria-valuemax", String(max));
  }
  refreshGraphGeometry();
}
function resizePanel(side, value) {
  if (side === "browser") browserWidth = Math.max(150, Math.min(420, value));
  else historyWidth = Math.max(240, Math.min(480, value));
  applyLayout();
  saveLayout();
}
function setGitPanelCollapsed(collapsed) {
  historyCollapsed = collapsed;
  applyLayout();
  saveLayout();
}
$("toggle-history").addEventListener("click", () => {
  setGitPanelCollapsed(!historyCollapsed);
});
$("collapse-history").addEventListener("click", () => {
  setGitPanelCollapsed(true);
  $("reopen-history").focus();
});

$("reopen-history").addEventListener("click", () => {
  setGitPanelCollapsed(false);
  $("collapse-history").focus();
});
for (const side of ["browser", "history"]) {
  const handle = $(side + "-resize");
  let drag;
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    drag = {
      x: event.clientX,
      width: side === "browser" ? browserWidth : historyWidth,
    };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", (event) => {
    if (drag)
      resizePanel(
        side,
        drag.width + (event.clientX - drag.x) * (side === "browser" ? 1 : -1),
      );
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    handle.addEventListener(type, () => {
      drag = undefined;
    });
  }
  handle.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const width = side === "browser" ? browserWidth : historyWidth;
    const direction =
      (event.key === "ArrowRight" ? 1 : -1) * (side === "browser" ? 1 : -1);
    resizePanel(
      side,
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? 10000
          : width + direction * 20,
    );
  });
}
function setExplorerCollapsed(next) {
  explorerCollapsed = next;
  applyLayout();
  saveLayout();
}

$("toggle-explorer")?.addEventListener("click", () => {
  setExplorerCollapsed(!explorerCollapsed);
});

$("collapse-explorer")?.addEventListener("click", () => {
  setExplorerCollapsed(true);
});

$("reopen-explorer")?.addEventListener("click", () => {
  setExplorerCollapsed(false);
});

applyLayout();
updateGitTabs();
// B mode runs in its own Webview section; the established A view stays intact.
let shellMode = "map",
  aInitialized = false;
let aScroll = 0;
function setShellMode(mode) {
  closeGraphMax();
  if (shellMode === "a") aScroll = $("focus").closest(".workspace").scrollTop;
  shellMode = ["a", "b", "map"].includes(mode) ? mode : "map";
  document.body.classList.toggle("code-map-mode", shellMode === "map");
  if ($("code-map")) $("code-map").hidden = shellMode !== "map";
  if ($("mode-map"))
    $("mode-map").setAttribute("aria-pressed", String(shellMode === "map"));
  window.KnitCodeMap?.setVisible(shellMode === "map");
  window.KnitAExplanation?.setVisible(shellMode === "a");
  $("layout").hidden = shellMode !== "a";
  $("b-mode").hidden = shellMode !== "b";
  $("mode-a").setAttribute("aria-pressed", String(shellMode === "a"));
  $("mode-b").setAttribute("aria-pressed", String(shellMode === "b"));
  for (const id of ["toggle-map", "toggle-history", "toggle-explorer"])
    $(id).hidden = shellMode !== "a";
  if (shellMode === "b") window.KnitB?.render();
  else if (shellMode === "a" && data) {
    // Code Map loads data without constructing the legacy A view. Entering via
    // the tab must initialize its tree, explanation and visibility together.
    if (!aInitialized) {
      mapMode = true;
      introExpanded = true;
      aInitialized = true;
    }
    window.KnitAExplanation?.select(selected);
    if (mapMode) {
      tree();
      showMap(true);
    } else {
      showMap(false);
      render();
    }
    $("focus").closest(".workspace").scrollTop = aScroll;
  }
}
$("mode-map")?.addEventListener("click", () => setShellMode("map"));
$("mode-a").addEventListener("click", () => setShellMode("a"));
$("mode-b").addEventListener("click", () => setShellMode("b"));
window.KnitBBridge = {
  openA(id) {
    setShellMode("a");
    if (index.has(id)) choose(id, true, true);
  },
  openCode(id) {
    const node = index.get(id);
    if (node) open(node);
  },
};
window.KnitMapBridge = {
  getData: () => data,
  getStatus: () => lastAnalysisStatus,
  requestData: () => api.postMessage({ type: "viewReady" }),
  openCode(id) {
    const n = index.get(id);
    if (n) open(n);
  },
  openA(id) {
    setShellMode("a");
    if (index.has(id)) choose(id, true, true);
  },
};
setShellMode("map");
window.addEventListener("message", ({ data: message }) => {
  if (message.type === "gitValidationStatus")
    $("git-validation-status").textContent = message.text;
  if (message.type === "gitValidation") {
    gitValidation = message.data;
    changeCounts = undefined;
    $("git-validation-status").textContent = gitValidation.available
      ? "Git 분석 완료"
      : "Git 이력 없음";
    if (index.has(selected)) {
      renderGitValidation();
      if (!mapMode) flow();
    }
    if (mapMode) renderMap();
    return;
  }
  if (message.type === "status") {
    $("status").textContent = message.text;
    lastAnalysisStatus = message;
    window.KnitUI?.analysisStatus(message);
    window.KnitCodeMap?.setStatus(message);
  }
  if (message.type !== "data") return;
  const previousProject = data?.project?.name;
  data = message.data;
    if (previousProject !== data.project?.name) {
    mapZoom.view = null;
    fileZoom.view = null;
    flowScale = 1;
  }
  changeCounts = undefined;
  window.KnitUI?.project(data);
  lastAnalysisStatus = { type: "status", state: "complete", text: "분석 완료" };
  window.KnitUI?.analysisStatus(lastAnalysisStatus);
  window.KnitCodeMap?.setData(data);
  index = new Map(data.nodes.map((n) => [n.id, n]));
  calls = data.edges.filter((e) =>
    ["calls", "calls_override", "instantiates", "calls_implicit"].includes(
      e.type,
    ),
  );
  primaryOutgoing = new Map();
  for (const edge of calls)
    if (index.has(edge.source) && index.has(edge.target)) {
      const target = index.get(edge.target);
      if (
        edge.type === "calls" &&
        ["function", "method"].includes(target.type) &&
        !target.name.split(".").pop().startsWith("__")
      ) {
        if (!primaryOutgoing.has(edge.source))
          primaryOutgoing.set(edge.source, new Set());
        primaryOutgoing.get(edge.source).add(edge.target);
      }
    }
  window.KnitB?.setData(data);
  activeRoute = routeStart ? representativePath(routeStart) : [];
  if (highlightedId && !index.has(highlightedId)) highlightedId = undefined;
  const s = data.summary;
  const counts = data.status_summary?.statuses || {};
  const cutoffs = data.flow?.recursion_or_budget_cutoffs || 0;
  $("status").textContent =
    `${s.files} Python 파일 · 내부 호출 ${counts.RESOLVED_INTERNAL || 0} · 외부·내장 ${counts.KNOWN_NON_INTERNAL || 0} · 미확정 ${counts.UNKNOWN || 0} · 저장된 소스의 정적 후보${data.warnings.length ? " · 파싱 제외: " + data.warnings.join("; ") : ""}${cutoffs ? ` · 재귀·계산 한도에서 보수적 처리 ${cutoffs}회` : ""}`;
  const initial =
    data.nodes.find(
      (n) =>
        n.file === message.initialFile &&
        ["function", "method"].includes(n.type),
    ) ||
    data.nodes.find((n) => ["function", "method"].includes(n.type)) ||
    data.nodes[0];
  trail = trail.filter((entry) => index.has(entry.id));
  if (initial && shellMode === "map") {
    selected = index.has(selected) ? selected : initial.id;
  } else if (initial) {
    choose(index.has(selected) ? selected : initial.id, false);
  } else {
    selected = undefined;
    tree();
    for (const id of ["focus", "flow", "evidence", "history", "history-file"])
      $(id).replaceChildren();
    el("p", "분석할 Python 코드가 없습니다.", $("flow"));
    showMap(true);
  }
});
if (typeof ResizeObserver !== "undefined") {
  const header = $("analysis-view-header");

  const updateHeaderHeight = () => {
    if (header.offsetHeight) {
      $("analysis-view-panel").style.setProperty(
        "--analysis-header-height",
        `${header.offsetHeight}px`,
      );
    }
  };

  new ResizeObserver(updateHeaderHeight).observe(header);

  updateHeaderHeight();
}

api.postMessage({ type: "ready" });

window.addEventListener("resize", () => window.KnitB?.onResize());
window.addEventListener("resize", () =>
  requestAnimationFrame(() => {
    if (shellMode !== "a") return;
    if (mapMode && data) {
      mapZoom.refresh?.();
    } else if (index.get(selected)?.type === "file") {
      fileZoom.refresh?.();
    } else {
      anchorFlowFocus($("flow"));
      wires();
    }
  }),
);
