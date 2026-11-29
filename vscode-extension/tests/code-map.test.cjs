const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=import('../src/code-map/model.mjs');
const payload=path.resolve(__dirname,'../../out/ui-test/analysis.json');

test('real exported source data: adapter is non-mutating and retains every function ID', {}, async()=>{
 const {buildModel,FUNCTION_TYPES}=await source;
 const data=JSON.parse(fs.readFileSync(payload)),before=JSON.stringify(data),m=buildModel(data);
 assert.deepEqual([...m.nodes.keys()].sort(),data.nodes.filter(n=>FUNCTION_TYPES.has(n.type)).map(n=>n.id).sort());
 assert.equal(JSON.stringify(data),before);
 for(const e of m.edges){assert(m.nodes.has(e.source));assert(m.nodes.has(e.target));}
 assert.equal(new Set(m.edges.map(e=>e.key)).size,m.edges.length);
});
test('real source calls: caller/callee direction, search and collapse leave coordinates intact', {}, async()=>{
 const {buildModel,focusSets,flattenExplorer}=await source;
 const model=buildModel(JSON.parse(fs.readFileSync(payload)));
 const original=[...model.nodes].map(([id,n])=>[id,n.x,n.y]);
 const edge=model.edges.find(e=>e.source!==e.target);assert(edge);
 assert(focusSets(model,edge.target).callers.has(edge.source));assert(focusSets(model,edge.source).callees.has(edge.target));
 const node=model.nodes.get(edge.target),rows=flattenExplorer(model,node.name,new Set());
 assert(rows.some(r=>r.key===node.id));
 const closed=new Set([...model.modules.keys()].map(m=>'module:'+m));
 assert(flattenExplorer(model,'',closed).every(r=>r.kind==='module'));
 assert.deepEqual([...model.nodes].map(([id,n])=>[id,n.x,n.y]),original);
});
test('camera easing and duration keep transitions smooth within 600–900ms',async()=>{
 const {easeCamera,cameraDuration,zoomLevel,gpuColor}=await source;
 assert.equal(easeCamera(0),0);assert.equal(easeCamera(1),1);
 let previous=0;for(let i=0;i<=100;i++){const p=easeCamera(i/100);assert(Number.isFinite(p)&&p>=previous&&p<=1);previous=p;}
 for(const x of [0,.5,1,10]){const duration=cameraDuration({x:0,y:0},{x,y:0});assert(duration>=600&&duration<=900);}
 assert.equal(zoomLevel(1),'overview');assert.equal(zoomLevel(.5),'names');assert.equal(zoomLevel(.2),'details');
 assert.equal(gpuColor('#ffffff00'),'#00000000');assert.equal(gpuColor('#ffffff80'),'#80808080');assert.equal(gpuColor('#112233'),'#112233');
});
