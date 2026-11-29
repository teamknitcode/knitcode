const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {runtimeEvidence}=require('../natural_language/evidence');
const {hash}=require('../natural_language/source');
test('runtime presentation reports verified zero, partial counts, and no value for invalid/missing evidence',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'knitcode-runtime-ui-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const source='def target():\n    pass\n',digest=hash(source);await fs.writeFile(path.join(root,'main.py'),source);
 const target={id:'F1',name:'project.target',file:'main.py',lineno:1};
 const data={nodes:[target],source_hashes:{'main.py':digest}};
 const trace={format:'knitcode-profile-1',root,complete:false,
  files:{'main.py':{changed_during_run:false,sha256:digest,sha256_after:digest}},
  nodes:[{id:'R1',kind:'FUNCTION',file:'main.py',first_line:1,name:'target',qualified_name:'project.target',profile_calls:0}]};
 const filename=path.join(root,'trace.json');await fs.writeFile(filename,JSON.stringify(trace));
 let observed=null;const capture=value=>{observed=value;};
 const zero=await runtimeEvidence(root,'trace.json',target,digest,data,new Set(),capture);
 assert.match(zero,/0회/);assert.deepEqual(observed,{profileCalls:0,complete:false});
 trace.nodes[0].profile_calls=7;trace.complete=true;await fs.writeFile(filename,JSON.stringify(trace));
 await runtimeEvidence(root,'trace.json',target,digest,data,new Set(),capture);assert.deepEqual(observed,{profileCalls:7,complete:true});
 observed=null;trace.files['main.py'].sha256_after='changed';await fs.writeFile(filename,JSON.stringify(trace));
 assert.match(await runtimeEvidence(root,'trace.json',target,digest,data,new Set(),capture),/버전이 달라/);assert.equal(observed,null);
 await fs.unlink(filename);
 assert.match(await runtimeEvidence(root,'trace.json',target,digest,data,new Set(),capture),/실행 기록이 없습니다/);assert.equal(observed,null);
});
