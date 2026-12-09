// Build a standalone static demo ([VIT-5](../tickets/VIT-5.md)).
import {build} from 'esbuild';import {mkdir,cp} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await build({entryPoints:['web/app.mjs'],bundle:true,format:'esm',platform:'browser',outfile:'dist/app.js',minify:true});
await cp('web/index.html','dist/index.html');await cp('web/style.css','dist/style.css');await cp('examples/demo','dist',{recursive:true});await cp('schemas','dist/schemas',{recursive:true});
console.log('Built dist/. Serve over HTTP; configure dist/config.json for your installation.');
