(function(global){
  const root=document.getElementById('b-chat');if(!root)return;
  const $=id=>document.getElementById(id),messages=$('b-chat-messages'),input=$('b-chat-input'),send=$('b-chat-send'),cancel=$('b-chat-cancel');
  const buttons=[...root.querySelectorAll('.chat-providers button')],login=$('b-chat-login'),connection=$('b-chat-connection');
  const switchAccount=$('b-chat-switch'),options=$('b-chat-options'),model=$('b-chat-model'),effort=$('b-chat-effort');
  const preferences=new Map();
  let models=[];
  const providers={
    local:{name:'Ollama',scope:'질문과 관련 소스 일부를 이 컴퓨터의 Ollama에 전달합니다.'},
    codex:{name:'ChatGPT (Codex)',login:'ChatGPT 로그인',scope:'질문을 보내면 관련 코드 발췌, 프로젝트 분석 근거와 이 대화의 최근 메시지를 OpenAI에 전달합니다.'},
    claude:{name:'Claude Code',login:'Claude 로그인',scope:'질문을 보내면 관련 코드 발췌, 프로젝트 분석 근거와 이 대화의 최근 메시지를 Claude Code를 통해 Anthropic에 전달합니다.'}
  };
  const saved=new Map(),emptyText=messages.querySelector('.chat-empty').textContent;
  let provider='local',connected=false,busy=false,pendingCard;
  const post=message=>api.postMessage({...message,provider});
  function updateEfforts(){
    const current=models.find(item=>item.id===model.value);
    const levels=current?.efforts||[];
    const label=current?.defaultEffort?'기본 ('+current.defaultEffort+')':'기본';
    effort.replaceChildren(new Option(levels.length?label:(!current?'모델 선택 후 설정':'모델 기본값'), ''));
    for(const level of levels)effort.add(new Option(level,level));
    const previous=preferences.get(provider)?.efforts.get(model.value);
    effort.value=levels.includes(previous)?previous:'';
    effort.disabled=!connected||busy||!levels.length;
  }
  function updateModels(items,defaultId){
    models=items||[];model.replaceChildren(new Option('자동 (기본 모델)',''));
    for(const item of models)model.add(new Option(item.name,item.id));
    const selected=preferences.get(provider)?.id??defaultId;
    model.value=models.some(item=>item.id===selected)?selected:'';
    updateEfforts();
  }
  function saveOptions(){
    const record=preferences.get(provider)||{efforts:new Map()};
    record.id=model.value;preferences.set(provider,record);return record;
  }
  model.addEventListener('change',()=>{saveOptions();updateEfforts();});
  effort.addEventListener('change',()=>saveOptions().efforts.set(model.value,effort.value));
  function node(tag,text,parent,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;}
  function setBusy(value){
    busy=value;send.disabled=value||!connected;cancel.hidden=!value;
    input.setAttribute('aria-busy',String(value));for(const button of buttons)button.disabled=value;
    model.disabled=value||!connected||!models.length;
    effort.disabled=value||!connected||!models.find(item=>item.id===model.value)?.efforts.length;
    switchAccount.disabled=value;login.disabled=value;
  }
  function notice(text){$('b-chat-notice').textContent=text;}
  function selection(){return global.KnitB?.getSelection?.()||{};}
  function check(){
    connected=false;setBusy(busy);
    connection.textContent=provider==='local'?'Ollama와 로컬 모델 준비 중…':providers[provider].name+' 연결 확인 중…';connection.dataset.connected='false';
    post({type:'chatCheck'});
  }
  for(const button of buttons)button.addEventListener('click',()=>{
    const next=button.dataset.provider;if(next===provider||busy)return;
    saved.set(provider,{nodes:[...messages.children],draft:input.value});
    provider=next;connected=false;pendingCard=null;
    const previous=saved.get(next);saved.delete(next);
    messages.replaceChildren(...(previous?.nodes||[]));if(!messages.childElementCount)node('p',emptyText,messages,'chat-empty');
    input.value=previous?.draft||'';messages.scrollTop=messages.scrollHeight;
    for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
    $('b-chat-scope').textContent=providers[next].scope;
    login.hidden=next==='local';login.textContent=providers[next].login||'로그인';
    switchAccount.hidden=true;options.hidden=next==='local';updateModels([]);
    notice('');setBusy(false);check();
  });
  function submit(text){
    const question=(typeof text==='string'?text:input.value).trim();if(!question||busy)return;
    if(!connected){input.value=question;notice(provider==='local'?'로컬 모델 준비가 끝난 뒤 전송하세요.':'로그인하고 연결을 확인한 뒤 전송하세요.');return;}
    if(question.length>1500){notice('질문은 1,500자 이하로 입력하세요.');return;}
    const empty=messages.querySelector('.chat-empty');empty?.remove();
    node('p',question,messages,'chat-user');input.value='';notice('');setBusy(true);
    pendingCard=node('article',undefined,messages,'chat-assistant');node('p','프로젝트 근거를 준비하고 있습니다…',pendingCard,'chat-loading');
    post({type:'chatAsk',question,selection:selection(),...(provider==='local'?{}:{options:{modelId:model.value,effort:effort.value}})});
    while(messages.children.length>24)messages.firstElementChild.remove();
    messages.scrollTop=messages.scrollHeight;
  }
  send.addEventListener('click',()=>submit());
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();submit();}});
  cancel.addEventListener('click',()=>post({type:'chatCancel'}));
  $('b-chat-clear').addEventListener('click',()=>post({type:'chatClear'}));
  $('b-chat-check').addEventListener('click',check);
  login.addEventListener('click',()=>{
    notice('열린 로그인 화면에서 계정을 연결하세요. 완료되면 연결 상태를 확인합니다.');post({type:'chatLogin'});
  });
  switchAccount.addEventListener('click',()=>{
    connected=false;setBusy(false);switchAccount.disabled=true;
    notice(provider==='claude'?'열린 Claude Code 로그인 화면에서 사용할 Claude 계정을 선택하세요.':'열린 로그인 화면에서 사용할 ChatGPT 계정을 선택하세요.');
    post({type:'chatSwitchAccount'});
  });
  global.KnitChat={suggest(question){
    if(busy){input.value=question;notice('현재 답변을 기다리거나 취소한 뒤 전송하세요.');return;}
    root.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});submit(question);
  }};
  window.addEventListener('message',({data})=>{
    if(data.type==='chatAccountChanged'){
      preferences.delete(data.provider);saved.delete(data.provider);
      if(provider===data.provider){
        input.value='';connected=false;updateModels([]);setBusy(false);
        connection.dataset.connected='false';connection.textContent='계정 연결 확인이 필요합니다.';
        check();
      }
      return;
    }
    if((data.provider||'local')!==provider){
      if(data.type==='chatReset')saved.delete(data.provider||'local');
      return;
    }
    if(data.type==='chatNavigate'){global.KnitBBridge?.openA(data.nodeId);return;}
    if(data.type==='chatConnection'){
      connected=!!data.ok;
      connection.textContent=connected?`${data.accountLabel||data.model} · 연결됨`:(data.text||'연결이 필요합니다.');
      connection.dataset.connected=String(connected);login.hidden=provider==='local'||connected;
      switchAccount.hidden=provider==='local'||!connected;
      updateModels(data.models,data.defaultId);setBusy(busy);notice(data.ok?(data.optionsNotice||''):(data.text||'연결을 확인해주세요.'));return;
    }
    if(data.type==='chatReset'){
      messages.replaceChildren();node('p','프로젝트나 선택한 영역에 대해 질문해보세요. 답변에 사용한 파일과 함수 근거를 함께 표시합니다.',messages,'chat-empty');pendingCard=null;setBusy(false);notice('');return;
    }
    if(data.type==='chatNotice'){notice(data.text);if(busy){pendingCard?.replaceChildren();node('p',data.text,pendingCard||messages,'chat-error');setBusy(false);}return;}
    if(data.type!=='chatState')return;
    if(!pendingCard)pendingCard=node('article',undefined,messages,'chat-assistant');
    pendingCard.replaceChildren();
    if(data.state==='loading'){setBusy(true);node('p',data.text,pendingCard,'chat-loading');return;}
    setBusy(false);
    if(data.state!=='complete'){node('p',data.text,pendingCard,data.state==='error'?'chat-error':'chat-muted');pendingCard=null;return;}
    node('small',`${data.model||providers[provider].name}${data.effort?' · '+data.effort:''} · ${data.label||'프로젝트'}${Number.isFinite(data.seconds)?' · '+data.seconds+'초':''}`,pendingCard,'chat-meta');
    node('div',data.text,pendingCard,'chat-answer');
    if(data.sources?.length){
      const refs=node('div',undefined,pendingCard,'chat-sources');
      for(const source of data.sources){
        const ref=node('div',undefined,refs,'chat-source');
        const label=source.file?`${source.file}:${source.start||1}`:source.title;
        if(source.file){const b=node('button',label,ref);b.title=source.title+(source.truncated?' · 일부 발췌':'');b.addEventListener('click',()=>post({type:'chatOpen',requestId:data.requestId,sourceId:source.id}));}
        else node('span',label,ref);
        if(source.nodeId){const b=node('button','정밀 분석 ↗',ref);b.addEventListener('click',()=>post({type:'chatNavigate',requestId:data.requestId,sourceId:source.id}));}
      }
    }else node('small','인용 근거가 없는 모델 답변입니다. 코드와 대조해주세요.',pendingCard,'chat-muted');
    pendingCard=null;messages.scrollTop=messages.scrollHeight;
  });
  setBusy(false);check();
})(globalThis);
