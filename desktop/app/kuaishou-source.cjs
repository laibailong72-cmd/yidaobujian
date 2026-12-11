'use strict';
const {request,probe,isKuaishou,UA,canceled,errorCategory}=require('./core.cjs');
const MAX_HTML=3_000_000;
const MOBILE_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1';
function entities(text){
 return String(text||'').replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi,value=>{
  const fixed={'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>'};
  if(fixed[value.toLowerCase()])return fixed[value.toLowerCase()];
  const n=value[2].toLowerCase()==='x'?parseInt(value.slice(3,-1),16):parseInt(value.slice(2,-1),10);
  return n>=0&&n<=0x10ffff?String.fromCodePoint(n):value;
 });
}
function publicMetadata(html){
 const fields=new Map();
 for(const tag of html.matchAll(/<meta\b[^>]*>/gi)){
  const attrs=new Map();
  for(const [,key,a,b,c] of tag[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs.set(key.toLowerCase(),entities(a??b??c));
  const name=attrs.get('property')||attrs.get('name');
  if(name&&!fields.has(name.toLowerCase()))fields.set(name.toLowerCase(),attrs.get('content'));
 }
 return fields;
}
function photoId(url){
 try{
  const u=new URL(url),id=u.pathname.match(/\/(?:short-video|fw\/photo|photo)\/([\w-]{5,80})(?:\/|$)/)?.[1]||u.searchParams.get('photoId');
  return /^[\w-]{5,80}$/.test(id||'')?id:'';
 }catch{return '';}
}
// Read only JSON data. Never execute page scripts or evaluate JavaScript assignments.
function jsonValue(text,start){
 while(/\s/.test(text[start]||'')&&start<text.length)start++;
 if(!['{','['].includes(text[start]))return null;
 let depth=0,quoted=false,escaped=false;
 for(let i=start;i<text.length&&i-start<=MAX_HTML;i++){
  const c=text[i];
  if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;}
  else if(c==='"')quoted=true;
  else if(c==='{'||c==='['){if(++depth>80)return null;}
  else if(c==='}'||c===']'){
   if(--depth===0){try{return JSON.parse(text.slice(start,i+1));}catch{return null;}}
  }
 }
 return null;
}
function states(html){
 const found=[];
 for(const match of html.matchAll(/(?:window\s*\.\s*)?(?:__APOLLO_STATE__|__INITIAL_STATE__|INIT_STATE|__INIT_STATE__)\s*=\s*/g)){
  const parsed=jsonValue(html,match.index+match[0].length);if(parsed)found.push(parsed);if(found.length>=8)break;
 }
 for(const [,body]of html.matchAll(/<script\b[^>]*(?:type=["']application\/json["']|id=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/gi)){
  if(found.length>=12)break;const parsed=jsonValue(body,0);if(parsed)found.push(parsed);
 }
 return found;
}
function extractKuaishouPage(html,pageUrl,expectedId=''){
 if(typeof html!=='string'||Buffer.byteLength(html)>MAX_HTML)throw Error('快手页面数据过大，未继续解析。');
 const meta=publicMetadata(html),roots=states(html);
 const pageId=photoId(pageUrl)||photoId(meta.get('og:url')||'');
 const metadataId=photoId(meta.get('og:url')||'');
 if(pageId&&metadataId&&pageId!==metadataId)throw Error('快手页面标注的作品编号不一致，已停止下载。');
 if(expectedId&&pageId&&pageId!==expectedId)throw Error('快手跳转后的作品编号不一致，已停止下载。');
 let id=expectedId||pageId;
 const refs=new Map(),all=[];
 const visit=(value,depth=0)=>{
  if(!value||typeof value!=='object'||depth>30||all.length>=40000)return;
  all.push(value);
  for(const [key,child]of Object.entries(value)){
   if(child&&typeof child==='object')refs.set(key,child);
   if(!id&&/^visionVideoDetail\(/.test(key)){
    const match=/"photoId"\s*:\s*"([\w-]{5,80})"/.exec(key);if(match)id=match[1];
   }
   visit(child,depth+1);
  }
 };
 for(const root of roots)visit(root);
 const deref=value=>{
  if(value&&typeof value==='object'){
   const key=value.__ref||(value.type==='id'?value.id:null);
   if(typeof key==='string'&&refs.has(key))return refs.get(key);
  }
  return value;
 };
 const mediaKeys=['photoUrl','photoH265Url','manifest','manifestH265','videoResource','mainMvUrls'];
 const blocked=value=>value&&(value.is_encrypt||value.is_drm_source||value.encrypted||value.drm||value.isWatermark||value.watermarked);
 const photos=all.filter(value=>id&&(String(value.id||value.photoId||'')===id)&&mediaKeys.some(key=>value[key]));
 for(const [key,value]of refs)if(id&&key.endsWith(':'+id)&&mediaKeys.some(field=>value[field])&&!photos.includes(value))photos.push(value);
 const candidates=new Map();
 const add=(raw,info={},label='公开视频')=>{
  if(typeof raw!=='string')return;
  let url;try{url=new URL(entities(raw));}catch{return;}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||/\.m3u8(?:$|\?)/i.test(url.href)||/playwm|watermarked|[?&]watermark=1(?:&|$)/i.test(url.href))return;
  const item={url:url.href,width:Number(info.width)||0,height:Number(info.height)||0,bitrate:Number(info.avgBitrate||info.bitrate||info.maxBitrate)||0,bytes:Number(info.fileSize||info.size)||0,label,codec:info.codec||''};
  const prior=candidates.get(item.url);
  if(!prior||item.width*item.height>prior.width*prior.height||item.bitrate>prior.bitrate)candidates.set(item.url,item);
 };
 let budget=20000;
 const collect=(raw,label,depth=0)=>{
  if(--budget<0||depth>18)return;
  const value=deref(raw);
  if(typeof value==='string'){
   if(value.length<=MAX_HTML&&/^[\s]*[{[]/.test(value)){try{collect(JSON.parse(value),label,depth+1);}catch{}}
   return;
  }
  if(!value||typeof value!=='object'||value.is_encrypt||value.is_drm_source||value.encrypted||value.drm||value.isWatermark||value.watermarked||value.mute===true)return;
  if(Array.isArray(value)){for(const child of value)collect(child,label,depth+1);return;}
  if(typeof value.url==='string')add(value.url,value,label);
  if(typeof value.playUrl==='string')add(value.playUrl,value,label);
  let backups=deref(value.backupUrl);
  if(backups?.type==='json')backups=backups.json;
  for(const child of Array.isArray(backups)?backups:typeof backups==='string'?[backups]:[])add(typeof child==='string'?child:child?.url,value,label);
  for(const [key,child]of Object.entries(value))if(!['url','playUrl','backupUrl','coverUrl','coverUrls','animatedCoverUrl','musicUrl','audioUrl'].includes(key))collect(child,label+'.'+key,depth+1);
 };
 for(const photo of photos){
  if(blocked(photo))continue;
  add(photo.photoUrl,photo,'公开播放');
  add(photo.photoH265Url,photo,'公开HEVC播放');
  for(const field of ['manifest','manifestH265','videoResource','mainMvUrls'])collect(photo[field],field);
 }
 const og=meta.get('og:video:secure_url')||meta.get('og:video:url')||meta.get('og:video');
 if(id&&og&&!photos.some(blocked))add(og,{},'页面视频标签');
 const title=photos.find(photo=>typeof photo.caption==='string'&&photo.caption.trim())?.caption||meta.get('og:title')||'快手视频';
 const ordered=[...candidates.values()].sort((a,b)=>b.width*b.height-a.width*a.height||b.bitrate-a.bitrate);
 const visible=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ');
 const restricted=photos.some(blocked)||/作品已删除|作品不存在|该作品不可见|仅作者可见|验证后继续|请完成验证/.test(visible);
 return {id,title:entities(title),candidates:ordered,restricted};
}
async function readHtml(res){
 if(!res.body)return '';
 const reader=res.body.getReader(),parts=[];let bytes=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>MAX_HTML)throw Error('快手页面数据过大，未继续解析。');parts.push(Buffer.from(value));}}
 finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(parts).toString('utf8');
}
async function resolveKuaishou(url,signal,{onStatus=()=>{},expectedWorkId='',requestPage=request,probeMedia=probe,cache=null}={}){
 if(!isKuaishou(new URL(url).hostname))throw Error('请使用快手视频分享链接。');
 const expected=expectedWorkId||photoId(url),diagnostics=[];
 let last='',cacheId=expected,cacheEligible=true;
 for(const agent of [UA,MOBILE_UA]){
  canceled(signal);onStatus(agent===UA?'读取快手作品的视频数据':'尝试快手移动分享页');
  try{
   const {res,url:pageUrl}=await requestPage(url,{signal,timeout:16000,headers:{'User-Agent':agent,'Accept-Language':'zh-CN,zh;q=0.9'}});
   if(!res.ok||!isKuaishou(new URL(pageUrl).hostname)){cacheEligible=false;await res.body?.cancel();throw Error('快手作品页暂不可访问，请确认作品公开可见，或登录完成验证。');}
   const parsed=extractKuaishouPage(await readHtml(res),pageUrl,expected);
   if(!parsed.id)throw Error('未识别到快手作品编号，请重新复制视频分享链接。');
   cacheId=parsed.id;
   if(parsed.restricted){cacheEligible=false;throw Error('快手作品当前需要验证或已限制访问，请在平台确认访问权限。');}
   const headers={'User-Agent':agent,Referer:pageUrl};
   for(const [index,item]of parsed.candidates.slice(0,8).entries()){
    canceled(signal);onStatus('检查快手清晰视频 '+(index+1)+'/'+Math.min(8,parsed.candidates.length));
    try{
     const attempt=signal?AbortSignal.any([signal,AbortSignal.timeout(7000)]):AbortSignal.timeout(7000);
     const verified=await probeMedia(item.url,{signal:attempt,headers});
     const result={title:parsed.title,id:parsed.id,pageUrl,headers,media:{...item,...verified,platform:'kuaishou',quality:'快手清晰资源'+(item.width&&item.height?' · '+item.width+'×'+item.height:'')+' · 原件未验证',strategy:'kuaishou-public',originalVerified:false,diagnostics}};
     try{cache?.put(result);}catch{}
     return result;
    }catch(error){canceled(signal);diagnostics.push({step:'快手视频线路 '+(index+1),reason:errorCategory(error)});}
   }
   throw Error('快手作品未提供可用的公开视频资源，可能已失效、设为私密或需要登录验证。');
  }catch(error){canceled(signal);if(/编号不一致/.test(error.message))throw error;last=error.message;diagnostics.push({step:agent===UA?'快手作品页':'快手分享页',reason:last});}
 }
 let recent=null;try{if(cacheEligible&&cacheId)recent=cache?.get(cacheId);}catch{}
 try{if(recent&&(!isKuaishou(new URL(recent.pageUrl).hostname)||photoId(recent.pageUrl)!==cacheId))recent=null;}catch{recent=null;}
 if(recent&&recent.id===cacheId&&recent.media?.platform==='kuaishou'&&isKuaishou(new URL(recent.pageUrl).hostname)&&photoId(recent.pageUrl)===cacheId){
  canceled(signal);onStatus('重新检查同一作品最近取得的视频地址');
  try{
   const attempt=signal?AbortSignal.any([signal,AbortSignal.timeout(7000)]):AbortSignal.timeout(7000);
   const verified=await probeMedia(recent.media.url,{signal:attempt,headers:recent.headers});
   return {...recent,media:{...recent.media,...verified,originalVerified:false,strategy:'kuaishou-public',diagnostics:[...diagnostics,{step:'同作品短期缓存',reason:'已重新验证此前取得的同一作品地址'}]}};
  }catch(error){canceled(signal);diagnostics.push({step:'同作品短期缓存',reason:errorCategory(error)});}
 }
 const error=new Error(last||'当前未取得快手视频资源，请检查链接或稍后重试。');error.diagnostics=diagnostics;throw error;
}
module.exports={resolveKuaishou,extractKuaishouPage,photoId,publicMetadata};
