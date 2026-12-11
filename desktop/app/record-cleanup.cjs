'use strict';
const ENDED=new Set(['done','error','canceled']);
function removeEndedRecords(owner,data={},eligible=()=>true){
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('清理参数无效。');
 let ids=null;
 if(Object.hasOwn(data,'ids')){
  if(!Array.isArray(data.ids)||!data.ids.length||data.ids.length>5000||data.ids.some(id=>typeof id!=='string'||!id||id.length>200))throw Error('请选择有效的记录。');
  ids=new Set(data.ids);
 }
 const active=owner.active instanceof Map?owner.active:new Map();
 const previous=owner.jobs;
 let removed=0,skipped=0;
 const remaining=previous.filter(job=>{
  if((ids&&!ids.has(job.id))||!eligible(job))return true;
  if(!ENDED.has(job.status)||active.has(job.id)){skipped++;return true;}
  removed++;return false;
 });
 if(removed){
  owner.jobs=remaining;
  try{owner.persist();}catch(error){owner.jobs=previous;throw error;}
 }
 return {ok:true,removed,skipped,remaining:remaining.length};
}
module.exports={removeEndedRecords,ENDED};
