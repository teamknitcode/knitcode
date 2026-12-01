/* Presentation helpers only: source IDs and analysis values are never rewritten. */
(function(global){
  const paths={
    refresh:'M20 7v5h-5 M4 17v-5h5 M6 8a7 7 0 0 1 12-2l2 6 M4 12l2 6a7 7 0 0 0 12-2',
    panel:'M4 4h16v16H4z M15 4v16', explorer:'M4 4h16v16H4z M9 4v16',
    file:'M6 3h8l4 4v14H6z M14 3v5h4', folder:'M3 6h7l2 2h9v12H3z',
    function:'M16 4h-3l-4 16H6 M7 9h9', method:'M7 5v14 M17 5v14 M7 12h10',
    class:'M8 4H4v16h4 M16 4h4v16h-4 M10 8l4 4-4 4', module:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
    map:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',
    search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0', focus:'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M12 9v6 M9 12h6',
    source:'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
    callers:'M4 5h5v5 M4 19h5v-5 M9 8l5 4-5 4 M14 12h7',
    callees:'M3 12h7 M10 12l5-5 M10 12l5 5 M15 3v5h5 M15 16v5h5',
    unresolved:'M9 8a3 3 0 0 1 6 0c0 3-3 2-3 5 M12 17v.1 M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
    dynamic:'M4 12h4l3-8 3 16 3-8h3', git:'M7 7v10 M7 7a2 2 0 1 0 0 .1 M7 17a2 2 0 1 0 0 .1 M17 5a2 2 0 1 0 0 .1 M17 7v2a5 5 0 0 1-5 5H7',
    ai:'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z'
  };
  // Code symbols get a coloured letter badge (F function · M method · C class · λ lambda); other icons stay line drawings.
  const KINDS={function:['F','함수'],method:['M','메서드 (클래스 안의 함수)'],class:['C','클래스'],lambda:['λ','람다 (이름 없는 함수)'],external:['↗','외부·내장 코드'],unknown:['?','확정 못 한 호출']};
  // Filled, coloured folder and file shapes for trees, so folders, files and code read differently at a glance.
  const FILLED={
    'folder-fill':[['M2 6.5A1.5 1.5 0 0 1 3.5 5H9l2 2h9.5A1.5 1.5 0 0 1 22 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18z','#f2c14e'],['M2 9h20v1.2H2z','#d9a730']],
    'file-fill':[['M6 2.5h8.5L19 7v13a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1-1.5z','#dbe5f3'],['M14.5 2.5V7H19z','#9fb2cc'],['M8 12h8v1.3H8zM8 15h8v1.3H8zM8 18h5v1.3H8z','#7a90ad']]
  };
  function icon(name){
    if(FILLED[name]){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:16,height:16,'aria-hidden':'true',class:'ui-icon ui-icon-filled'}))svg.setAttribute(k,v);
      for(const [d,fill] of FILLED[name]){const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);p.setAttribute('fill',fill);svg.append(p);}
      return svg;}
    if(KINDS[name]){const badge=document.createElement('span');badge.className='kc-kind';badge.dataset.kind=name;badge.textContent=KINDS[name][0];badge.title=KINDS[name][1];badge.setAttribute('aria-hidden','true');return badge;}
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:16,height:16,fill:'none',stroke:'currentColor','stroke-width':1.5,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'ui-icon'}))svg.setAttribute(k,v);
    const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',paths[name]||paths.file);svg.append(p);return svg;
  }
  function iconButton(button,name,label){button.replaceChildren(icon(name));button.title=label;button.setAttribute('aria-label',label);button.classList.add('icon-button');}
  function shortName(node){return node.type==='file'?node.file.split('/').pop():node.name.split('.').slice(node.type==='method'?-2:-1).join('.');}
  function metric(parent,label,value,type,title){
    const item=document.createElement('div');item.className='metric metric-'+type;item.title=title||label;
    const name=document.createElement('span');name.className='metric-label';name.append(icon(type));
    const text=document.createElement('span');text.textContent=label;name.append(text);
    const number=document.createElement('strong');number.textContent=value==null?'—':Number(value).toLocaleString();
    item.append(name,number);parent.append(item);return item;
  }
  // Full-screen waiting card until the first analysis result arrives; afterwards status stays in the bar.
  let loaded=false;
  function loadingCard(message){
    const card=document.getElementById('kc-loading');if(!card)return;
    if(loaded||message.state==='complete'){card.hidden=true;return;}
    const error=message.state==='error';card.hidden=false;card.dataset.state=error?'error':'loading';
    const python=/python|pythonPath/i.test(message.text||'')&&error;
    document.getElementById('kc-loading-title').textContent=error?(python?'Python 3.10 이상을 찾지 못했어요':'분석을 완료하지 못했어요'):'프로젝트를 읽고 있어요';
    document.getElementById('kc-loading-text').textContent=error?(python?'분석하려면 Python이 필요해요.\n설정의 knitcodeStatic.pythonPath에 Python 위치를 알려 주세요.':'아래 오류 내용을 확인한 뒤 다시 시도해 주세요.'):'';
    document.getElementById('kc-loading-text').hidden=!error;
    document.getElementById('kc-loading-detail').textContent=message.text||'';
    card.querySelector('.kc-loading-actions').hidden=!error;
  }
  document.getElementById('kc-loading-retry')?.addEventListener('click',()=>{loadingCard({state:'loading',text:'다시 분석하는 중…'});document.getElementById('refresh')?.click();});
  function project(data){
    loaded=true;const card=document.getElementById('kc-loading');if(card)card.hidden=true;
    const title=document.getElementById('header-project');if(title){title.textContent=data.project?.name||'Python project';title.title=title.textContent;}
    const strip=document.getElementById('project-metrics');if(!strip)return;strip.replaceChildren();
    const counts=data.status_summary?.statuses||{};
    metric(strip,'Python 파일',data.summary.files,'file','분석에 포함된 Python 파일 수');
    metric(strip,'내부 호출',counts.RESOLVED_INTERNAL||0,'callers','RESOLVED_INTERNAL 호출 지점 수');
    metric(strip,'외부·내장',counts.KNOWN_NON_INTERNAL||0,'callees','KNOWN_NON_INTERNAL 호출 지점 수');
    metric(strip,'미확정',counts.UNKNOWN||0,'unresolved','UNKNOWN 호출 지점 수. 내부 호출 누락을 의미하지 않습니다.');
  }
  let elapsedTimer, elapsedStart, elapsedMessage;
  function updateElapsed(){
    if(!elapsedMessage)return;
    const text=`${elapsedMessage.text||'분석 중…'} · ${Math.max(0,Math.floor((Date.now()-elapsedStart)/1000))}초 경과`;
    const state=document.getElementById('analysis-state');
    if(state){state.textContent=text;state.title=text;}
    const detail=document.getElementById('kc-loading-detail');if(detail)detail.textContent=text;
    const loading=document.querySelector('.metrics-loading');if(loading)loading.textContent=text;
  }
  global.addEventListener('pagehide',()=>clearInterval(elapsedTimer));
  function analysisStatus(message){
    clearInterval(elapsedTimer);elapsedTimer=undefined;
    const running=message.state==='loading';
    if(running){
      elapsedStart=Number.isFinite(message.startedAt)?message.startedAt:(elapsedMessage?elapsedStart:Date.now());
      elapsedMessage=message;
    }else elapsedMessage=undefined;
    const state=document.getElementById('analysis-state');if(!state)return;
    loadingCard(message);
    for(const meter of document.querySelectorAll('.kc-analysis-progress')){
      meter.hidden=message.state!=='loading';
      if(message.progress){meter.setAttribute('aria-valuemax',message.progress.total);meter.setAttribute('aria-valuenow',message.progress.step);
        meter.setAttribute('aria-valuetext',`${message.progress.step}/${message.progress.total}단계 완료. 단계 수 기준이며 시간 비율은 아닙니다.`);
      }else meter.removeAttribute('aria-valuenow');
    }
    state.textContent=message.text||'';state.dataset.state=message.state||'loading';state.title=message.text||'';
    state.setAttribute('role',message.state==='error'?'alert':'status');
    if(message.state==='error'){const details=document.getElementById('analysis-details');if(details)details.open=true;}
    const loading=document.querySelector('.metrics-loading');if(loading)loading.textContent=message.state==='error'?'분석을 완료하지 못했습니다.':message.text;
    if(running){updateElapsed();elapsedTimer=setInterval(updateElapsed,1000);}
  }
  function observation(id,record){
    const strip=document.getElementById('symbol-metrics');if(strip?.dataset.nodeId!==id)return;
    const target=strip.querySelector('.metric-dynamic');if(!target)return;
    target.querySelector('strong').textContent=record?record.profileCalls.toLocaleString():'—';
    target.title=record?`동일 소스로 검증된 프로파일 호출 이벤트 · ${record.complete?'완료 기록':'부분 기록'} · 정적 호출 지점 수와 다른 단위`:'검증된 실행 관측값이 없습니다. 0회와 구분됩니다.';
    target.dataset.observed=String(!!record);
  }
  global.KnitUI={icon,iconButton,shortName,metric,project,observation,analysisStatus};
  for(const [id,name,label] of [['refresh','refresh','프로젝트 재분석'],['toggle-history','panel','Git 패널 열기'],['collapse-history','panel','Git 패널 접기'],['toggle-explorer','explorer','탐색기 접기']]){
    const b=document.getElementById(id);if(b)iconButton(b,name,label);
  }
})(globalThis);
