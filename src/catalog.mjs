// Source orchestration and canonical catalog ([VIT-4](../tickets/VIT-4.md)).
import {checkConfig,compose,inventoryIds,validate,schemas} from './core.mjs';
import {context,loadDirectory,eligible} from './sources.mjs';
import {attachDescriptions} from './descriptions.mjs';
export async function loadCatalog(config,configURL,{fetcher,strict=false,onStatus=()=>{}}={}){
 checkConfig(config);const ctx=context(config,configURL,fetcher);
 if(config.catalogUrl)return validate('catalog',JSON.parse(await ctx.request(config.catalogUrl)));
 const metadataSchema=typeof config.metadataSchema==='string'?JSON.parse(await ctx.request(config.metadataSchema)):config.metadataSchema||schemas.metadata;
 const results=Object.create(null),diagnostics=[],required=new Set(inventoryIds(config.inventory));
 onStatus('Loading file lists…');
 await Promise.all(config.directorySources.map(async source=>{
  try{const r=await loadDirectory(source,ctx);r.records=r.records.filter(r=>eligible(r.path,config));
   const valid=[];for(const record of r.records){try{validate(metadataSchema,record.metadata||{},`metadata ${record.path}`);valid.push(record);}catch(e){if(required.has(source.id)||strict)throw e;diagnostics.push(`${source.id}: ${e.message}`);}}
   r.records=valid;results[source.id]=r;diagnostics.push(...r.diagnostics);
  }catch(e){if(required.has(source.id)||strict)throw new Error(`${source.id}: ${e.message}`);diagnostics.push(`${source.id}: ${e.message}`);}
 }));
 const items=compose(config.inventory,results,metadataSchema);
 onStatus(`Indexing descriptions for ${items.length} files…`);
 const described=await attachDescriptions(items,config.descriptionSources||[],ctx,{strict});
 return validate('catalog',{version:1,builtAt:new Date().toISOString(),items:described.items,diagnostics:[...diagnostics,...described.diagnostics]});
}
