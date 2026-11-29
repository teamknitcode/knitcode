(function(global){
  const root=document.getElementById('b-chat');if(!root)return;
  const $=id=>document.getElementById(id),messages=$('b-chat-messages'),input=$('b-chat-input'),send=$('b-chat-send'),cancel=$('b-chat-cancel');
  let busy=false,pendingCard;
  function node(tag,text,parent,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;}
  function setBusy(value){busy=value;send.disabled=value;cancel.hidden=!value;input.setAttribute('aria-busy',String(value));}
  function notice(text){$('b-chat-notice').textContent=text;}
  function selection(){return global.KnitB?.getSelection?.()||{};}
  function submit(text){
    const question=(typeof text==='string'?text:input.value).trim();if(!question||busy)return;
    if(question.length>1500){notice('질문은 1,500자 이하로 입력하세요.');return;}
    const empty=messages.querySelector('.chat-empty');empty?.remove();
    node('p',question,messages,'chat-user');input.value='';notice('');setBusy(true);
    pendingCard=node('article',undefined,messages,'chat-assistant');node('p','프로젝트 근거를 준비하고 있습니다…',pendingCard,'chat-loading');
    api.postMessage({type:'chatAsk',question,selection:selection()});
    while(messages.children.length>24)messages.firstElementChild.remove();
    messages.scrollTop=messages.scrollHeight;
  }
  send.addEventListener('click',()=>submit());
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();submit();}});
  cancel.addEventListener('click',()=>api.postMessage({type:'chatCancel'}));
  $('b-chat-clear').addEventListener('click',()=>api.postMessage({type:'chatClear'}));
  $('b-chat-check').addEventListener('click',()=>{notice('로컬 서버 연결을 확인하고 있습니다…');api.postMessage({type:'chatCheck'});});
  global.KnitChat={suggest(question){
    if(busy){input.value=question;notice('현재 답변을 기다리거나 취소한 뒤 전송하세요.');return;}
    root.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});submit(question);
  }};
  window.addEventListener('message',({data})=>{
    if(data.type==='chatNavigate'){global.KnitBBridge?.openA(data.nodeId);return;}
    if(data.type==='chatConnection'){
      $('b-chat-connection').textContent=data.ok?`${data.model} · 로컬 연결됨`:'로컬 연결 필요';
      $('b-chat-connection').dataset.connected=String(!!data.ok);notice(data.ok?'':data.text);return;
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
    node('small',`${data.model||'로컬 모델'} · ${data.label||'프로젝트'}${Number.isFinite(data.seconds)?' · '+data.seconds+'초':''}`,pendingCard,'chat-meta');
    node('div',data.text,pendingCard,'chat-answer');
    if(data.sources?.length){
      const refs=node('div',undefined,pendingCard,'chat-sources');
      for(const source of data.sources){
        const ref=node('div',undefined,refs,'chat-source');
        const label=source.file?`${source.file}:${source.start||1}`:source.title;
        if(source.file){const b=node('button',label,ref);b.title=source.title+(source.truncated?' · 일부 발췌':'');b.addEventListener('click',()=>api.postMessage({type:'chatOpen',requestId:data.requestId,sourceId:source.id}));}
        else node('span',label,ref);
        if(source.nodeId){const b=node('button','A 모드 ↗',ref);b.addEventListener('click',()=>api.postMessage({type:'chatNavigate',requestId:data.requestId,sourceId:source.id}));}
      }
    }else node('small','인용 근거가 없는 모델 답변입니다. 코드와 대조해주세요.',pendingCard,'chat-muted');
    pendingCard=null;messages.scrollTop=messages.scrollHeight;
  });
  api.postMessage({type:'chatCheck'});
})(globalThis);
