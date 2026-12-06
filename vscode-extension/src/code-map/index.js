import Sigma from 'sigma';
import {MultiDirectedGraph} from 'graphology';
import FA2Layout from 'graphology-layout-forceatlas2/worker';
import {buildModel, focusSets, flattenExplorer, zoomLevel, easeCamera, cameraDuration, gpuColor, hash, PALETTE} from './model.mjs';

const $ = id => document.getElementById(id);
const ROW = 46;
function element(tag, cls, text, parent) {
  const n = document.createElement(tag); if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text; if (parent) parent.append(n); return n;
}
function button(label, title, parent, action, cls='cm-button') {
  const b = element('button',cls,label,parent); b.type='button';b.title=title;b.setAttribute('aria-label',title);b.addEventListener('click',action);return b;
}
class CodeMap {
  constructor(container) {
    this.container=container;this.collapsed=new Set();this.rows=[];this.selected=null;this.hovered=null;this.focus=true;
    this.flight=0;this.layout=null;this.visible=false;this.payload=null;this.generation=0;this.rowFrame=0;
    this.buildShell();
    this.resizeObserver=new ResizeObserver(() => { if(this.visible){this.sigma?.resize();this.renderRows();this.updateIntroControls();} });
    this.resizeObserver.observe(this.container);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.freeze();});
    window.addEventListener('pagehide',()=>this.dispose());
  }
  buildShell() {
    const shell=element('div','cm-shell',undefined,this.container);
    const explorer=element('aside','cm-explorer',undefined,shell);explorer.setAttribute('aria-label','Function Explorer');
    const eyebrow=element('div','cm-eyebrow','YOUR CODEBASE, CONNECTED',explorer);
    const heading=element('div','cm-explorer-heading',undefined,explorer);
    element('h2','','Functions',heading);this.explorerCount=element('span','cm-count','0',heading);
    const searchBox=element('div','cm-search-box',undefined,explorer);
    element('span','cm-search-icon','⌕',searchBox).setAttribute('aria-hidden','true');
    this.search=element('input','cm-search',undefined,searchBox);this.search.type='search';this.search.placeholder='Find a function…';this.search.setAttribute('aria-label','함수명·클래스·파일 검색');
    this.search.addEventListener('input',()=>this.buildRows());
    const listHeading=element('div','cm-list-heading',undefined,explorer);element('span','','MODULE / FILE',listHeading);
    button('−','모든 그룹 접기',listHeading,()=>{for(const m of this.model?.modules.keys()||[])this.collapsed.add(`module:${m}`);this.buildRows();},'cm-text-button');
    button('+','모든 그룹 펼치기',listHeading,()=>{this.collapsed.clear();this.buildRows();},'cm-text-button');
    this.list=element('div','cm-function-list',undefined,explorer);this.list.tabIndex=0;this.list.setAttribute('role','tree');this.list.setAttribute('aria-label','프로젝트 함수');
    this.spacer=element('div','cm-list-spacer',undefined,this.list);this.rowLayer=element('div','cm-row-layer',undefined,this.list);
    this.list.addEventListener('scroll',()=>{if(!this.rowFrame)this.rowFrame=requestAnimationFrame(()=>{this.rowFrame=0;this.renderRows();});});
    this.list.addEventListener('keydown',e=>this.onListKey(e));
    this.emptyList=element('p','cm-no-results','분석 결과를 기다리는 중…',explorer);
    const footer=element('div','cm-explorer-footer',undefined,explorer);element('span','cm-status-dot','',footer);element('span','','실제 분석 결과 · 정적 호출 후보',footer);
    this.stage=element('section','cm-stage',undefined,shell);this.stage.setAttribute('aria-label','인터랙티브 함수 지도');
    const top=element('div','cm-map-heading',undefined,this.stage);
    element('div','cm-eyebrow','CODE MAP',top);this.projectTitle=element('h1','','A little perspective.',top);
    this.projectIntro=element('p','cm-project-intro','',top);this.projectIntro.hidden=true;
    this.introToggle=button('더 보기','프로젝트 소개 펼치기',top,()=>{
      this.introExpanded=!this.introExpanded;this.projectIntro.classList.toggle('is-expanded',this.introExpanded);this.updateIntroControls();
    },'cm-intro-toggle');this.introToggle.hidden=true;
    this.mapSummary=element('p','cm-map-summary','함수와 호출 관계를 공간으로 탐색하세요.',top);
    this.canvas=element('div','cm-graph',undefined,this.stage);this.canvas.setAttribute('aria-label','휠로 확대·축소, 드래그로 이동하는 함수 그래프');
    this.loopCanvas=element('canvas','cm-loop-layer',undefined,this.stage);
    this.moduleLayer=element('div','cm-module-layer',undefined,this.stage);this.halo=element('div','cm-selection-halo',undefined,this.stage);this.halo.hidden=true;
    this.tooltip=element('div','cm-tooltip',undefined,this.stage);this.tooltip.hidden=true;
    const topActions=element('div','cm-top-actions',undefined,this.stage);
    this.levelBadge=element('span','cm-level-badge','Overview',topActions);
    this.relayout=button('↻','관계 기반 배치 다시 계산 (좌표 변경)',topActions,()=>this.arrange(), 'cm-icon-button');
    this.loading=element('div','cm-loading','분석 결과를 기다리는 중…',this.stage);this.loading.setAttribute('role','status');
    this.error=element('div','cm-render-error',undefined,this.stage);this.error.hidden=true;
    const legend=element('div','cm-focus-legend',undefined,this.stage);
    for(const [cls,text] of [['selected','Selected'],['caller','Callers'],['callee','Callees']]){
      const item=element('span','',undefined,legend);element('i',`cm-legend-dot ${cls}`,'',item);element('span','',text,item);
    }
    this.detail=element('aside','cm-detail',undefined,this.stage);this.detail.setAttribute('aria-label','선택 함수');this.detail.hidden=true;
    const controls=element('div','cm-map-controls',undefined,this.stage);
    button('−','축소',controls,()=>this.zoom(1.4),'cm-zoom-button');this.zoomValue=element('span','cm-zoom-value','100%',controls);
    button('+','확대',controls,()=>this.zoom(1/1.4),'cm-zoom-button');element('span','cm-control-divider','',controls);
    button('⤢  Fit all','전체 그래프 보기',controls,()=>this.fit());
    this.focusButton=button('◉  Focus','선택 함수의 직접 호출 관계만 강조',controls,()=>{this.focus=!this.focus;this.focusButton.setAttribute('aria-pressed',String(this.focus));this.sigma?.refresh();});this.focusButton.setAttribute('aria-pressed','true');
    this.instructions=element('div','cm-map-hint','Scroll to zoom  ·  Drag to explore  ·  Esc to clear',this.stage);
    this.stage.addEventListener('keydown',e=>{if(e.key==='Escape')this.clearSelection();});this.stage.tabIndex=0;
    this.canvas.addEventListener('pointerdown',()=>{this.cancelFlight();this.freeze();},{capture:true});
    this.canvas.addEventListener('wheel',()=>{this.cancelFlight();this.freeze();},{capture:true,passive:true});
    this.canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.showError('그래픽 컨텍스트가 중단됐습니다. 지도 탭을 다시 열거나 정밀 분석·전체 구조 화면을 사용하세요.');},true);
  }
  setStatus(message){
    if(message.state==='error'){this.showError(message.text);return;}
    if(message.state==='loading'){this.error.hidden=true;if(!this.payload){this.loading.hidden=false;this.loading.textContent=message.text;}}
  }
  setVisible(visible) {
    this.visible=visible;
    if(!visible){this.cancelFlight();this.freeze();return;}
    requestAnimationFrame(()=>{if(!this.visible)return;if(this.pending){const d=this.pending;this.pending=null;this.setData(d);}else{this.sigma?.resize();this.sigma?.refresh();this.renderRows();}});
  }
  setData(data) {
    if(this.payload===data)return;
    if(!this.visible){this.pending=data;return;}
    this.payload=data;this.generation++;this.cancelFlight();this.freeze();this.sigma?.kill();this.sigma=null;
    this.model=buildModel(data);this.selected=null;this.hovered=null;this.detail.hidden=true;this.halo.hidden=true;this.tooltip.hidden=true;this.error.hidden=true;this.moduleLayer.replaceChildren();this.moduleLabels=[];this.loopCanvas.getContext('2d')?.clearRect(0,0,this.loopCanvas.width,this.loopCanvas.height);this.levelBadge.textContent='Overview';this.zoomValue.textContent='100%';
    this.projectTitle.textContent=data.project?.name || 'Your code, in context.';
    const intro=typeof data.project?.description==='string'?data.project.description.replace(/\s+/g,' ').trim():'';
    this.projectIntro.textContent=intro;this.projectIntro.hidden=!intro;this.introExpanded=false;this.projectIntro.classList.remove('is-expanded');
    this.projectIntro.title=data.project?.source?`${data.project.source}${data.project.line?':'+data.project.line:''} 소개 발췌`:'';
    this.introToggle.hidden=true;requestAnimationFrame(()=>this.updateIntroControls());
    this.mapSummary.textContent=`${this.model.nodes.size.toLocaleString()} functions · ${this.model.edges.length.toLocaleString()} directed relationships · ${this.model.modules.size} modules`;
    this.lastZoomLevel='overview';this.graph=new MultiDirectedGraph({allowSelfLoops:true});
    for(const n of this.model.nodes.values())this.graph.addNode(n.id,{x:n.x,y:n.y,size:3.5,label:n.label,color:n.color});
    for(const e of this.model.edges)this.graph.addDirectedEdgeWithKey(e.key,e.source,e.target,{type:'arrow',size:.55,color:'#626c8038',kind:e.type,weight:1});
    this.selfLoopIds=[...new Set(this.model.edges.filter(e=>e.source===e.target).map(e=>e.source))];
    this.buildRows();
    if(!this.graph.order){this.loading.hidden=false;this.loading.textContent='표시할 함수가 없습니다. Python 프로젝트를 분석해 주세요.';return;}
    try{
      this.readTheme();
      this.sigma=new Sigma(this.graph,this.canvas,{renderEdgeLabels:false,labelDensity:.35,labelGridCellSize:100,labelRenderedSizeThreshold:7,
        defaultEdgeType:'arrow',stagePadding:65,minCameraRatio:.025,maxCameraRatio:5,hideEdgesOnMove:this.graph.order>2000,
        nodeReducer:(id,attrs)=>this.reduceNode(id,attrs),edgeReducer:(id,attrs)=>this.reduceEdge(id,attrs),
        defaultDrawNodeLabel:(ctx,data)=>this.drawLabel(ctx,data),defaultDrawNodeHover:()=>{},defaultDrawNodeHighlighted:()=>{},
        zIndex:true,enableEdgeEvents:false,allowInvalidContainer:true});
      this.sigma.on('clickNode',({node})=>this.select(node,'graph'));
      this.sigma.on('doubleClickNode',({node,event})=>{event.preventSigmaDefault();window.KnitMapBridge?.openCode(node);});
      this.sigma.on('beforeRender',()=>{this.labelRects=[];});
      this.sigma.on('enterNode',({node})=>{this.hovered=node;this.canvas.style.cursor='pointer';this.showTooltip(node);this.sigma.refresh();});
      this.sigma.on('leaveNode',()=>{this.hovered=null;this.canvas.style.cursor='';this.tooltip.hidden=true;this.sigma.refresh();});
      this.sigma.on('clickStage',()=>this.clearSelection());
      this.sigma.on('afterRender',()=>this.updateOverlays());
      this.sigma.getCamera().on('updated',()=>{this.zoomValue.textContent=`${Math.round(100/this.sigma.getCamera().ratio)}%`;const level=zoomLevel(this.sigma.getCamera().ratio);this.levelBadge.textContent=level==='overview'?'Overview':level==='names'?'Functions':'Details';if(level!==this.lastZoomLevel){this.lastZoomLevel=level;this.sigma.scheduleRefresh();}});
      this.themeObserver?.disconnect();this.themeObserver=new MutationObserver(()=>{this.readTheme();this.sigma?.refresh();});
      this.themeObserver.observe(document.body,{attributes:true,attributeFilter:['class','style']});
      this.arrange();
    }catch(error){this.showError(`그래프를 초기화하지 못했습니다: ${error.message}`);}
  }
  updateIntroControls(){
    if(!this.projectIntro||this.projectIntro.hidden){if(this.introToggle)this.introToggle.hidden=true;return;}
    this.introToggle.hidden=!this.introExpanded&&this.projectIntro.scrollHeight<=this.projectIntro.clientHeight+1;
    this.introToggle.textContent=this.introExpanded?'접기':'더 보기';
    this.introToggle.setAttribute('aria-expanded',String(!!this.introExpanded));
    this.introToggle.setAttribute('aria-label',this.introExpanded?'프로젝트 소개 접기':'프로젝트 소개 펼치기');
  }
  readTheme(){
    const css=getComputedStyle(document.body);this.theme={text:css.getPropertyValue('--vscode-foreground').trim()||'#c9d3e5',muted:css.getPropertyValue('--vscode-descriptionForeground').trim()||'#8b96ab',font:css.getPropertyValue('--vscode-font-family').trim()||'system-ui',
      light:document.body.classList.contains('vscode-light')||document.body.classList.contains('vscode-high-contrast-light')};
  }
  arrange(){
    if(!this.graph?.order||!this.sigma)return;
    this.freeze();this.clearSelection();this.loading.hidden=false;this.loading.textContent='호출 관계를 배치하는 중…';
    const version=this.generation;
    if(this.graph.order>1&&this.graph.size){
      try{
        this.layout=new FA2Layout(this.graph,{settings:{barnesHutOptimize:this.graph.order>150,gravity:1,scalingRatio:8,slowDown:8,linLogMode:true,adjustSizes:false}});
        this.layout.start();this.layoutTimer=setTimeout(()=>{if(version!==this.generation)return;this.freeze();this.fit(false);},this.graph.order>1500?1800:1100);
      }catch(error){this.loading.textContent='기본 배치 사용 · Worker를 시작하지 못했습니다.';this.finishLayout();}
    }else this.finishLayout();
  }
  freeze(){
    if(this.layoutTimer){clearTimeout(this.layoutTimer);this.layoutTimer=0;}
    if(this.layout){this.layout.stop();this.layout.kill();this.layout=null;if(this.model&&this.graph)this.finishLayout();}
  }
  finishLayout(){
    this.loading.hidden=true;this.moduleLayer.replaceChildren();this.moduleLabels=[];
    if(!this.model||!this.graph)return;
    for(const [name,ids] of [...this.model.modules].sort((a,b)=>b[1].length-a[1].length).slice(0,12)){
      let x=0,y=0;for(const id of ids){const p=this.graph.getNodeAttributes(id);x+=p.x;y+=p.y;}
      const el=element('div','cm-module-label',name==='Project root'?'PROJECT ROOT':name.toUpperCase(),this.moduleLayer);
      el.style.setProperty('--module-color',PALETTE[hash(name)%PALETTE.length]);this.moduleLabels.push({el,x:x/ids.length,y:y/ids.length});
    }
    this.sigma?.refresh();
  }
  reduceNode(id,attrs){
    const n=this.model.nodes.get(id),sets=this.selectionSets,selected=this.selected===id,near=sets&&(sets.callers.has(id)||sets.callees.has(id));
    const dim=this.focus&&this.selected&&!selected&&!near&&this.hovered!==id;
    const level=zoomLevel(this.sigma?.getCamera().ratio||1);
    let label=level==='overview'&&!selected&&this.hovered!==id?'':n.label;
    if(level==='details'&&(selected||near||this.hovered===id))label=n.label+(n.navigation_metadata?.signature||'')+'\n'+n.file+':'+(n.lineno||1);
    if(dim)label='';
    return {...attrs,color:dim?gpuColor(this.theme.light?'#a6afc33d':'#8590a236'):selected?'#b2a0fa':sets?.callers.has(id)&&sets?.callees.has(id)?'#b6cae1':sets?.callers.has(id)?'#7dcbb5':sets?.callees.has(id)?'#e0b47b':n.color,
      size:selected?7:this.hovered===id?6:near?4.8:3.4,label,forceLabel:selected||this.hovered===id,zIndex:selected?3:near?2:0};
  }
  reduceEdge(id,attrs){
    const a=this.graph.source(id),b=this.graph.target(id),selected=this.selected;
    const active=selected&&(a===selected||b===selected);
    return {...attrs,color:gpuColor(active?(b===selected?'#7dcbb5b8':'#e0b47bb8'):this.focus&&selected?(this.theme.light?'#a6afc30e':'#8c9bb510'):(this.theme.light?'#65758c39':'#7c8ca033')),size:active?1.2:.5,zIndex:active?2:0};
  }
  labelBox(ctx,data){
    const lines=String(data.label||'').split('\n');
    const trim=(text,font)=>{ctx.font=font;let value=text;while(value.length>8&&ctx.measureText(value).width>310)value=value.slice(0,-2);return value===text?value:value+'…';};
    const title=trim(lines[0],`500 14px ${this.theme.font}`),path=lines[1]?trim(lines[1],`12px ${this.theme.font}`):'';
    ctx.font=`500 14px ${this.theme.font}`;const titleWidth=ctx.measureText(title).width;
    ctx.font=`12px ${this.theme.font}`;
    const x=data.x+data.size+8,y=data.y;
    return {x,y,title,path,right:x+Math.max(titleWidth,ctx.measureText(path).width)+8,bottom:y+(path?27:10),top:y-13};
  }
  drawLabel(ctx,data){
    if(!data.label)return;
    const box=this.labelBox(ctx,data),intersects=b=>box.x<b.right&&box.right>b.x&&box.top<b.bottom&&box.bottom>b.top;
    if(data.key!==this.selected){
      if(this.selected){
        const selected=this.sigma.getNodeDisplayData(this.selected),p=this.sigma.graphToViewport(this.graph.getNodeAttributes(this.selected));
        const reserved=this.labelBox(ctx,{...selected,...p,size:this.sigma.scaleSize(selected.size)});
        if(intersects(reserved))return;
      }
      if((this.labelRects||[]).some(intersects))return;
    }
    (this.labelRects||=[]).push(box);
    ctx.font=`500 14px ${this.theme.font}`;ctx.fillStyle=this.theme.text;ctx.fillText(box.title,box.x,box.y+4);
    if(box.path){ctx.font=`12px ${this.theme.font}`;ctx.fillStyle=this.theme.muted;ctx.fillText(box.path,box.x,box.y+21);}
  }
  buildRows(){
    if(!this.model)return;
    this.rows=flattenExplorer(this.model,this.search.value,this.collapsed);this.spacer.style.height=`${this.rows.length*ROW}px`;
    this.explorerCount.textContent=this.model.nodes.size.toLocaleString();
    const count=this.rows.filter(r=>r.kind==='function').length;this.emptyList.hidden=!!this.rows.length;this.emptyList.textContent='검색 결과가 없습니다.';
    this.list.scrollTop=Math.min(this.list.scrollTop,Math.max(0,this.rows.length*ROW-this.list.clientHeight));this.renderRows();
  }
  renderRows(){
    if(!this.rows)return;
    const start=Math.max(0,Math.floor(this.list.scrollTop/ROW)-5),end=Math.min(this.rows.length,start+Math.ceil((this.list.clientHeight||600)/ROW)+10);
    this.rowLayer.style.transform=`translateY(${start*ROW}px)`;this.rowLayer.replaceChildren();
    for(let i=start;i<end;i++){
      const row=this.rows[i];const b=element('button',`cm-tree-row cm-tree-${row.kind}${row.key===this.selected?' active':''}`,undefined,this.rowLayer);
      b.type='button';b.setAttribute('role','treeitem');b.setAttribute('aria-level',row.level);b.dataset.index=String(i);
      if(row.kind==='function'){
        b.setAttribute('aria-selected',String(row.key===this.selected));b.title=`${row.node.name}\n${row.node.file}:${row.node.lineno||1}`;
        element('i','cm-function-dot','',b).style.backgroundColor=row.node.color;
        const t=element('span','cm-function-caption',undefined,b);element('span','cm-function-name',row.node.label,t);
        element('span','cm-function-context',row.node.type==='method'?row.node.name.split('.').slice(0,-1).join('.'):row.node.file,t);
        b.addEventListener('click',()=>this.select(row.key,'explorer'));b.addEventListener('dblclick',()=>window.KnitMapBridge?.openCode(row.key));
      }else{
        b.setAttribute('aria-expanded',String(row.open));element('span','cm-chevron',row.open?'⌄':'›',b);const groupIcon=window.KnitUI?.icon(row.kind==='module'?'folder-fill':'file-fill');if(groupIcon)b.append(groupIcon);element('span','cm-group-name',row.label,b);element('span','cm-group-count',String(row.count),b);
        b.addEventListener('click',()=>{if(this.collapsed.has(row.key))this.collapsed.delete(row.key);else this.collapsed.add(row.key);this.buildRows();});
      }
    }
  }
  onListKey(event){
    if(event.key==='Escape'){this.clearSelection();return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    event.preventDefault();let i=Number(document.activeElement?.dataset.index??-1);
    i=event.key==='Home'?0:event.key==='End'?this.rows.length-1:Math.max(0,Math.min(this.rows.length-1,i+(event.key==='ArrowDown'?1:-1)));
    const top=i*ROW;if(top<this.list.scrollTop)this.list.scrollTop=top;else if(top+ROW>this.list.scrollTop+this.list.clientHeight)this.list.scrollTop=top+ROW-this.list.clientHeight;
    this.renderRows();this.rowLayer.querySelector(`[data-index="${i}"]`)?.focus();
  }
  select(id,origin){
    if(!this.model?.nodes.has(id)||!this.sigma)return;
    this.freeze();this.selected=id;this.selectionSets=focusSets(this.model,id);this.detail.hidden=false;
    const n=this.model.nodes.get(id);const expand=this.collapsed.has(`module:${n.module}`)||this.collapsed.has(`file:${n.file}`);
    this.collapsed.delete(`module:${n.module}`);this.collapsed.delete(`file:${n.file}`);
    if(expand)this.buildRows();else this.renderRows();
    if(origin==='graph'){
      const i=this.rows.findIndex(r=>r.key===id);if(i>=0){this.list.scrollTop=Math.max(0,i*ROW-this.list.clientHeight/2);this.renderRows();}
    }
    this.detail.replaceChildren();const title=element('div','cm-detail-top',undefined,this.detail);element('span','cm-eyebrow','SELECTED FUNCTION',title);
    button('×','선택 해제',title,()=>this.clearSelection(),'cm-text-button');element('h3','',n.label,this.detail);
    element('code','cm-signature',n.label+(n.navigation_metadata?.signature||''),this.detail);
    element('p','cm-file-path',`${n.file}:${n.lineno||1}`,this.detail);
    const badges=element('div','cm-relationship-counts',undefined,this.detail);element('span','caller',`${this.selectionSets.callers.size} callers`,badges);element('span','callee',`${this.selectionSets.callees.size} callees`,badges);
    const actions=element('div','cm-detail-actions',undefined,this.detail);button('소스 열기 ↗','선택 함수 소스 열기',actions,()=>window.KnitMapBridge?.openCode(id),'cm-primary-button');button('정밀 분석에서 보기','분석 근거·Git·호출 상세 보기',actions,()=>window.KnitMapBridge?.openA(id),'cm-button');
    element('p','cm-evidence-note','정적 호출 후보 · 실제 실행 여부와 구분됩니다.',this.detail);
    this.sigma.refresh();
    const p=this.sigma.getNodeDisplayData(id);if(p)this.fly({x:p.x,y:p.y,ratio:.22,angle:0});
  }
  clearSelection(){this.selected=null;this.selectionSets=null;this.detail.hidden=true;this.halo.hidden=true;this.cancelFlight();this.renderRows();this.sigma?.refresh();}
  cancelFlight(){
    this.flight=0;this.flightToken=(this.flightToken||0)+1;
    const camera=this.sigma?.getCamera();
    if(camera?.isAnimated())camera.animate(camera.getState(),{duration:1},()=>{});
  }
  fly(to){
    this.cancelFlight();if(!this.sigma)return;
    const camera=this.sigma.getCamera(),from=camera.getState(),token=this.flightToken;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration=reduced?1:cameraDuration(from,to);
    this.flight=token;
    // Let Sigma own the camera animation: a new animate() cancels the old one.
    camera.animate(to,{duration,easing:easeCamera},()=>{
      if(token!==this.flightToken)return;
      this.flight=0;this.sigma?.refresh();this.updateOverlays();
    });
  }
  fit(animate=true){this.freeze();if(!this.sigma)return;this.clearSelection();if(animate)this.fly({x:.5,y:.5,ratio:1,angle:0});else this.sigma.getCamera().setState({x:.5,y:.5,ratio:1,angle:0});}
  zoom(factor){if(!this.sigma)return;const s=this.sigma.getCamera().getState();this.fly({...s,ratio:Math.max(.025,Math.min(5,s.ratio*factor))});}
  updateOverlays(){
    if(!this.sigma||!this.visible)return;
    if(this.selected){const p=this.sigma.graphToViewport(this.graph.getNodeAttributes(this.selected));this.halo.hidden=false;this.halo.style.transform=`translate(${p.x}px,${p.y}px)`;}
    this.drawLoops();
    const overview=zoomLevel(this.sigma.getCamera().ratio)==='overview'&&!this.selected;
    for(const m of this.moduleLabels||[]){const p=this.sigma.graphToViewport(m);m.el.hidden=!overview;m.el.style.transform=`translate(${p.x}px,${p.y}px)`;}
    if(this.hovered)this.positionTooltip(this.hovered);
  }
  drawLoops(){
    const canvas=this.loopCanvas,w=this.stage.clientWidth,h=this.stage.clientHeight,dpr=window.devicePixelRatio||1;
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
    const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    for(const id of this.selfLoopIds||[]){
      const p=this.sigma.graphToViewport(this.graph.getNodeAttributes(id));if(p.x<-25||p.y<-25||p.x>w+25||p.y>h+25)continue;
      const dim=this.focus&&this.selected&&id!==this.selected&&!this.selectionSets?.callers.has(id)&&!this.selectionSets?.callees.has(id);
      ctx.globalAlpha=dim ? .1 : .65;ctx.strokeStyle=id===this.selected?'#b2a0fa':this.model.nodes.get(id).color;ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=1;
      ctx.beginPath();ctx.arc(p.x+8,p.y-10,10,.6,Math.PI*2.15);ctx.stroke();
      ctx.beginPath();ctx.moveTo(p.x+15,p.y-1);ctx.lineTo(p.x+12,p.y-7);ctx.lineTo(p.x+19,p.y-5);ctx.closePath();ctx.fill();
    }ctx.globalAlpha=1;
  }
  showTooltip(id){const n=this.model.nodes.get(id);if(!n)return;this.tooltip.replaceChildren();element('strong','',n.label,this.tooltip);element('small','',n.file,this.tooltip);this.tooltip.hidden=false;this.positionTooltip(id);}
  positionTooltip(id){if(!this.graph.hasNode(id))return;const p=this.sigma.graphToViewport(this.graph.getNodeAttributes(id));this.tooltip.style.left=`${Math.max(8,Math.min(this.stage.clientWidth-250,p.x+16))}px`;this.tooltip.style.top=`${Math.max(8,Math.min(this.stage.clientHeight-70,p.y-50))}px`;}
  showError(message){this.loading.hidden=true;this.error.replaceChildren();element('strong','','지도를 표시할 수 없습니다.',this.error);element('p','',message,this.error);button('정밀 분석 열기','정밀 분석 화면으로 이동',this.error,()=>window.KnitMapBridge?.openA(this.selected||this.model?.nodes.keys().next().value));this.error.hidden=false;}
  dispose(){this.cancelFlight();this.freeze();this.sigma?.kill();this.sigma=null;this.resizeObserver?.disconnect();this.themeObserver?.disconnect();}
}
const root=$('code-map');
if(root){const controller=new CodeMap(root);window.KnitCodeMap={setData:d=>controller.setData(d),setVisible:v=>controller.setVisible(v),setStatus:m=>controller.setStatus(m),focusNode:id=>requestAnimationFrame(()=>{if(controller.visible)controller.select(id,'explorer');})};
  // Read-only diagnostics for local regression tests; do not mutate the graph through this handle.
  window.KnitCodeMap.inspect=()=>({selected:controller.selected,camera:controller.sigma?.getCamera().getState(),layoutRunning:!!controller.layout,
    nodes:controller.graph?.order||0,edges:controller.graph?.size||0,visible:controller.visible,level:controller.levelBadge.textContent,
    selectedScreen:controller.selected?controller.sigma?.graphToViewport(controller.graph.getNodeAttributes(controller.selected)):null,
    selectedLabel:controller.selected?controller.sigma?.getNodeDisplayData(controller.selected)?.label:null,flightRunning:!!controller.flight,viewport:{width:controller.canvas.clientWidth,height:controller.canvas.clientHeight},
    positions:controller.graph?.nodes().map(id=>[id,controller.graph.getNodeAttribute(id,'x'),controller.graph.getNodeAttribute(id,'y')]),rows:controller.rowLayer.children.length});
  controller.setVisible(document.body.classList.contains('code-map-mode'));
  const data=window.KnitMapBridge?.getData();if(data)controller.setData(data);
  else {const status=window.KnitMapBridge?.getStatus();if(status)controller.setStatus(status);}
  window.KnitMapBridge?.requestData();
}
