'use strict';
const {buildChatContext,checkSnapshot}=require('./chat-context');
function createChatController({vscode,root,getData,isBusy,gateway,adapter,post,openSource},deps={}){
  const build=deps.build||buildChatContext,check=deps.check||checkSnapshot;
  let pending=null,epoch=0,disposed=false,connectionAttempt=0;const history=[],records=new Map();
  const send=m=>{if(!disposed)post(m);};
  function reset(){epoch++;pending?.abort();pending=null;history.length=0;records.clear();send({type:'chatReset'});}
  async function handle(message){
    if(disposed||!vscode.workspace.isTrusted)return;
    if(message.type==='chatClear'){reset();return;}
    if(message.type==='chatCancel'){epoch++;pending?.abort();pending=null;send({type:'chatState',state:'cancelled',text:'질문을 취소했습니다.'});return;}
    if(message.type==='chatCheck'||message.type==='chatLogin'||message.type==='chatSwitchAccount'){
      const attempt=++connectionAttempt;
      try{
        let login;
        if(message.type!=='chatCheck') login=await adapter.login?.(message.type==='chatSwitchAccount');
        if(login?.needsCheck){
          if(!disposed)send({type:'chatConnection',ok:false,canSwitch:true,text:'Copilot 계정을 선택한 뒤 연결 확인을 누르세요.'});
          return;
        }
        if(disposed||attempt!==connectionAttempt)return;
        const status=await adapter.status();
        if(attempt===connectionAttempt)send({type:'chatConnection',ok:true,...status});
      }catch(error){if(attempt===connectionAttempt)send({type:'chatConnection',ok:false,text:error.message});}return;
    }
    if(message.type==='chatOpen'||message.type==='chatNavigate'){
      const record=records.get(message.requestId),source=record?.bundle.sources.find(s=>s.id===message.sourceId);
      if(!source)return;
      try{
        await check(root,record.bundle);
        if(message.type==='chatNavigate'&&source.nodeId&&getData()?.nodes.some(n=>n.id===source.nodeId))send({type:'chatNavigate',nodeId:source.nodeId});
        else if(source.file)await openSource(source.file,source.start||1,source.end||source.start||1);
      }catch(error){send({type:'chatNotice',text:error.message});}return;
    }
    if(message.type!=='chatAsk')return;
    if(pending){send({type:'chatNotice',text:'현재 질문의 답변을 기다리거나 취소해주세요.'});return;}
    const question=typeof message.question==='string'?message.question.trim():'';
    if(!question||question.length>1500){send({type:'chatNotice',text:'질문은 1~1,500자로 입력하세요.'});return;}
    if(isBusy()||!getData()){send({type:'chatNotice',text:'프로젝트 분석을 완료한 뒤 질문해주세요.'});return;}
    const attempt=++epoch,controller=new AbortController(),data=getData();pending=controller;
    send({type:'chatState',state:'loading',question,text:'관련 코드와 호출 근거를 읽고 있습니다…'});
    try{
      const bundle=await build(root,data,question,message.selection||{},history);
      if(disposed||attempt!==epoch)return;
      await check(root,bundle);if(disposed||attempt!==epoch)return;
      const messages=[...history.slice(-4),{role:'user',content:question}];
      send({type:'chatState',state:'loading',text:(adapter.name||'모델')+' 답변을 기다리고 있습니다…',label:bundle.label});
      const answer=await gateway.chat({messages,sources:bundle.sources,options:message.options,signal:controller.signal});
      if(disposed||attempt!==epoch||getData()!==data)return;
      await check(root,bundle);if(disposed||attempt!==epoch)return;
      const requestId='chat-'+attempt;records.set(requestId,{bundle});while(records.size>12)records.delete(records.keys().next().value);
      history.push({role:'user',content:question},{role:'assistant',content:answer.text.slice(0,1500)});while(history.length>6)history.splice(0,2);
      const sources=bundle.sources.filter(s=>answer.sourceIds.includes(s.id)).map(({id,title,file,start,end,nodeId,kind,truncated})=>({id,title,file,start,end,nodeId,kind,truncated}));
      send({type:'chatState',state:'complete',requestId,text:answer.text,model:answer.model,effort:answer.effort,seconds:answer.seconds,label:bundle.label,sources});
    }catch(error){if(!disposed&&attempt===epoch)send({type:'chatState',state:'error',text:error.message});}
    finally{if(pending===controller)pending=null;}
  }
  function accountChanged(){
    connectionAttempt++;reset();send({type:'chatAccountChanged'});
  }
  return {handle,reset,accountChanged,dispose(){disposed=true;reset();}};
}
module.exports={createChatController};
