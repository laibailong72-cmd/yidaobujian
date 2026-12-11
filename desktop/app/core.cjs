'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const dns = require('node:dns/promises');
const crypto = require('node:crypto');
const { once } = require('node:events');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
function canceled(signal) { if (signal?.aborted) throw new Error('任务已取消'); }
function sleep(ms, signal) { return new Promise((resolve, reject) => { canceled(signal); const done=()=>{signal?.removeEventListener('abort',abort);resolve();};const t=setTimeout(done,ms); const abort=()=>{clearTimeout(t);reject(new Error('任务已取消'));};signal?.addEventListener('abort',abort,{once:true}); }); }
function isDouyin(host) { return ['douyin.com','iesdouyin.com'].some(d=>host===d || host.endsWith('.'+d)); }
function isKuaishou(host) { return host==='v.m.chenzhongtech.com'||['kuaishou.com','gifshow.com'].some(domain=>host===domain||host.endsWith('.'+domain)); }
function parseInputs(text, { multiPlatform = false } = {}) {
  const found = String(text).match(/https?:\/\/[^\s<>"“”]+/g) || [];
  const seen = new Set(), result=[];
  for(let raw of found) {
    raw=raw.replace(/[，。！!？?；;、）)\]】}>]+$/u,'');
    try { const u=new URL(raw); if(u.username || u.password) continue;
      const douyin=isDouyin(u.hostname),kuaishou=multiPlatform&&isKuaishou(u.hostname);
      if(!douyin && !kuaishou && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(u.pathname)) continue;
      u.hash=''; const id=u.pathname.match(/\/(?:video|note)\/(\d+)/)?.[1]; const ksId=kuaishou?u.pathname.match(/\/(?:short-video|fw\/photo|photo)\/([\w-]{5,80})(?:\/|$)/)?.[1]:null; const key=douyin&&id?'dy:'+id:ksId?'ks:'+ksId:u.href;
      if(!seen.has(key)){seen.add(key);result.push({url:u.href, kind:douyin?'douyin':kuaishou?'kuaishou':'direct'});}
    } catch {}
  }
  return result.slice(0,100);
}
function safeName(value) { let s=String(value||'视频').normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').slice(0,85);if(!s)s='视频';if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s='_'+s;return s; }
function privateAddress(ip) {
  if(ip.includes(':')){ const v=ip.toLowerCase();if(v.startsWith('::ffff:'))return privateAddress(v.slice(7));return v==='::'||v==='::1'||/^f[cd]/.test(v)||/^fe[89ab]/.test(v)||v.startsWith('ff'); }
  const [a,b]=ip.split('.').map(Number);return a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);
}
async function validateUrl(value, allowLocal=false) {
  const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('仅支持普通 HTTP/HTTPS 视频地址');
  if(allowLocal)return u;
  if(u.port && !['80','443'].includes(u.port))throw new Error('不支持这个网络端口');
  const addresses=await dns.lookup(u.hostname,{all:true});if(!addresses.length||addresses.some(x=>privateAddress(x.address)))throw new Error('不允许访问本机或局域网地址');return u;
}
async function request(url,{headers={},signal,timeout=25000,allowLocal=false}={}) {
  let current=url;const abort=signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout);
  for(let hop=0;hop<7;hop++){
    await validateUrl(current,allowLocal);canceled(signal);
    const res=await fetch(current,{headers:{'User-Agent':UA,...headers},redirect:'manual',signal:abort});
    if([301,302,303,307,308].includes(res.status)){
      const next=res.headers.get('location');await res.body?.cancel();if(!next)throw new Error('重定向缺少目标地址');
      const to=new URL(next,current).href;if(new URL(to).origin!==new URL(current).origin){headers={...headers};delete headers.Cookie;delete headers.cookie;delete headers.Authorization;}
      current=to;continue;
    }
    return {res,url:current};
  }
  throw new Error('链接重定向次数过多');
}
function mediaType(bytes) {
  if(bytes.length>=12 && bytes.subarray(4,8).toString()==='ftyp')return 'mp4';
  if(bytes.length>=4 && bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return 'mkv';
  return null;
}
async function probe(url,{signal,headers={},allowLocal=false}={}){
  const {res,url:finalUrl}=await request(url,{signal,headers:{...headers,Range:'bytes=0-4095'},allowLocal});
  if(!res.ok){await res.body?.cancel();throw new Error(res.status===403?'视频地址已过期或平台拒绝访问（403）':`视频服务器返回 ${res.status}`);}
  const reader=res.body.getReader();let chunks=[],length=0;
  try{while(length<4096){const {value,done}=await reader.read();if(done)break;chunks.push(Buffer.from(value));length+=value.length;}}finally{await reader.cancel().catch(()=>{});}
  const kind=mediaType(Buffer.concat(chunks));if(!kind)throw new Error('返回内容不是可识别的视频文件，可能需要登录或验证');
  const range=res.headers.get('content-range');const total=range?Number(range.split('/').at(-1)):Number(res.headers.get('content-length'));
  return {url:finalUrl,ext:kind,bytes:Number.isFinite(total)?total:0};
}
function findDetail(value,id){let budget=25000;function visit(v,depth){if(--budget<=0||depth>20||!v||typeof v!=='object')return null;
  if(String(v.aweme_id||v.awemeId||'')===String(id)&&v.video)return v;
  for(const x of Object.values(v)){const found=visit(x,depth+1);if(found)return found;}return null;}
  return visit(value,0);
}
function candidates(detail){
  const video=detail?.video||{}, all=[], seen=new Set();
  function add(address,rate=0,variant={}){if(!address)return;for(const url of address.url_list||[]){if(typeof url!=='string'||!/^https?:\/\//.test(url)||/playwm|watermarked/i.test(url)||seen.has(url))continue;seen.add(url);all.push({url,width:Number(address.width||variant.width||video.width||0),height:Number(address.height||variant.height||video.height||0),bitrate:Number(rate||0),bytes:Number(address.data_size||0),quality:'普通清晰版本'});}}
  for(const row of video.bit_rate||[])if(!row.is_drm_source&&!row.is_encrypt)add(row.play_addr,row.bit_rate,row);
  add(video.play_addr);add(video.play_addr_h264);add(video.play_addr_265);
  return all.sort((a,b)=>(b.width*b.height-a.width*a.height)||(b.bitrate-a.bitrate));
}
function orderCandidates(list){
 // Ignore legacy compact settings: resolution and declared quality always win.
 return [...list].sort((a,b)=>(b.width*b.height-a.width*a.height)||(b.bitrate-a.bitrate));
}
function sourceAddress(detail,line=0){const uri=detail?.video?.play_addr?.uri;if(typeof uri!=='string'||!/^[-\w]+$/.test(uri))return null;
  const u=new URL('https://www.douyin.com/aweme/v1/play/');u.search=new URLSearchParams({video_id:uri,line:String(line),ratio:'default',watermark:'0',media_type:'4',improve_bitrate:'1',is_play_url:'1'});return u.href;
}
function sourceLike(url){try{return /\/tos-[^/]+-v-[^/]+\//.test(new URL(url).pathname);}catch{return false;}}
function errorCategory(e){
  if(e.name==='TimeoutError'||/timeout|timed out|超时/i.test(e.message))return '连接超时';
  if(/403/.test(e.message))return '服务器拒绝访问（403）';
  if(/fetch failed|ENOTFOUND|ECONNRESET/.test(e.message))return '网络连接失败';
  return String(e.message||e).slice(0,180);
}
async function chooseMedia(detail,{strict=false,playbackOnly=false,signal,onStatus=()=>{},headers={},probeMedia=probe}={}){
  const diagnostics=[];let probeSignal=signal;const check=async(url,label,sourceOnly,metadata={})=>{
    canceled(signal);const attemptSignal=probeSignal;onStatus(label);
    try {const p=await probeMedia(url,{signal:attemptSignal,headers});
      if(sourceOnly&&!sourceLike(p.url)){diagnostics.push({step:label,reason:'线路仅返回普通转码版本'});return null;}
      return {...p,quality:sourceOnly?'源资源候选':'普通清晰版本',strategy:sourceOnly?'source-address':'public-playback',width:Number(p.width||metadata.width||detail.video?.width||0),height:Number(p.height||metadata.height||detail.video?.height||0),diagnostics};
    }catch(e){canceled(signal);if(!attemptSignal?.aborted)diagnostics.push({step:label,reason:errorCategory(e)});return null;}
  };
  async function race(urls,label){if(!urls.length)return null;const local=new AbortController();probeSignal=signal?AbortSignal.any([signal,local.signal]):local.signal;try{return await Promise.any(urls.map((url,i)=>check(url,label+' '+(i+1)+'/'+urls.length,true).then(r=>{if(!r)throw Error('no candidate');return r;})));}catch{canceled(signal);return null;}finally{local.abort();probeSignal=signal;}}
  const list=candidates(detail);
  if(!playbackOnly){
  const primary=Array.from({length:3},(_,line)=>sourceAddress(detail,line)).filter(Boolean);const first=await race(primary,'检查源资源线路');if(first)return first;
  // The same work may expose a source-storage URL directly in its public detail.
  // Keep exactly the same source-address and file-header checks; never downgrade strict mode.
  const sourceList=list.filter(x=>sourceLike(x.url)).slice(0,4);
  const direct=await race(sourceList.map(x=>x.url),'核验详情中的源资源');if(direct)return direct;
  const video=detail.video||{},uris=[...new Set([video.play_addr_h264?.uri,video.play_addr_265?.uri,...(video.bit_rate||[]).filter(x=>!x.is_drm_source&&!x.is_encrypt).map(x=>x.play_addr?.uri)].filter(x=>typeof x==='string'&&/^[-\w]+$/.test(x)&&x!==video.play_addr?.uri))].slice(0,2);
  for(const uri of uris){const alternate={video:{play_addr:{uri}}};const found=await race(Array.from({length:3},(_,line)=>sourceAddress(alternate,line)),'核验同作品备用源资源');if(found)return found;}
  }
  if(!strict||playbackOnly){for(let i=0;i<Math.min(8,list.length);i++){const p=await check(list[i].url,'检查清晰版本 '+(i+1)+'/'+Math.min(8,list.length),false,list[i]);if(p)return {...list[i],...p,selection:{policy:'resolution-then-bitrate',candidateCount:list.length,selectedRank:i+1,declaredWidth:list[i].width,declaredHeight:list[i].height,highestDeclaredWidth:list[0].width,highestDeclaredHeight:list[0].height,resolutionFallback:!!(list[0].width&&list[0].height&&list[i].width&&list[i].height&&list[i].width*list[i].height<list[0].width*list[0].height)}};}}
  const reasons=[...new Set(diagnostics.map(x=>x.reason))];
  const e=new Error((strict?'未取得源资源候选':'未取得可下载视频')+'：'+(reasons.join('；')||'作品详情缺少可用资源地址')+(strict?'。可保持严格模式稍后重试，或自行关闭“仅源资源”下载普通清晰版本。':''));
  e.code=strict?'SOURCE_UNAVAILABLE':'MEDIA_UNAVAILABLE';e.diagnostics=diagnostics;throw e;
}
async function downloadOnce(media,{directory,title,id,signal,onProgress=()=>{},headers={},allowLocal=false}={}){
  await fsp.mkdir(directory,{recursive:true});let file,handle;const name=safeName(title)+'_'+safeName(id||Date.now());
  for(let n=0;n<1000;n++){file=path.join(directory,`${name}${n?'_'+n:''}.${media.ext||'mp4'}`);try{handle=await fsp.open(file+'.part','wx');if(fs.existsSync(file)){await handle.close();handle=null;await fsp.unlink(file+'.part');continue;}break;}catch(e){if(e.code!=='EEXIST')throw e;}}
  if(!handle)throw new Error('无法建立下载文件');
  let written=0,prefix=Buffer.alloc(0),hash=crypto.createHash('sha256');const started=Date.now();let buffered=[],bufferedBytes=0,lastProgress=0;const flush=async()=>{if(bufferedBytes){await handle.writeFile(Buffer.concat(buffered,bufferedBytes));buffered=[];bufferedBytes=0;}};
  try{
    const {res}=await request(media.url,{signal,headers,timeout:20*60*1000,allowLocal});if(res.status!==200){await res.body?.cancel();throw new Error(`下载失败：HTTP ${res.status}`);}
    const expected=Number(res.headers.get('content-length'))||0;
    for await(const raw of res.body){canceled(signal);const chunk=Buffer.from(raw);if(prefix.length<32)prefix=Buffer.concat([prefix,chunk]).subarray(0,32);if(prefix.length>=12&&!mediaType(prefix))throw new Error('下载内容不是视频，已停止保存');
      buffered.push(chunk);bufferedBytes+=chunk.length;if(bufferedBytes>=512*1024)await flush();written+=chunk.length;hash.update(chunk);if(Date.now()-lastProgress>=200){lastProgress=Date.now();onProgress({received:written,total:expected||media.bytes||0,percent:expected?Math.min(99,Math.floor(written/expected*100)):null,speed:written/Math.max(1,(Date.now()-started)/1000)});}
    }
    await flush();onProgress({received:written,total:written,percent:99,speed:written/Math.max(1,(Date.now()-started)/1000)});
    if(!mediaType(prefix)||written<12)throw new Error('视频文件为空或格式无效');if(expected && written!==expected)throw new Error('下载不完整，请重试');if(media.bytes&&written!==media.bytes)throw new Error('下载大小与解析结果不一致，请重新解析');canceled(signal);
    await handle.close();handle=null;await fsp.rename(file+'.part',file);return {file,bytes:written,sha256:hash.digest('hex')};
  }catch(e){if(handle)await handle.close().catch(()=>{});await fsp.unlink(file+'.part').catch(()=>{});throw e;}
}
async function download(media,options={}){
  for(let attempt=0;attempt<3;attempt++){
    canceled(options.signal);
    try{return await downloadOnce(media,options);}catch(e){
      canceled(options.signal);
      const transient=/terminated|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR|socket|timeout|timed out|下载不完整|HTTP (408|429|500|502|503|504)/i.test([e.message,e.name,e.cause?.code,e.cause?.message].join(' '));
      if(!transient)throw e;
      if(attempt===2){const failure=new Error('下载连接中断，已自动重试 2 次仍未完成，请稍后重试');failure.cause=e;failure.diagnostics=[{step:'下载自动重试',reason:errorCategory(e)}];throw failure;}
      options.onProgress?.({received:0,total:media.bytes||0,percent:0,speed:0,message:'下载连接中断，准备自动重试 '+(attempt+1)+'/2'});
      await sleep(1000*(attempt+1),options.signal);
    }
  }
}
module.exports={orderCandidates,UA,parseInputs,safeName,privateAddress,validateUrl,request,probe,mediaType,findDetail,candidates,sourceAddress,sourceLike,chooseMedia,errorCategory,download,canceled,sleep,isDouyin,isKuaishou};

