const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {buildChatContext}=require('../natural_language/chat-context');
const root=path.resolve(__dirname,'../..'),payload=path.join(root,'out/ui-test/analysis.json');
test('real exported context stays bounded and maps sources to original function IDs',{},async()=>{
 const data=JSON.parse(await fs.readFile(payload)),original=JSON.stringify(data);
 const selected=data.nodes.find(n=>n.type==='function'&&n.name.endsWith('._profile'));
 const bundle=await buildChatContext(path.join(root,'runtime_validation'),data,'_profile 함수는 어떻게 호출을 기록하나요?',{nodeId:selected.id});
 assert(bundle.sources.some(s=>s.nodeId===selected.id));assert.equal(new Set(bundle.sources.map(s=>s.id)).size,bundle.sources.length);
 assert(bundle.sources.reduce((sum,s)=>sum+s.text.length,0)<=9500);
 for(const source of bundle.sources.filter(s=>s.nodeId))assert(data.nodes.some(n=>n.id===source.nodeId&&n.file===source.file));
 assert.equal(JSON.stringify(data),original);assert(bundle.snapshots[selected.file]);
 const selectedFiles=[selected.file];
 const folder=await buildChatContext(path.join(root,'runtime_validation'),data,'선택한 영역의 역할을 설명해줘',{groupId:'folder-view',files:[...selectedFiles,'../not-in-project']});
 assert(folder.sources.some(s=>s.kind==='group'));
 assert(folder.sources.filter(s=>s.kind==='code').every(s=>selectedFiles.includes(s.file)));
 assert(!JSON.stringify(folder).includes('../not-in-project'));
});
test('code changed since analysis is not sent to the model',{},async t=>{
 const data=JSON.parse(await fs.readFile(payload)),selected=data.nodes.find(n=>n.type==='function');
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'knitcode-chat-source-'));t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
 await fs.mkdir(path.dirname(path.join(tmp,selected.file)),{recursive:true});
 const text=await fs.readFile(path.join(root,'runtime_validation',selected.file),'utf8');await fs.writeFile(path.join(tmp,selected.file),text+'\n# changed\n');
 await assert.rejects(buildChatContext(tmp,data,'역할을 설명해줘',{nodeId:selected.id}),/소스가 변경/);
});
