import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,readFile,access,rm} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {readCredentials,authenticatedFetch,snapshot,bake} from '../src/node-tools.mjs';import {loadCatalog} from '../src/catalog.mjs';
const base='https://e.test/';const config={version:1,site:{url:base+'vitrina/index.html',name:'Test'},libraryUrl:base,directorySources:[{id:'files',type:'json',url:base+'files.json'}],inventory:'files',descriptionSources:[]};
const fetcher=async url=>new Response(JSON.stringify({version:1,basePath:'/',files:[{path:'a.mp4'}]}));
test('dotenv parsing never evaluates commands and credentials stay at the storage origin',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'vitrina-env-'));try{const file=join(dir,'.env'),marker=join(dir,'executed');await writeFile(file,`VITRINA_STORAGEBOX_USER=user\nVITRINA_STORAGEBOX_PASSWORD='$(touch ${marker})'\n`);const c=await readCredentials(file);assert.match(c.password,/\$\(touch/);await assert.rejects(access(marker));
 let headers;const f=authenticatedFetch(base,c,async(u,o)=>{headers=o.headers;return new Response('ok');});await f(base);assert.ok(headers.get('Authorization'));await f('https://docs.google.com/');assert.equal(headers.get('Authorization'),null);
 const redirect=authenticatedFetch(base,c,async()=>new Response('',{status:302,headers:{location:'https://evil.test/'}}));await assert.rejects(redirect(base),/redirect/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('snapshots preserve records and failed bakes retain the previous pointer',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'vitrina-bake-'));try{
 const s=await snapshot(config,base+'vitrina/config.json','files',join(dir,'snapshot.json'),{fetcher});assert.equal(s.records[0].path,'/a.mp4');
 const result=await bake(config,base+'vitrina/config.json',dir,{fetcher});assert.equal(result.items,1);const before=await readFile(join(dir,'current.json'),'utf8');
 await assert.rejects(bake(config,base+'vitrina/config.json',dir,{fetcher:async()=>new Response('',{status:403})}));assert.equal(await readFile(join(dir,'current.json'),'utf8'),before);
 const pointer=JSON.parse(before);const catalog=JSON.parse(await readFile(join(dir,pointer.catalogUrl),'utf8'));assert.equal(catalog.items.length,1);
 const baked=await loadCatalog({...config,catalogUrl:'data/current.json'},base+'vitrina/config.json',{fetcher:async url=>new Response(url.endsWith('current.json')?before:JSON.stringify(catalog))});assert.deepEqual(baked,catalog);
 }finally{await rm(dir,{recursive:true,force:true});}
});
