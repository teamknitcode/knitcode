'use strict';
const {readSource,hash,checkSnapshot}=require('./source');
async function buildChatContext(root,data,question,selection={},history=[]){
  const sources=[],snapshots={};let remaining=9500;
  const nodes=new Map(data.nodes.map(n=>[n.id,n]));
  const selected=nodes.get(selection.nodeId)||data.nodes.find(n=>n.type==='file'&&n.file===selection.file);
  function add(kind,title,text,extra={}){
    const clipped=String(text).slice(0,Math.min(remaining,3000));if(!clipped.trim()||remaining<120)return;
    const id='E'+hash(kind+title+clipped).slice(0,10);sources.push({id,kind,title,text:clipped,truncated:clipped.length<String(text).length,...extra});remaining-=clipped.length;
  }
  add('project','프로젝트 분석 개요',JSON.stringify({project:data.project,summary:data.summary,status_summary:data.status_summary,scope:'저장된 소스의 정적 분석. 실행 순서와 실제 실행 여부는 확정하지 않는다.'}));
  const doc=data.project?.source;
  if(typeof doc==='string'){
    try{const text=await readSource(root,doc);snapshots[doc]=hash(text);add('readme',doc,text.slice(0,1800),{file:doc,start:1,end:Math.min(text.split('\n').length,80)});}catch{ /* README is optional. */ }
  }
  if(/변경|커밋|수정|git/i.test(question))add('git','Git 변경 관찰 자료',JSON.stringify({available:data.history?.available,days:data.history?.days,limit:data.history?.limit,scope:'저장된 Git 관찰 범위의 파일 변경 수. 호출 관계나 인과관계가 아님.',files:Object.entries(data.history?.changes||{}).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([file,count])=>({file,count}))}));
  const group=(data.architecture_hierarchy?.groups||[]).find(g=>g.id===selection.groupId);
  if(group)add('group',group.name,JSON.stringify({name:group.name,description:group.description,layer:group.layer,examples:group.examples?.slice(0,5)}));
  const knownFiles=new Set(data.nodes.filter(n=>n.type==='file').map(n=>n.file));
  const folderFiles=Array.isArray(selection.files)?[...new Set(selection.files.filter(f=>typeof f==='string'&&knownFiles.has(f)))].slice(0,12):[];
  let folderLabel='';
  if(!group&&folderFiles.length){
    let parts=folderFiles[0].split('/').slice(0,-1);while(parts.length&&!folderFiles.every(f=>f.startsWith(parts.join('/')+'/')))parts.pop();
    folderLabel=parts.join('/')||'선택한 파일';
    add('group',folderLabel,JSON.stringify({scope:'선택 영역에서 전달한 기존 분석 파일의 일부. 파일명만으로 기능을 확정하지 않는다.',files:folderFiles}));
  }

  const query=[question,...history.filter(m=>m.role==='user').slice(-2).map(m=>m.content)].join(' ').toLowerCase();
  const eligible=data.nodes.filter(n=>['function','method','class'].includes(n.type));
  const terms=[...new Set(query.match(/[a-z_][a-z0-9_]{2,}|[가-힣]{2,}/g)||[])].slice(0,30).filter(term=>eligible.filter(n=>`${n.name} ${n.file}`.toLowerCase().includes(term)).length<=Math.max(2,eligible.length*.45));
  const score=n=>terms.reduce((s,t)=>s+(n.name.toLowerCase().includes(t)?8:0)+(n.file.toLowerCase().includes(t)?3:0),0);
  const calls=(data.edges||[]).filter(e=>['calls','calls_override','calls_implicit','instantiates'].includes(e.type));
  const picked=[];const take=n=>{if(n&&!picked.some(p=>p.id===n.id)&&picked.length<5)picked.push(n);};
  if(selected&&['function','method','class'].includes(selected.type))take(selected);
  const ranked=eligible.filter(n=>score(n)>0).sort((a,b)=>score(b)-score(a)||(b.callers||0)-(a.callers||0));
  for(const n of ranked.filter(n=>score(n)>=score(ranked[0])*.75).slice(0,3))take(n);
  if(!ranked.length&&!selected){
    const groups=(data.architecture_hierarchy?.groups||[]).filter(g=>selection.includeTests===true||!g.test),allowed=new Set(groups.map(g=>g.id));
    const edges=(data.architecture_hierarchy?.edges||[]).filter(e=>allowed.has(e.source_group)&&allowed.has(e.target_group));
    const summaries=groups.map(g=>({name:g.name,symbols:g.symbol_count,files:g.files?.length||0,incoming:edges.filter(e=>e.target_group===g.id).reduce((sum,e)=>sum+e.count,0),outgoing:edges.filter(e=>e.source_group===g.id).reduce((sum,e)=>sum+e.count,0)})).sort((a,b)=>(b.incoming+b.outgoing)-(a.incoming+a.outgoing)).slice(0,10);
    add('architecture','연결이 많은 기능 영역과 진입 후보',JSON.stringify({scope:'기능 분류 후보. 정적 그룹 간 호출 후보 수 순 상위 10개. 실제 실행 횟수가 아님.',groups:summaries,entries:(data.entry_points||[]).slice(0,4).map(e=>({name:nodes.get(e.id)?.name,file:nodes.get(e.id)?.file,kind:e.kind}))}));
  }

  if(!group&&!ranked.length&&folderFiles.length)for(const n of eligible.filter(n=>folderFiles.includes(n.file)).sort((a,b)=>(b.callers||0)-(a.callers||0)).slice(0,2))take(n);
  if(group&&!ranked.length)for(const id of (group.function_ids||[]).slice(0,2))take(nodes.get(id));
  if(selected?.type==='file')for(const n of data.nodes.filter(n=>n.file===selected.file&&['function','method','class'].includes(n.type)).slice(0,2))take(n);
  const anchor=selected||ranked[0],exceptionQuestion=/예외|오류/.test(question);
  if(anchor){const neighbors=calls.filter(e=>e.source===anchor.id||e.target===anchor.id).map(e=>nodes.get(e.source===anchor.id?e.target:e.source)).filter(Boolean);
    if(exceptionQuestion)neighbors.sort((a,b)=>Number(/exception|error/i.test(b.name))-Number(/exception|error/i.test(a.name)));
    for(const n of neighbors.slice(0,3))take(n);
  }
  if(!picked.length){
    const entries=data.entry_points||[];for(const e of entries.slice(0,2))take(nodes.get(e.id));
    if(!picked.length)for(const n of data.nodes.filter(n=>['function','method'].includes(n.type)).sort((a,b)=>(b.callers||0)-(a.callers||0)).slice(0,2))take(n);
  }
  const ids=new Set(picked.map(n=>n.id));
  add('graph','선택 범위의 정적 호출 후보',JSON.stringify(calls.filter(e=>ids.has(e.source)||ids.has(e.target)).slice(0,28).map(e=>({caller:nodes.get(e.source)?.name,callee:nodes.get(e.target)?.name,type:e.type,certainty:e.evidence?.certainty,line:e.lineno}))));
  for(const n of picked){
    if(remaining<200)break;
    const text=await readSource(root,n.file),digest=hash(text);
    if(data.source_hashes?.[n.file]!==digest)throw new Error('분석 이후 소스가 변경됐습니다. 저장하고 재분석한 뒤 질문하세요.');
    snapshots[n.file]=digest;
    const lines=text.split('\n'),start=n.lineno||1,end=Math.min(n.navigation_metadata?.end_lineno||start+40,start+75,lines.length);
    add('code',n.name,`${n.file}:${start}–${end}\n${lines.slice(start-1,end).join('\n')}`,{nodeId:n.id,file:n.file,start,end});
  }
  return {sources,snapshots,label:selected?.name||group?.name||folderLabel||data.project?.name||'프로젝트 전체',fingerprint:hash(JSON.stringify(sources))};
}
module.exports={buildChatContext,checkSnapshot};
