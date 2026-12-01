(function(global){
  const states=new Map();let current,container,send,installation;
  function node(tag,text,parent,action){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;parent.append(n);if(action)n.addEventListener('click',action);return n;}
  function showSummary(box, state, id, post) {
    for (const item of state.result.summaries) {
      const card=node('section', undefined, box);
      card.className='function-summary';
      const source=state.sources.find(s=>s.id===item.source);
      const fullName=source?.name||item.name||'선택 함수';const heading=node('h4',fullName.split('.').slice(-2).join('.'),card);heading.title=fullName;
      const fields=node('dl',undefined,card);fields.className='summary-fields';
      function field(label){node('dt',label,fields);return node('dd',undefined,fields);}
      const role=field('역할 · 모델 요약');
      const full=(item.korean || item.english || '').replace(/\s+/g,' ').trim();
      const first=full.split(/(?<=[.!?。])\s+/)[0];
      node('p',item.codeLike || item.outputTruncated ? '완성된 자연어 요약을 확인할 수 없습니다.' :
        first.length>220 ? first.slice(0,219)+'…' : first || '생성된 요약이 없습니다.',role)
        .setAttribute('lang',item.codeLike || item.outputTruncated || item.korean?'ko':'en');
      if(source?.facts?.actions?.length){
        const actions=node('ul',undefined,field('주요 동작 · 정적 근거'));
        for(const action of source.facts.actions)node('li',`${action.detail} · ${action.line}행`,actions);
      }
      if(source?.facts?.signature){
        const declaration=field('입력·반환 선언');
        node('code',source.facts.signature,declaration);
      }
      const details=node('details',undefined,card);details.className='summary-raw';
      node('summary','생성 설명 원문',details);
      if(item.korean)node('p',item.korean,details).setAttribute('lang','ko');
      if(item.english)node('p',item.english,details).setAttribute('lang','en');
      if (item.codeLike) node('small', '모델이 코드 형태로 응답했습니다.', card);
      if (item.truncated) node('small', '긴 함수의 앞부분만 요약했습니다.', card);
      if (item.outputTruncated) node('small', '출력 한도에 도달한 미완성 문장입니다.', card);
      if (source) node('button', '근거 코드 보기', card,
        ()=>post({type:'roleLocalOpen',id,token:state.token,source:source.id}));
    }
  }
  function renderRuntime(state,id){
    const section=document.getElementById?.('dynamic-analysis');if(!section)return;
    section.replaceChildren();const heading=node('div',undefined,section);heading.className='runtime-heading';if(global.KnitUI)heading.append(global.KnitUI.icon('dynamic'));node('h3','실행 관측',heading);
    const observation=state.runtimeObservation;
    global.KnitUI?.observation(id,observation);
    if(observation){
      const value=node('p',`${observation.profileCalls.toLocaleString()}회 호출 이벤트 · ${observation.complete?'완료 기록':'부분 기록'}`,heading);value.className='runtime-content runtime-observed';
    }else node('p',state.runtime==='연결된 실행 기록이 없습니다.'?'실행 기록 없음':state.runtime?'검증된 호출 횟수 없음':'실행 기록 확인 전',heading).className='runtime-content';
    if(state.runtime){const details=node('details',undefined,section);node('summary','실행 근거와 관측 범위',details);node('p',state.runtime,details);}
  }
  function render(box,id,post){
    current=id;container=box;send=post;box.replaceChildren();box.className='role-explanation local-explanation';
    const state=states.get(id)||{};
    renderRuntime(state,id);
    const heading=node('div',undefined,box);heading.className='ai-section-heading';if(global.KnitUI)heading.append(global.KnitUI.icon('ai'));
    node('h3','AI 코드 해설',heading);node('small',state.providerName?`${state.providerName} ${state.model}`:'함수 본문 요약',heading);
    if(state.state==='complete') showSummary(box,state,id,post);
    else if(state.state==='preview')node('p','선택한 함수 본문으로 역할 요약을 생성합니다.',box);
    const actions=node('div',undefined,box);actions.className='explanation-actions';
    const prepare=force=>{states.set(id,{state:'loading',text:'함수 본문 준비 중…'});render(box,id,post);post({type:'roleLocalPrepare',id,force});};
    if(!state.state){
      node('p','분석 근거를 준비하고 있습니다.',box).className='ai-loading';
      return;
    }
    if(state.state!=='loading'){
      if(state.state==='error')node('button','분석 근거 다시 읽기',actions,()=>prepare(false));
      if(state.state==='complete')node('button','새 요약 준비',actions,()=>prepare(true));
      if (installation && installation.setupAvailable !== false && (!installation.codeReady || !installation.koReady)) {
        if (installation.installing) node('small','모델 설치 중…',actions);
        else if (!installation.codeReady) {
          const panel=node('div',undefined,actions);panel.className='ai-install-panel';
          const title=node('div',undefined,panel);title.className='ai-install-title';
          if(global.KnitUI)title.append(global.KnitUI.icon('ai'));
          node('strong','로컬 모델 설치 필요',title);
          node('p','선택한 함수의 역할을 로컬 모델로 요약합니다.',panel);
          node('button','요약·번역 모델 설치',panel,()=>post({type:'roleLocalSetup'}));
        } else node('button','한국어 번역 모델 추가',actions,()=>post({type:'roleLocalSetup'}));
      }
    } else node('button','로컬 요청 취소',actions,()=>post({type:'roleLocalCancel',id}));
    if(state.text){const status=node('p',state.text,box);status.setAttribute('role','status');if(state.state==='loading')status.className='ai-loading';}
    if(state.structure){
      node('p',`${state.providerName || 'CodeT5'} ${state.model} · 함수 ${state.sources.length}개`,box).className='role-meta';
      const structure=node('details',undefined,box);
      node('summary','정적 분석에서 확인한 위치와 연결',structure);
      const facts=node('ul',undefined,structure);
      for(const line of state.structure)node('li',line,facts);

    }
    if(state.state==='preview'){
      const details=node('details',undefined,box);node('summary','모델이 읽을 함수 본문 확인',details);
      for(const source of state.sources){node('strong',`${source.name} · ${source.file}:${source.start}–${source.end}`,details);node('pre',source.text,details);}
      if(state.inputNotice)node('p',state.inputNotice,details);
      if(state.sources.length && installation?.codeReady !== false)node('button','함수 요약 생성',box,()=>{
        states.set(id,{...state,state:'loading',text:'함수 요약을 생성하는 중…'});render(box,id,post);post({type:'roleLocalGenerate',id,token:state.token});
      }).className='summary-generate';
      else if(!state.sources.length) node('p','이 선택에는 요약 가능한 함수가 없습니다. 함수를 직접 선택하세요.',box);
    }
    if(state.state==='complete') node('small',state.cached ? `이전에 생성한 요약 · ${state.result.deviceName || state.providerName || '모델'}` :
      `${state.result.deviceName || state.providerName || '모델'}${state.result.reused===true?' · 모델 재사용':''}${Number.isFinite(state.result.seconds)?` · ${state.result.seconds}초`:''}`,box);
    if(state.notices){const details=node('details',undefined,box);node('summary','요약 범위와 한계',details);for(const line of state.notices)node('p',line,details);}

  }
  global.KnitCodeLocalView={render,applyObservation(id){renderRuntime(states.get(id)||{},id);},setInstallation(next){
    installation=next;
    if(current && container)render(container,current,send);
  },hasState(id){return states.has(id);},detach(){current=null;container=null;send=null;},clear(){states.clear();this.detach();},receive(message){
    if(message.type!=='localState')return false;
    const previous=states.get(message.id);
    const next=previous?.structure && ['loading','error'].includes(message.state) ? {...previous,...message} : message;
    states.delete(message.id);states.set(message.id,next);while(states.size>20)states.delete(states.keys().next().value);
    if(message.id===current && container)render(container,current,send);return true;
  }};
})(globalThis);
