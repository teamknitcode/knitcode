import {build,context} from 'esbuild';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const options={entryPoints:[path.join(root,'src/code-map/index.js')],outfile:path.join(root,'media/code-map.js'),
  bundle:true,format:'iife',platform:'browser',target:['chrome114'],minify:true,legalComments:'eof',
  sourcemap:false,logLevel:'info'};
if(process.argv.includes('--watch')){
 const ctx=await context(options);await ctx.watch();
 console.log('Watching src/code-map; reload the extension webview after changes.');
}else await build(options);
