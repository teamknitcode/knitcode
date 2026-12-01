// Real-browser regression with the actual extension HTML/CSP and a real analyzer export.
// No hardcoded graph fixture. Transport shim replaces only VS Code's host messaging.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const {chromium}=require(process.env.KNITCODE_PLAYWRIGHT_MODULE||'playwright');
const payload=path.resolve(process.env.KNITCODE_MAP_DATA||path.join(root,'out/ui-test/analysis.json'));
const output=path.resolve(process.env.KNITCODE_MAP_OUTPUT||path.join(root,'out/ui-test/browser-check'));
(async()=>{
 await fs.mkdir(output,{recursive:true});const raw=await fs.readFile(payload),data=JSON.parse(raw);
 const source=await fs.readFile(path.join(root,'vscode-extension/extension.js'),'utf8');
 let html=source.split('panel.webview.html = `')[1].split(/`;\r?\n/)[0];
 html=html.replace(/\$\{resource\(['"]([^'"]+)['"]\)\}/g,'/media/$1').replaceAll('${nonce}','map-test').replaceAll('${panel.webview.cspSource}',"'self'");
 html=html.replace("worker-src 'self' blob:;","worker-src 'self' blob:; connect-src 'self';");
 const shim=`<script nonce="map-test">window.previewMessages=[];window.acquireVsCodeApi=()=>({getState:()=>({}),setState:()=>{},postMessage:m=>{window.previewMessages.push(m);if(m.type.startsWith('chat'))window.knitChatHost?.(m);if(m.type==='ready')fetch('/analysis.json').then(r=>r.json()).then(data=>window.dispatchEvent(new MessageEvent('message',{data:{type:'data',data}})));}});</script>`;
 html=html.replace('<head>','<head>'+shim).replace('<body>','<body class="vscode-dark">').replace('</head>','<link rel="stylesheet" href="/theme.css"></head>');
 const theme=`:root{--vscode-editor-background:#11161e;--vscode-sideBar-background:#171e28;--vscode-foreground:#cbd5e5;--vscode-descriptionForeground:#7f8da4;--vscode-font-family:system-ui,sans-serif;--vscode-editor-font-family:ui-monospace,monospace;--vscode-input-background:#11161e;--vscode-list-hoverBackground:#202a3a;}body.vscode-light{--vscode-editor-background:#f8fafc;--vscode-sideBar-background:#eef2f7;--vscode-foreground:#25334a;--vscode-descriptionForeground:#68768d;--vscode-input-background:#fff;--vscode-list-hoverBackground:#e4eaf3;}`;
 const browser=await chromium.launch({executablePath:process.env.KNITCODE_CHROME||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 let liveChat,liveChatEvents=[];
 try{
  const page=await browser.newPage({viewport:{width:1500,height:960},deviceScaleFactor:1});const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  let chatActions=[];
  if(process.env.KNITCODE_BROWSER_CHAT==='1'){
   const {createOllamaChatAdapter}=require(path.join(root,'vscode-extension/natural_language/ollama-chat'));
   const {createDefaultModelGateway}=require(path.join(root,'vscode-extension/natural_language/model-adapters'));
   const {createChatController}=require(path.join(root,'vscode-extension/natural_language/chat-controller'));
   const adapter=createOllamaChatAdapter(()=>({endpoint:'http://127.0.0.1:11434',model:process.env.KNITCODE_CHAT_MODEL||'qwen3:8b',timeout:180000}));
   liveChat=createChatController({vscode:{workspace:{isTrusted:true}},root:process.env.KNITCODE_PROJECT_ROOT,getData:()=>data,isBusy:()=>false,adapter,gateway:createDefaultModelGateway(adapter),
    post:m=>{liveChatEvents.push(m);return page.evaluate(message=>window.dispatchEvent(new MessageEvent('message',{data:message})),m).catch(()=>{});},openSource:async(...args)=>chatActions.push(args)});
   await page.exposeFunction('knitChatHost',m=>liveChat.handle(m));
  }
  await page.route('**/*',async route=>{
   const name=new URL(route.request().url()).pathname;
   if(name==='/')return route.fulfill({body:html,contentType:'text/html'});
   if(name==='/analysis.json')return route.fulfill({body:raw,contentType:'application/json'});
   if(name==='/theme.css')return route.fulfill({body:theme,contentType:'text/css'});
   if(name.startsWith('/media/')){const file=path.join(root,'vscode-extension',name);return route.fulfill({body:await fs.readFile(file),contentType:file.endsWith('.css')?'text/css':'application/javascript'});}
   return route.fulfill({status:404,body:''});
  });
  const until=async(fn,_arg,opts={})=>{const end=Date.now()+(opts.timeout||10000);while(Date.now()<end){if(await page.evaluate(fn,_arg))return;await page.waitForTimeout(40);}throw new Error('Browser condition timed out');};
  const start=Date.now();await page.goto('http://127.0.0.1:8765/');
  await until(()=>window.KnitCodeMap?.inspect().nodes>0&&!window.KnitCodeMap.inspect().layoutRunning,{},{timeout:20000});
  await page.waitForTimeout(180);
  const inspect=()=>page.evaluate(()=>window.KnitCodeMap.inspect());const before=await inspect();
  if(process.env.KNITCODE_UI_PROFILE==='1'){
   await page.locator('#mode-a').click();
   const profile=await page.evaluate(()=>{
    const sample=fn=>{const times=[];for(let i=0;i<7;i++){const start=performance.now();fn();times.push(performance.now()-start);}return times;};
    const project=sample(()=>renderMap());const explorer=sample(()=>tree());
    const funcs=data.nodes.filter(n=>['function','method'].includes(n.type));let target=0;
    const selections=sample(()=>{selected=funcs[target++%funcs.length].id;tree();});
    return {projectMs:project,explorerMs:explorer,selectionMs:selections,domNodes:document.querySelectorAll('*').length,
      svgNodes:document.querySelectorAll('#project-map *').length,files:data.summary.files,nodes:data.nodes.length,edges:data.edges.length};
   });
   await fs.writeFile(path.join(output,'profile.json'),JSON.stringify(profile,null,2)+'\n');console.log(JSON.stringify(profile,null,2));return;
  }

  assert.equal(before.nodes,data.nodes.filter(n=>['function','method','lambda'].includes(n.type)).length);
  const intro=typeof data.project?.description==='string'?data.project.description.replace(/\s+/g,' ').trim():'';
  const introduction=page.locator('.cm-project-intro');
  if(intro){assert.equal(await introduction.textContent(),intro);assert(await introduction.isVisible());
   if(await page.locator('.cm-intro-toggle').isVisible()){await page.locator('.cm-intro-toggle').click();assert.equal(await page.locator('.cm-intro-toggle').getAttribute('aria-expanded'),'true');await page.locator('.cm-intro-toggle').click();assert.equal(await page.locator('.cm-intro-toggle').getAttribute('aria-expanded'),'false');}
  }else assert.equal(await introduction.isVisible(),false);
  const frozen=JSON.stringify(before.positions);assert(before.rows<80,'explorer must be virtualized');
  await page.screenshot({path:path.join(output,'overview-dark.png')});
  const funcs=data.nodes.filter(n=>['function','method','lambda'].includes(n.type));
  const degree=new Map();for(const e of data.edges){degree.set(e.source,(degree.get(e.source)||0)+1);degree.set(e.target,(degree.get(e.target)||0)+1);}
  const first=[...funcs].sort((a,b)=>(degree.get(b.id)||0)-(degree.get(a.id)||0))[0];
  const firstPos=before.positions.find(p=>p[0]===first.id);
  const second=[...funcs].filter(n=>n.id!==first.id).sort((a,b)=>{const pa=before.positions.find(p=>p[0]===a.id),pb=before.positions.find(p=>p[0]===b.id);return Math.hypot(pb[1]-firstPos[1],pb[2]-firstPos[2])-Math.hypot(pa[1]-firstPos[1],pa[2]-firstPos[2]);})[0];
  async function select(n){await page.locator('.cm-search').fill(n.name);await page.locator('.cm-tree-function').first().click();}
  await select(first);await page.waitForTimeout(150);const mid=await inspect();assert(mid.flightRunning,'camera must interpolate over time');assert.notDeepEqual(mid.camera,before.camera);
  await select(second);await until(()=>!window.KnitCodeMap.inspect().flightRunning);await page.waitForTimeout(100);
  let state=await inspect();assert.equal(state.selected,second.id);assert.equal(JSON.stringify(state.positions),frozen,'selection cannot move layout coordinates');
  assert(Math.abs(state.selectedScreen.x-state.viewport.width/2)<2,JSON.stringify({camera:state.camera,screen:state.selectedScreen,viewport:state.viewport}));assert(Math.abs(state.selectedScreen.y-state.viewport.height/2)<2);
  assert.equal(state.level,'Details');assert(state.selectedLabel.includes('\n'+second.file),'semantic details must expose the file path');
  await page.getByRole('button',{name:'선택 함수 소스 열기',exact:true}).click();
  assert(await page.evaluate(id=>window.previewMessages.some(m=>m.type==='open'&&m.id===id),second.id));
  await page.locator('#mode-a').click();
  assert(await page.locator('#layout').isVisible());
  assert(await page.locator('#tree details').count()>0,'first A tab entry must initialize the explorer');
  assert(!(await page.locator('#a-explanation').textContent()).includes('코드 탐색에서 파일이나 함수를 선택하면'),'selected A node must synchronize with its explanation');
  assert(await page.evaluate(()=>window.previewMessages.some(m=>m.type==='roleLocalPrepare')));
  await page.screenshot({path:path.join(output,'a-first-entry.png')});
  await page.locator('#mode-map').click();
  await page.getByRole('button',{name:'기존 분석 근거·Git·호출 상세 보기',exact:true}).click();await page.waitForTimeout(60);assert(await page.locator('#layout').isVisible());
  if(process.env.KNITCODE_SUMMARY_STATE){
   const summary=JSON.parse(await fs.readFile(process.env.KNITCODE_SUMMARY_STATE));
   await page.evaluate(state=>{window.KnitMapBridge.openA(state.id);window.dispatchEvent(new MessageEvent('message',{data:state}));},summary);
   const fields=page.locator('#a-explanation .summary-fields');assert(await fields.isVisible());
   assert((await fields.textContent()).includes('역할 · 모델 요약'));
   assert((await fields.textContent()).includes(summary.sources[0].facts.signature));
   assert.equal(await page.locator('#a-explanation .summary-raw').getAttribute('open'),null);
   await page.screenshot({path:path.join(output,'a-summary-dark.png')});
   await page.locator('#a-explanation .summary-raw summary').click();
   assert((await page.locator('#a-explanation .summary-raw').textContent()).includes(summary.result.summaries[0].english));
   await page.locator('#a-explanation .summary-raw summary').click();
   await page.getByRole('button',{name:'근거 코드 보기',exact:true}).click();
   assert(await page.evaluate(token=>window.previewMessages.some(m=>m.type==='roleLocalOpen'&&m.token===token),summary.token));
  }
  await page.locator('#mode-b').click();assert(await page.locator('#b-mode').isVisible());
  if (!liveChat) {
    const toggle = name => page.locator('.chat-providers').getByRole('button', {name, exact: true});
    const emit = data => page.evaluate(message => window.dispatchEvent(new MessageEvent('message', {data: message})), data);
    const draft = page.locator('#b-chat-input');
    await draft.fill('로컬 질문 초안');
    await toggle('ChatGPT (Codex)').click();
    assert.equal(await draft.inputValue(), '');
    await emit({type:'chatConnection', provider:'local', ok:true, model:'Ollama'});
    assert(await page.locator('#b-chat-send').isDisabled());
    await page.locator('#b-chat-login').click();
    assert(await page.evaluate(() => window.previewMessages.some(m => m.type === 'chatLogin' && m.provider === 'codex')));
    const codexStatus={type:'chatConnection',provider:'codex',ok:true,model:'ChatGPT (Codex)',
      models:[{id:'sample',name:'Sample model',efforts:['low','high']}]};
    await emit(codexStatus);
    assert(await page.locator('#b-chat-switch').isVisible());
    await page.locator('#b-chat-model').selectOption('sample');
    await page.locator('#b-chat-effort').selectOption('high');
    await draft.fill('코드 설명');
    await page.locator('#b-chat-send').click();
    assert(await page.evaluate(()=>window.previewMessages.some(m=>m.type==='chatAsk'&&m.options.modelId==='sample'&&m.options.effort==='high')));
    assert(await toggle('Claude').isDisabled());
    await emit({type:'chatState', provider:'codex', state:'complete', requestId:'chat-1', text:'예시 답변',
      sources:[{id:'E1', file:'example.py', start:1, title:'예시'}]});
    await toggle('Claude').click();
    await emit({type:'chatConnection',provider:'claude',ok:false,text:'Claude 계정 로그인이 필요합니다.'});
    await page.getByRole('button',{name:'Claude 로그인',exact:true}).click();
    assert(await page.evaluate(()=>window.previewMessages.some(m=>m.type==='chatLogin'&&m.provider==='claude')));
    const checks=await page.evaluate(()=>window.previewMessages.filter(m=>m.type==='chatCheck'&&m.provider==='claude').length);
    await emit({type:'chatAccountChanged',provider:'claude'});
    assert.equal(await page.evaluate(()=>window.previewMessages.filter(m=>m.type==='chatCheck'&&m.provider==='claude').length),checks+1);
    await emit({type:'chatConnection',provider:'claude',ok:true,model:'Sonnet',defaultId:'sonnet',models:[{id:'sonnet',name:'Sonnet',efforts:[]}]});
    assert.equal(await page.locator('#b-chat-model').inputValue(),'sonnet');
    assert(await page.locator('#b-chat-effort').isDisabled());
    assert.equal(await page.locator('.chat-answer').count(), 0);
    assert.match(await page.locator('#b-chat-scope').textContent(), /Anthropic/);
    await toggle('Local').click();
    assert(await page.locator('#b-chat-options').isHidden());
    assert.equal(await draft.inputValue(), '로컬 질문 초안');
    await toggle('ChatGPT (Codex)').click();
    await emit(codexStatus);
    assert.equal(await page.locator('#b-chat-model').inputValue(),'sample');
    assert.equal(await page.locator('#b-chat-effort').inputValue(),'high');
    await page.getByRole('button', {name:'example.py:1'}).click();
    assert(await page.evaluate(() => window.previewMessages.some(m => m.type === 'chatOpen' && m.provider === 'codex' && m.sourceId === 'E1')));
    await page.locator('#b-chat-switch').click();
    assert(await page.evaluate(()=>window.previewMessages.some(m=>m.type==='chatSwitchAccount'&&m.provider==='codex')));
    assert(await page.locator('#b-chat-send').isDisabled());
    await emit({type:'chatReset',provider:'codex'});await emit({type:'chatAccountChanged',provider:'codex'});await emit(codexStatus);
    assert.equal(await page.locator('#b-chat-model').inputValue(),'');
    assert.equal(await page.locator('.chat-answer').count(),0);
    await toggle('Local').click();
  }
  await page.locator('#mode-map').click();await page.waitForTimeout(150);state=await inspect();assert.equal(state.selected,second.id);assert.equal(JSON.stringify(state.positions),frozen);
  await select(first);await until(()=>!window.KnitCodeMap.inspect().flightRunning);await page.waitForTimeout(100);
  await page.screenshot({path:path.join(output,'focus-dark.png')});
  await page.evaluate(()=>{document.body.classList.remove('vscode-dark');document.body.classList.add('vscode-light');});await page.waitForTimeout(150);
  await page.screenshot({path:path.join(output,'focus-light.png')});
  await page.getByRole('button',{name:'전체 그래프 보기',exact:true}).click();await until(()=>!window.KnitCodeMap.inspect().flightRunning);
  state=await inspect();assert.equal(state.selected,null);assert(Math.abs(state.camera.ratio-1)<.00001);assert.equal(state.level,'Overview');
  await page.emulateMedia({reducedMotion:'reduce'});await select(second);await until(()=>!window.KnitCodeMap.inspect().flightRunning);await page.waitForTimeout(60);state=await inspect();assert.equal(state.selected,second.id);assert(Math.abs(state.camera.ratio-.22)<.00001);assert(!state.flightRunning);
  await page.setViewportSize({width:800,height:720});await page.waitForTimeout(150);await page.screenshot({path:path.join(output,'compact-light.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no document horizontal overflow');
  assert.equal(JSON.stringify((await inspect()).positions),frozen);
  // Workbench uses the same real graph and metrics, not separate mock data.
  await page.setViewportSize({width:1500,height:960});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>{document.body.classList.remove('vscode-light');document.body.classList.add('vscode-dark');});
  assert.equal(await page.locator('#project-metrics .metric strong').first().textContent(),data.summary.files.toLocaleString());
  const expectedCounts=data.status_summary?.statuses||{};
  assert.equal(await page.locator('#project-metrics .metric-unresolved strong').textContent(),(expectedCounts.UNKNOWN||0).toLocaleString());
  assert((await page.locator('header').boundingBox()).height<=64,'header must remain compact');
  await page.locator('#mode-a').click();
  await page.evaluate(id=>window.KnitMapBridge.openA(id),first.id);await page.waitForTimeout(250);
  assert.equal(await page.locator('#focus h1').textContent(),first.name.split('.').slice(first.type==='method'?-2:-1).join('.'));
  assert.equal(await page.locator('#symbol-metrics .metric-dynamic strong').textContent(),'—','missing runtime observations cannot be reported as zero');
  const oldWidth=Number(await page.locator('#browser-resize').getAttribute('aria-valuenow'));
  await page.locator('#browser-resize').press('ArrowRight');
  assert.equal(Number(await page.locator('#browser-resize').getAttribute('aria-valuenow')),oldWidth+20);
  await page.locator('#collapse-explorer').click();assert.equal(await page.locator('#code-browser').isVisible(),false);
  await page.locator('#reopen-explorer').click();assert(await page.locator('#code-browser').isVisible());
  await page.evaluate(()=>{window.explorerNodeBefore=document.querySelector('#tree .symbol');});
  await page.evaluate(id=>window.KnitMapBridge.openA(id),second.id);
  assert(await page.evaluate(()=>window.explorerNodeBefore.isConnected),'selection should reuse explorer DOM');
  assert.equal(await page.locator('#tree .symbol[aria-current="true"]').getAttribute('data-node-id'),second.id);
  await page.evaluate(id=>window.KnitMapBridge.openA(id),first.id);
  await page.locator('#search').fill(first.name);assert(await page.locator('#tree .symbol[aria-current="true"]').count()>0);
  await page.locator('#search').fill('no-matching-symbol-93842');assert((await page.locator('#tree').textContent()).includes('검색 결과가 없습니다.'));
  await page.locator('#search').fill('');
  if(await page.locator('#git-sidebar').isVisible()===false)await page.locator('#reopen-history').click();
  await page.locator('#history-tab').click();assert(await page.locator('#history').isVisible());
  await page.screenshot({path:path.join(output,'a-calls-git-dark.png')});
  await page.locator('#insights-tab').click();assert(await page.locator('#git-insights').isVisible());
  await page.locator('#cochange-tab').click();
  await page.locator('button[title="코드맵에서 보기"]').click();
  await until(id=>{const s=window.KnitCodeMap.inspect();return s.selected===id&&!s.flightRunning;},first.id);
  assert.equal((await inspect()).selected,first.id);assert.equal(JSON.stringify((await inspect()).positions),frozen);
  await page.locator('#mode-b').click();await page.waitForTimeout(250);
  const group=page.locator('#b-mode .b-group-title').first();
  if(await group.count()){await group.click();assert(!(await page.locator('#b-selection-title').textContent()).includes('선택하세요'));}
  await page.locator('[data-b-question="connected"]').click();assert((await page.locator('#b-question-answer').textContent()).trim().length>0);
  await page.screenshot({path:path.join(output,'b-structure-dark.png')});
  await page.locator('#b-view-style').selectOption('folders');await page.waitForTimeout(150);
  await page.screenshot({path:path.join(output,'b-folders-dark.png')});
  await page.evaluate(()=>{document.body.classList.remove('vscode-dark');document.body.classList.add('vscode-light');});
  await page.screenshot({path:path.join(output,'b-structure-light.png')});
  await page.locator('#mode-a').click();await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(248, 250, 252)','light theme must resolve VS Code tokens on the body');
  await page.screenshot({path:path.join(output,'a-calls-light.png')});
  await page.setViewportSize({width:800,height:720});await page.waitForTimeout(200);await page.screenshot({path:path.join(output,'a-compact-light.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const classes=data.nodes.filter(n=>n.type==='class');
  const nested=funcs.find(n=>classes.filter(c=>c.file===n.file&&c.lineno<n.lineno&&c.navigation_metadata?.end_lineno>=n.navigation_metadata?.end_lineno).length>1);
  if(nested){await page.evaluate(id=>window.KnitMapBridge.openA(id),nested.id);assert(await page.locator('#tree .symbol[aria-current="true"]').isVisible(),'nested classes must expand all ancestors of the selected function');}
  await page.locator('#mode-map').click();assert.equal(JSON.stringify((await inspect()).positions),frozen);
  if(liveChat){
   await page.setViewportSize({width:1500,height:1050});await page.locator('#mode-b').click();
   await page.locator('#b-chat-clear').click();
   await page.locator('#b-chat-input').fill('Flask에서 full_dispatch_request 함수의 요청 처리 흐름을 조건 분기와 함께 설명해줘.');
   await page.locator('#b-chat-send').click();
   const deadline=Date.now()+180000;while(Date.now()<deadline){if(await page.locator('.chat-answer').count())break;await page.waitForTimeout(250);}
   assert(await page.locator('.chat-answer').count()>0,await page.locator('#b-chat-messages').textContent());
   assert(await page.locator('.chat-source button').count()>0,'real local answer must include source navigation');
   await page.locator('.chat-source button').first().click();
   const openEnd=Date.now()+5000;while(!chatActions.length&&Date.now()<openEnd)await page.waitForTimeout(30);
   assert(chatActions.length>0,'source action must be validated by host');
   await page.locator('#b-chat-input').fill('그러면 예외가 발생했을 때는 어떻게 처리하나요?');await page.locator('#b-chat-send').click();
   const followupEnd=Date.now()+180000;while(Date.now()<followupEnd){if(await page.locator('.chat-answer').count()>=2)break;await page.waitForTimeout(250);}
   assert.equal(await page.locator('.chat-answer').count(),2);
   await page.locator('#b-chat').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'local-chat-light.png')});
   const navigate=page.locator('.chat-source button').filter({hasText:'A 모드'}).last();if(await navigate.count()){await navigate.click();await until(()=>!document.getElementById('layout').hidden);}
   liveChat.dispose();await page.locator('#mode-map').click();
  }
  assert(await page.evaluate(()=>window.previewMessages.some(m=>m.type==='viewReady')),'Code Map must request a host snapshot after loading');
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'status',state:'error',text:'검증용 분석 실패'}})));
  assert(await page.locator('#analysis-state').isVisible());assert.equal(await page.locator('#analysis-state').getAttribute('role'),'alert');
  assert(await page.locator('.cm-render-error').isVisible());assert.notEqual(await page.locator('#analysis-details').getAttribute('open'),null);
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'status',state:'loading',text:'호출 관계 계산 · 2/6단계 완료',progress:{step:2,total:6},startedAt:Date.now()-5000}})));
  assert.equal(await page.locator('.cm-render-error').isVisible(),false);
  assert(await page.locator('#analysis-progress').isVisible());
  assert.equal(await page.locator('#analysis-progress').getAttribute('aria-valuenow'),'2');
  assert.equal(await page.locator('#analysis-progress').getAttribute('aria-valuemax'),'6');
  assert((await page.locator('#analysis-progress').getAttribute('aria-valuetext')).includes('시간 비율은 아닙니다'));
  assert(await page.evaluate(()=>{
   const ids=[...document.querySelectorAll('.header-actions button')].map(b=>b.id);
   return ids.indexOf('mode-map')<ids.indexOf('mode-b')&&ids.indexOf('mode-b')<ids.indexOf('mode-a');
  }));
  const elapsed=async()=>Number((await page.locator('#analysis-state').textContent()).match(/(\d+)초 경과/)[1]);
  const initialElapsed=await elapsed();await page.waitForTimeout(1200);
  assert(await elapsed()>initialElapsed,'elapsed time must advance without a new stage event');
  assert.equal(await page.locator('#analysis-progress').getAttribute('aria-valuenow'),'2');
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'status',state:'complete',text:'분석 완료'}})));
  await page.waitForTimeout(1100);assert.equal(await page.locator('#analysis-state').textContent(),'분석 완료');
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'status',state:'loading',text:'재시작',startedAt:Date.now()}})));
  assert(await elapsed()<=1,'fresh analysis must reset elapsed time');
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'status',state:'error',text:'중단'}})));
  await page.waitForTimeout(1100);assert.equal(await page.locator('#analysis-state').textContent(),'중단');
  await page.evaluate(id=>{
   const copy=structuredClone(window.KnitMapBridge.getData());
   copy.nodes.find(n=>n.id===id).name+='__refreshed';
   window.dispatchEvent(new MessageEvent('message',{data:{type:'data',data:copy}}));
  },first.id);
  await page.setViewportSize({width:1500,height:960});
  await page.locator('#mode-a').click();
  if(!await page.locator('#search').isVisible())await page.locator('#toggle-explorer').click();
  await page.locator('#search').fill('__refreshed');
  assert((await page.locator('#tree').textContent()).includes('__refreshed'),'fresh analysis must invalidate lookup and explorer caches');
  assert.deepEqual(errors,[]);
  const result={payload,functions:before.nodes,edges:before.edges,visibleExplorerRows:before.rows,totalMs:Date.now()-start,
   localChat:process.env.KNITCODE_BROWSER_CHAT==='1',analysisStatusVisible:true,snapshotHandshake:true,workbenchNavigation:true,metricValuesPreserved:true,panelControls:true,structuredSummary:!!process.env.KNITCODE_SUMMARY_STATE,projectIntroduction:true,continuousFlight:true,rapidSelectionCancellation:true,stableCoordinates:true,semanticZoom:true,sourceNavigation:true,
   legacyModes:true,themeSwitch:true,reducedMotion:true,noHorizontalOverflow:true,errors};
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
 }finally{if(liveChat)await fs.writeFile(path.join(output,'browser-chat-events.json'),JSON.stringify(liveChatEvents,null,2)+'\n');liveChat?.dispose();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
