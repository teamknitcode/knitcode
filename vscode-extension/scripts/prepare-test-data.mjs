// Export actual repository Python sources; no checked-in synthetic graph required.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const python=process.env.KNITCODE_PYTHON || (process.platform==='win32'?'python':'python3');
const output=path.join(root,'out/ui-test/analysis.json');
const result=spawnSync(python,['-I','-B',path.join(root,'vscode_export.py'),path.join(root,'runtime_validation'),'--limit','10'],{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024,timeout:180000});
if(result.error || result.status!==0) throw new Error(`Analysis export failed: ${result.error || result.stderr}`);
const data=JSON.parse(result.stdout);
if(!data.nodes?.length) throw new Error('Analyzer returned an empty graph');
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,result.stdout);
console.log(`Exported ${data.nodes.length} real source nodes to ${output}`);
