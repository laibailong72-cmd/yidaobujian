'use strict';
const fs=require('node:fs'),path=require('node:path');
const TTL=60*60*1000,MAX=50;
function resourceStore(file,{now=Date.now}={}){
 const valid=row=>row&&/^[\w-]{5,80}$/.test(row.id||'')&&Number.isFinite(row.savedAt)&&now()-row.savedAt>=0&&now()-row.savedAt<TTL&&row.media?.platform==='kuaishou';
 function read(){try{if(fs.statSync(file).size>512000)return [];const rows=JSON.parse(fs.readFileSync(file,'utf8'));return Array.isArray(rows)?rows.filter(valid).slice(0,MAX):[];}catch{return [];}}
 return {
  get(id){return read().find(row=>row.id===id)||null;},
  put(result){try{if(!/^[\w-]{5,80}$/.test(result.id||'')||result.media?.platform!=='kuaishou')return;const row={id:result.id,title:result.title,pageUrl:result.pageUrl,headers:{'User-Agent':result.headers?.['User-Agent'],Referer:result.pageUrl},media:{...result.media,diagnostics:[]},savedAt:now()};const rows=[row,...read().filter(r=>r.id!==row.id)].slice(0,MAX);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(rows));fs.renameSync(file+'.tmp',file);}catch{/* A cache write must never turn a successful download into a failure. */}}
 };
}
module.exports={resourceStore};
