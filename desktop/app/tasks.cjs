'use strict';
const fs=require('node:fs');
function selectionVersionFor(channel){return channel==='download'?11:10;}
function key(job){if(job.kind==='kuaishou'){let id=job.workId;try{const u=new URL(job.url);id||=u.pathname.match(/\/(?:short-video|fw\/photo|photo)\/([\w-]{5,80})(?:\/|$)/)?.[1]||u.searchParams.get('photoId');}catch{}return 'ks:'+(id||job.url);}if(job.workId)return 'dy:'+job.workId;try{const u=new URL(job.url);const id=u.pathname.match(/\/(?:video|note)\/(\d+)/)?.[1]||u.searchParams.get('modal_id')||u.searchParams.get('item_id')||(job.file||'').match(/_(\d{10,30})(?:_\d+)?\.(?:mp4|mkv|webm)$/)?.[1];return id?'dy:'+id:u.origin+u.pathname+(u.hostname==='v.douyin.com'?'':u.search);}catch{return job.url;}}
function reusable(job,exists=fs.existsSync){return ['queued','resolving','downloading','processing'].includes(job.status)||(job.status==='done'&&!!job.file&&exists(job.file));}
function compatible(job,strict){return !strict||['direct','kuaishou'].includes(job.kind)||job.quality==='源资源候选'||(['queued','resolving','downloading','processing'].includes(job.status)&&job.strict);}
function downloadVerified(job){return job.audioVerified===true&&['full-decode-passed','download-and-container-checked','transcode-and-container-checked'].includes(job.audit?.integrity);}
function canDownloadFallback(job){return job.status==='error'&&job.kind==='douyin'&&!job.allowPlayback&&(job.failureCode==='SOURCE_UNAVAILABLE'||/未取得源资源候选|未提供该作品.*源资源|可用源资源（404）|严格模式未降级/.test(job.message||''));}
function reset(job,strict){Object.assign(job,{status:'queued',message:'等待重试',percent:0,received:0,total:0,speed:0,diagnostics:[],audit:null,quality:null,reused:false,failureCode:null,pipeline:null,encoder:null,timings:null,videoPreservation:null,rawFile:null,strict,startedAt:null,finishedAt:null});return job;}
function samePreference(a,b){return (a.preference||'quality')===(b.preference||'quality');}
function reuseAllowed(existing,request){const channel=request.channel||(request.kind==='kuaishou'?'download':'source');return (existing.channel||(existing.kind==='kuaishou'?'download':'source'))===channel&&!request.forceFresh&&(Number(existing.selectionVersion)||0)>=(Number(request.selectionVersion)||0)&&samePreference(existing,request)&&compatible(existing,request.strict)&&(channel!=='download'||existing.status!=='done'||existing.audit?.integrity==='full-decode-passed');}
function compareSize(baseline,audit,bytes){
 if(!baseline||!baseline.bytes||!audit||!bytes)return null;
 const comparable=baseline.width===audit.width&&baseline.height===audit.height&&Math.abs(baseline.duration-audit.duration)<=.5;
 return{beforeBytes:baseline.bytes,afterBytes:bytes,comparable,changePercent:comparable?Number(((bytes/baseline.bytes-1)*100).toFixed(2)):null};
}
module.exports={selectionVersionFor,downloadVerified,canDownloadFallback,compareSize,reuseAllowed,samePreference,key,reusable,compatible,reset};
