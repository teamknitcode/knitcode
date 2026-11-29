const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.events={};this.textContent='';}
 append(child){this.children.push(child);}
 replaceChildren(){this.children=[];this.textContent='';}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,v){this.events[k]=v;}
}
const text=n=>[n.textContent,...n.children.map(text)].join(' ');
const find=(n,fn)=>fn(n)?n:n.children.map(child=>find(child,fn)).find(Boolean);
function view(){const context={document:{createElement:tag=>new Element(tag)}};vm.createContext(context);
 vm.runInContext(fs.readFileSync(require.resolve('../media/natural_language/local-view.js'),'utf8'),context);return context.KnitCodeLocalView;}
test('summary fields distinguish generated role from static actions/declaration and keep original collapsed',()=>{
 const ui=view(),box=new Element('section'),messages=[];
 ui.receive({type:'localState',state:'complete',id:'F1',token:'token',model:'base',providerName:'CodeT5',
  sources:[{id:'S1',name:'convert',facts:{signature:'(value: int) -> str',actions:[{line:4,detail:'문자열 변환 호출'}]}}],
  result:{seconds:null,summaries:[{name:'convert',source:'S1',korean:'값을 변환합니다. 긴 부가 설명입니다.',english:'Convert a value. More details.'}]}});
 ui.render(box,'F1',m=>messages.push(m));
 const fields=find(box,n=>n.tag==='dl');
 assert.match(text(fields),/역할 · 모델 요약/);assert.match(text(fields),/값을 변환합니다\./);
 assert(!text(fields).includes('긴 부가 설명'));assert.match(text(fields),/주요 동작 · 정적 근거/);
 assert.match(text(fields),/4행/);assert.match(text(fields),/입력·반환 선언/);
 const raw=find(box,n=>n.className==='summary-raw');assert(!raw.open);assert.match(text(raw),/긴 부가 설명/);
 find(box,n=>n.tag==='button'&&n.textContent==='근거 코드 보기').events.click();
 assert.equal(messages[0].source,'S1');assert.equal(messages[0].token,'token');
});
test('missing static facts stay absent and truncated/code output is not presented as an established role',()=>{
 const ui=view(),box=new Element('section');
 ui.receive({type:'localState',state:'complete',id:'F1',sources:[{id:'S1',name:'f'}],result:{summaries:[{source:'S1',english:'def fabricated():',codeLike:true}]}});
 ui.render(box,'F1',()=>{});
 const fields=find(box,n=>n.tag==='dl');assert(!text(fields).includes('주요 동작'));assert(!text(fields).includes('입력·반환'));
 assert(!text(fields).includes('fabricated'));assert.match(text(fields),/확인할 수 없습니다/);
 assert.match(text(find(box,n=>n.className==='summary-raw')),/fabricated/);
});
