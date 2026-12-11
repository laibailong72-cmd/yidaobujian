'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const pickerHistory=require('./picker-history.cjs');
const serviceLock=require('./service-lock.cjs').acquire(path.resolve(__dirname,'..','cache'));process.once('exit',()=>{try{serviceLock.release();}catch{}});
const {Studio,preflight,run:studioRun,VIDEO:videoPattern,IMAGE:imagePattern}=require('./studio.cjs');
const {Converter}=require('./convert.cjs');const converter=new Converter();

const {Automation}=require('./automation.cjs');const automation=new Automation();
const {Qianchuan}=require('./qianchuan.cjs');const qianchuan=new Qianchuan();
const compassWindow=new (require('./compass-window.cjs').CompassWindow)(path.resolve(__dirname,'..'));
const studio=new Studio(),previews=new Map();let picking=false,pickerController=null,reviewing=false,watermarkScans=0,previewEncodes=0;
const {parseInputs,probe,chooseMedia,download,UA}=require('./core.cjs');
const {resolveKuaishou}=require('./kuaishou-source.cjs');
const {Browser,edgePath}=require('./browser.cjs');const {ensureAudio}=require('./audio-source.cjs');
const sourceArtifacts=require('./source-artifacts.cjs');
const {finish:finishSource}=require('./source-auto.cjs');const sourceTemp=require('./source-temp.cjs');
const {selectionVersionFor,key,reusable,compatible,reset,samePreference,reuseAllowed,compareSize,canDownloadFallback,downloadVerified}=require('./tasks.cjs');
const ROOT=path.resolve(__dirname,'..'),CACHE=path.join(ROOT,'cache'),WORK=path.join(ROOT,'work');
for(const p of [CACHE,WORK,path.join(ROOT,'outputs')])fs.mkdirSync(p,{recursive:true});
const kuaishouCache=require('./kuaishou-cache.cjs').resourceStore(path.join(CACHE,'kuaishou-resources.json'));
const account=new (require('./account-service.cjs').AccountService)(WORK);
function tasksBusy(){return running||closing||!!compassWindow.opening||picking||reviewing||watermarkScans>0||previewEncodes>0||studio.submitting||studio.active.size||studio.jobs.some(j=>!['done','error','canceled'].includes(j.status))||automation.busy()||converter.busy()||qianchuan.busy||qianchuan.checking||qianchuan.interacting;}
const token=crypto.randomBytes(24).toString('hex'),browser=new Browser(ROOT);
let config={output:path.join(ROOT,'outputs'),strict:true,preference:'legacy-source'};try{Object.assign(config,JSON.parse(fs.readFileSync(path.join(WORK,'settings.json'),'utf8')));}catch{}
config.strict=true;config.preference='legacy-source';
let jobs=[];try{jobs=JSON.parse(fs.readFileSync(path.join(WORK,'tasks.json'),'utf8'));for(const j of jobs)if(['queued','resolving','downloading','processing'].includes(j.status)){j.status='error';j.message='上次任务中断，可点击重试';}}catch{}
for(const directory of new Set([config.output,...jobs.flatMap(j=>[j.output,j.file?path.dirname(j.file):null])].filter(Boolean)))try{sourceArtifacts.cleanup(directory);}catch(e){console.warn('旧溯源说明清理未完成：'+directory+'：'+e.message);}
let running=false,origin='',closing=false;
const {WorkPool,SerialGate}=require('./work-pool.cjs'),browserGate=new SerialGate();
const downloadPool=new WorkPool({items:()=>jobs,run:processDownload,limit:()=>require('./performance.cjs').downloadLimit(),changed:()=>{running=downloadPool.active.size>0;},failed:(j,e,signal)=>{patch(j,{status:signal.aborted?'canceled':'error',message:signal.aborted?'任务已取消':cleanError(e)});save();}});
const resolveBrowser=(url,options={})=>browserGate.run(()=>browser.resolve(url,options),options.signal);
function save(){fs.writeFileSync(path.join(WORK,'tasks.json.tmp'),JSON.stringify(jobs,null,2));fs.renameSync(path.join(WORK,'tasks.json.tmp'),path.join(WORK,'tasks.json'));}
function patch(job,fields){Object.assign(job,fields,{updated:new Date().toISOString()});}
function resultState(){return {config,jobs:jobs.map(original=>{const j={...original,canDownloadVideo:canDownloadFallback(original)};const c=converter.jobs.filter(c=>c.sourceId===j.id).at(-1);return c?{...j,compat:{id:c.id,status:c.status,percent:c.percent,message:c.message,file:c.file}}:j}),running,version:'2.10.20',root:ROOT,browserAvailable:!!edgePath()};}
function sourceOutput(dir){const value=String(dir||'').trim();if(!path.isAbsolute(value)||/^[A-Za-z]:[^\\/]/.test(value))throw Error('请选择完整的文件夹路径');const resolved=path.resolve(value);if(fs.existsSync(resolved)&&!fs.statSync(resolved).isDirectory())throw Error('保存位置必须是文件夹');return resolved;}
async function openInWindows(target){
 if(typeof target!=='string'||!path.isAbsolute(target)||!fs.statSync(target,{throwIfNoEntry:false}))throw Error('文件或目录已移动、删除，或暂时无法访问。');
 const location=Buffer.from(target,'utf8').toString('base64');
 try{
  await studioRun('powershell.exe',['-NoProfile','-STA','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'open-item.ps1'),'-EncodedPath',location],{signal:AbortSignal.timeout(12000)});
 }catch(error){
  console.error('打开本地文件失败',error.message);
  throw Error('未能打开系统窗口。请复制此路径到资源管理器：'+target);
 }
}
const {requiresLicense,TrialLease}=require('./access-policy.cjs');
const trialLease=new TrialLease(()=>account.state(),async()=>{
 downloadPool.abort();pickerController?.abort();studio.cancel();automation.cancel();converter.cancel();qianchuan.stop();
 for(const j of jobs)if(j.status==='queued')patch(j,{status:'canceled',message:'试用已到期，请激活后继续'});
 await Promise.allSettled([compassWindow.close(false),browser.close(),qianchuan.close()]);save();
});
function cleanError(e){if(e.name==='TimeoutError'||/timeout|timed out/i.test(e.message))return '连接超时，请稍后重试';if(e.name==='AbortError')return '任务已取消';if(e.message==='fetch failed')return '网络连接失败，请检查网络后重试';return String(e.message||e).slice(0,500);}
async function pump(){if(!closing)downloadPool.pump();}
async function processDownload(j,signal){let downloadDirectory=null;
  try{
   patch(j,{status:'resolving',message:'准备解析',percent:0,startedAt:new Date().toISOString(),received:0,total:0,speed:0,diagnostics:[]});save();
   j.strict=j.channel!=='download'&&!j.allowPlayback;j.preference='legacy-source';j.selectionVersion=selectionVersionFor(j.channel);
   const cached=jobs.find(x=>x.id!==j.id&&x.status==='done'&&downloadVerified(x)&&reuseAllowed(x,j)&&key(x)===key(j)&&x.file&&fs.existsSync(x.file));
   if(cached){patch(j,{status:'done',message:'已存在，直接复用已下载文件',percent:100,title:cached.title,author:cached.author,file:cached.file,bytes:cached.bytes,sha256:cached.sha256,quality:cached.quality,width:cached.width,height:cached.height,workId:cached.workId,audit:cached.audit,pipeline:cached.pipeline,rawFile:cached.rawFile,audioVerified:true,reused:true});return;}
   downloadDirectory=sourceTemp.create(CACHE,j.id);
   const output=j.output,headers={'User-Agent':UA};let media,title,id,author='',resolvedDetail=null;
   if(j.kind==='direct'){title=decodeURIComponent(new URL(j.url).pathname.split('/').at(-1)).replace(/\.[^.]+$/,'');id=j.id.slice(0,8);patch(j,{message:'校验视频直链'});media={...await probe(j.url,{signal}),quality:'视频直链',strategy:'direct'};}
   else if(j.kind==='kuaishou'){const r=await resolveKuaishou(j.url,signal,{cache:kuaishouCache,expectedWorkId:j.expectedWorkId||j.workId,onStatus:message=>patch(j,{message})});title=r.title;id=r.id;media=r.media;Object.assign(headers,r.headers);patch(j,{workId:r.id});}
   else{const r=await resolveBrowser(j.url,{signal,onStatus:message=>patch(j,{message})});if(j.expectedWorkId&&r.id!==j.expectedWorkId)throw Error('重新解析的作品编号与原记录不一致，已停止');resolvedDetail=r.detail;title=r.title;id=r.id;author=r.author;patch(j,{workId:r.id});
    const previous=jobs.find(x=>x.id!==j.id&&x.status==='done'&&downloadVerified(x)&&reuseAllowed(x,j)&&key(x)==='dy:'+r.id&&x.file&&fs.existsSync(x.file));
    if(previous){patch(j,{status:'done',message:'已存在，复用已下载文件',percent:100,title,author,file:previous.file,bytes:previous.bytes,sha256:previous.sha256,quality:previous.quality,width:previous.width,height:previous.height,audit:previous.audit,pipeline:previous.pipeline,rawFile:previous.rawFile,audioVerified:true,reused:true});return;}
    headers.Referer=r.pageUrl;patch(j,{title,author,message:'查找可下载的视频资源'});try{media=await chooseMedia(r.detail,{strict:j.strict,playbackOnly:j.channel==='download',preference:j.preference||'legacy-source',signal,headers,onStatus:message=>patch(j,{message})});}catch(e){if(signal.aborted||!/404|403|超时|网络连接失败/.test(e.message))throw e;patch(j,{message:'资源暂不可用，刷新同一作品后重试一次'});const fresh=await resolveBrowser(r.pageUrl,{signal,onStatus:message=>patch(j,{message})});if(fresh.id!==r.id)throw new Error('刷新后的作品编号不一致，已停止');try{resolvedDetail=fresh.detail;media=await chooseMedia(fresh.detail,{strict:j.strict,playbackOnly:j.channel==='download',preference:j.preference||'legacy-source',signal,headers,onStatus:message=>patch(j,{message})});}catch(last){if((last.diagnostics||[]).length&&(last.diagnostics||[]).every(d=>/404/.test(d.reason)))last.message=j.allowPlayback?'同一作品的源资源和普通清晰版均暂不可用，可稍后重试':'当前未取得源资源，可选择下载普通视频';last.diagnostics=[...(e.diagnostics||[]),{step:'刷新作品详情',reason:'已重新读取相同作品，仍未取得可用资源'},...(last.diagnostics||[])];throw last;}}}
   patch(j,{title,author,quality:media.quality,width:media.width||0,height:media.height||0,diagnostics:media.diagnostics||[],status:'downloading',message:'正在下载',percent:0,total:media.bytes||0});save();
   let result;try{result=await download(media,{directory:downloadDirectory,title,id,signal,headers,onProgress:p=>patch(j,{...p,percent:p.percent===null?null:Math.min(78,Math.floor(p.percent*.79)),message:p.message||'正在下载'})});}catch(e){if(!['douyin','kuaishou'].includes(j.kind)||signal.aborted||!/HTTP (403|404|410)/.test(e.message))throw e;patch(j,{status:'resolving',message:'下载地址失效，刷新同一作品后重试一次'});if(j.kind==='kuaishou'){const fresh=await resolveKuaishou(j.url,signal,{cache:kuaishouCache,expectedWorkId:id,onStatus:message=>patch(j,{message})});if(fresh.id!==id)throw Error('刷新后的作品编号不一致');media=fresh.media;Object.assign(headers,fresh.headers);}else{const fresh=await resolveBrowser('https://www.douyin.com/video/'+id,{signal,onStatus:message=>patch(j,{message})});if(fresh.id!==id)throw Error('刷新后的作品编号不一致');resolvedDetail=fresh.detail;media=await chooseMedia(fresh.detail,{strict:j.strict,playbackOnly:j.channel==='download',preference:j.preference||'legacy-source',signal,headers,onStatus:message=>patch(j,{message})});}patch(j,{status:'downloading',quality:media.quality,diagnostics:media.diagnostics,message:'正在重新下载'});result=await download(media,{directory:downloadDirectory,title,id,signal,headers,onProgress:p=>patch(j,{...p,percent:p.percent===null?null:Math.min(78,Math.floor(p.percent*.79)),message:p.message||'正在下载'})});}
   patch(j,{message:'检查下载音轨',percent:80});result=await ensureAudio(result,resolvedDetail,{signal,headers,onStatus:message=>patch(j,{message})});
   const raw=result;patch(j,{status:'processing',rawFile:raw.file,message:'准备直接保存下载成品',percent:82});
   result=await finishSource(raw,{id:j.id,title,workId:id,directory:output,media,jobs,signal,verifyDecode:j.channel==='download',update:p=>patch(j,{percent:Math.min(99,82+Math.floor((p.percent||0)*.17)),...(p.message?{message:p.message}:{})})});
   const audit=result.audit,comparison=compareSize(j.baseline,audit,result.bytes);
   patch(j,{...result,comparison,reportFile:null,width:audit.width,height:audit.height,status:'done',message:(media.strategy==='public-playback'?'已完成 · 普通视频直接保存':'已完成 · 原编码直接保存'),percent:100,resourceUrl:media.url,selection:media.selection||null});
  }catch(e){patch(j,{status:signal.aborted?'canceled':'error',message:signal.aborted?'任务已取消':cleanError(e),percent:0,failureCode:e.code||null,diagnostics:e.diagnostics||[]});}
  finally{if(downloadDirectory){try{sourceTemp.cleanup(CACHE,j.id);}catch(e){patch(j,{cleanupWarning:'临时文件清理未完成：'+cleanError(e)});}patch(j,{rawFile:null});}try{sourceArtifacts.cleanup(j.output);}catch(e){patch(j,{cleanupWarning:'旧说明文件清理未完成：'+cleanError(e)});}patch(j,{finishedAt:new Date().toISOString()});save();}
}
async function body(req){let text='';for await(const c of req){text+=c;if(text.length>2000000)throw new Error('内容过长，请每批最多添加 100 条');}return text?JSON.parse(text):{};}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function shutdown(){if(closing)return;closing=true;trialLease.close();downloadPool.abort();pickerController?.abort();await Promise.all([downloadPool.close(),browser.close(),studio.close(),converter.close(),automation.close(),qianchuan.close(),account.close(),compassWindow.close()]);for(const j of jobs)if(j.status==='queued')patch(j,{status:'canceled',message:'已退出工具'});await browser.close().catch(()=>{});for(let i=0;i<30&&running;i++)await new Promise(r=>setTimeout(r,100));save();try{require('./service-lock.cjs').removeInfo(CACHE,process.pid);}catch{}server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),2000).unref();}
const server=http.createServer(async(req,res)=>{
 try{
  if(req.headers.host!==new URL(origin).host)return json(res,403,{error:'无效访问地址'});
  const u=new URL(req.url,origin);
  if(['/theme.css','/ui.js','/studio.css','/studio-ui.js','/convert-ui.js','/convert-editor.css','/automation.css','/mix-editor.css','/automation-ui.js','/review-ui.js','/watermark-check-ui.js','/compass.css','/compass-ui.js'].includes(u.pathname)){res.writeHead(200,{'Content-Type':u.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});return res.end(fs.readFileSync(path.join(__dirname,u.pathname.slice(1))));}
  if(u.pathname==='/studio'&&u.searchParams.get('mode')==='mix'){res.writeHead(302,{Location:'/automation'});return res.end();}
  if(u.pathname==='/ad-manager'||u.pathname.startsWith('/api/ad-manager/')||['/ad-manager.css','/ad-manager-ui.js'].includes(u.pathname))return json(res,410,{error:'投放管理功能已移除'});
  const page={'/account':'account.html','/roi':'roi.html','/watermark-check':'watermark-check.html','/':'yidaobujian.html','/source':'index.html','/download':'index.html','/studio':'studio.html','/convert':'convert.html','/automation':'automation.html','/qianchuan':'qianchuan.html','/review':'review.html','/compass':'compass.html'}[u.pathname];
  if(page){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self'; frame-src 'self'; frame-ancestors 'self'"});return res.end(fs.readFileSync(path.join(__dirname,page)));}
  const mediaRequest=u.pathname==='/api/studio/media'&&req.method==='GET';
  if((mediaRequest?u.searchParams.get('token'):req.headers['x-tool-token'])!==token)return json(res,403,{error:'请通过 yidaobujian 启动入口重新打开工具'});
  if(req.headers.origin&&req.headers.origin!==origin)return json(res,403,{error:'不允许外部网页控制工具'});
  if(requiresLicense(req.method,u.pathname))await account.assertAllowed();
  if(mediaRequest){const f=previews.get(u.searchParams.get('id'));if(!f||!fs.existsSync(f))return json(res,404,{error:'预览已失效'});const size=fs.statSync(f).size;const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');const start=match?Number(match[1]):0,end=match&&match[2]?Math.min(Number(match[2]),size-1):size-1;if(start>end||start>=size){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}res.writeHead(match?206:200,{'Content-Type':({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.bmp':'image/bmp','.webm':'video/webm','.mov':'video/quicktime'}[path.extname(f).toLowerCase()]||'video/mp4'),'Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(match?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})});const stream=fs.createReadStream(f,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());return stream.pipe(res);}
  if(req.method==='GET'&&u.pathname==='/api/studio/draft'){let draft=null;const mode=u.searchParams.get('mode');if(!['golden','mix'].includes(mode))throw new Error('无效功能');try{draft=JSON.parse(fs.readFileSync(path.join(WORK,'studio-draft-'+mode+'.json'),'utf8'));}catch{}return json(res,200,{draft});}
  if(req.method==='GET'&&u.pathname==='/api/studio/state')return json(res,200,studio.state());
  if(req.method==='GET'&&u.pathname==='/api/convert/state')return json(res,200,converter.state());
  if(req.method==='GET'&&u.pathname==='/api/convert/draft'){
   let draft=null;
   try{
    draft=JSON.parse(fs.readFileSync(path.join(WORK,'convert-draft.json'),'utf8'));
    if(draft?.outputPathVersion!==1&&typeof draft?.output==='string'&&path.isAbsolute(draft.output.trim())){
     const prior=path.normalize(draft.output.trim()).replace(/[\\/]+$/,'').toLowerCase();
     const legacy=['一刀不','一刀不剪'].some(folder=>prior===path.join(ROOT,'outputs',folder).toLowerCase());
     if(legacy)draft.output=path.join(ROOT,'outputs','视频去重');
    }
   }catch{}
   return json(res,200,{draft});
  }
  if(req.method==='GET'&&u.pathname==='/api/automation/state')return json(res,200,automation.state());
  if(req.method==='GET'&&u.pathname==='/api/automation/draft'){let draft=null;try{draft=JSON.parse(fs.readFileSync(path.join(WORK,'automation-draft.json'),'utf8'));}catch{}return json(res,200,{draft});}
  if(req.method==='GET'&&u.pathname==='/api/qianchuan/state')return json(res,200,qianchuan.state());
  if(req.method==='GET'&&u.pathname==='/api/account/state')return json(res,200,await account.state());
  if(req.method==='GET'&&u.pathname==='/api/account/storage')return json(res,200,{...await require('./storage-info.cjs').inspect(CACHE),busy:!!tasksBusy()});
  if(u.pathname==='/api/compass/selection'){
   const selection=require('./compass-selection.cjs');
   if(req.method==='GET')return json(res,200,{items:selection.read(WORK)});
   if(req.method==='POST')return json(res,200,selection.update(WORK,await body(req)));
  }
  if(req.method==='GET'&&u.pathname==='/api/state')return json(res,200,resultState());
  if(req.method==='POST'&&u.pathname==='/api/convert/upload'){
    const filename=path.basename(String(u.searchParams.get('name')||'').replaceAll('\\','/'));
    if(!videoPattern.test(filename))throw Error('请拖入支持的视频文件');
    const dir=path.join(WORK,'convert-imports',crypto.randomUUID());fs.mkdirSync(dir,{recursive:true});
    const ext=path.extname(filename);
    const stem=path.basename(filename,ext).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,110).replace(/[. ]+$/,'')||'视频';
    const safeStem=/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem)?'_'+stem:stem;
    const file=path.join(dir,safeStem+ext.toLowerCase());let handle,bytes=0,ok=false;
    try{handle=await fsp.open(file,'wx');for await(const chunk of req){bytes+=chunk.length;if(bytes>20*1024*1024*1024)throw Error('单个视频不能超过 20 GB');if(require('./encoding.cjs').diskSpace(dir)<chunk.length+256*1024*1024)throw Error('D 盘空间不足');await handle.writeFile(chunk);}if(!bytes)throw Error('视频文件为空');ok=true;return json(res,200,{file});}finally{await handle?.close();if(!ok){await fsp.unlink(file).catch(()=>{});await fsp.rmdir(dir).catch(()=>{});}}
  }
  if(req.method!=='POST')return json(res,404,{error:'不存在的操作'});
  const data=await body(req);
  if(u.pathname==='/api/compass/open')return json(res,200,await compassWindow.open(data.board));
  if(u.pathname==='/api/watermark/preview'){
   if(previewEncodes>=2)throw Error('其他预览正在准备，请稍后重试。');
   previewEncodes++;
   try{
    const result=await require('./watermark-preview.cjs').prepare(ROOT,data.file,{force:data.force===true});
    const id=crypto.randomUUID();
    if(previews.size>100)previews.delete(previews.keys().next().value);
    previews.set(id,result.file);
    return json(res,200,{id,converted:result.converted,truncated:result.truncated,limitSeconds:result.limitSeconds});
   }catch(error){
    console.error('暗印检测预览失败',error.message);
    throw Error('无法生成网页预览，可用系统播放器打开原视频。');
   }finally{previewEncodes--;}
  }
  if(u.pathname==='/api/watermark/play'){
   const file=require('./watermark-preview.cjs').localVideo(data.file);
   try{await openInWindows(file);}catch{throw Error('系统播放器未能打开，请检查此格式的默认播放应用。');}
   return json(res,200,{ok:true});
  }
  if(u.pathname==='/api/watermark/scan'){
   watermarkScans++;
   try{return json(res,200,await require('./watermark-check.cjs').scan(ROOT,data.file));}
   finally{watermarkScans--;}
  }



  if(u.pathname==='/api/account/profile')return json(res,200,await account.update(data));
  if(u.pathname==='/api/account/activate'){const state=await account.activate(data.code);trialLease.update(state);return json(res,200,state);}
  if(u.pathname==='/api/account/clean'){if(tasksBusy())throw Error('请等待所有任务结束后再清理');const result=require('./cache-maintenance.cjs').clean(CACHE);fs.writeFileSync(path.join(CACHE,'cleanup-last.json'),JSON.stringify(result));return json(res,200,result);}
  if(u.pathname==='/api/qianchuan/files')return json(res,200,require('./qianchuan-outputs.cjs').listOutputs(ROOT,data));
  if(u.pathname==='/api/qianchuan/login')return json(res,200,await qianchuan.login());
  if(u.pathname==='/api/qianchuan/select')return json(res,200,qianchuan.selectAccount(String(data.accountId||'')));
  if(u.pathname==='/api/qianchuan/accounts')return json(res,200,await qianchuan.discover());
  if(u.pathname==='/api/qianchuan/entry-info')return json(res,200,await qianchuan.accountEntryInfo(String(data.accountId||'')));
  if(u.pathname==='/api/qianchuan/library')return json(res,200,await qianchuan.openAccount(data.accountId));
  if(u.pathname==='/api/review/check'){
   if(reviewing)return json(res,409,{error:'正在检查另一条素材，请稍后重试'});
   reviewing=true;
   try{return json(res,200,await require('./material-review.cjs').reviewMaterial(ROOT,data));}
   finally{reviewing=false;}
  }
  if(u.pathname==='/api/qianchuan/prepare')return json(res,200,await qianchuan.prepare(data.files));
  if(u.pathname==='/api/qianchuan/recheck')return json(res,200,qianchuan.recheck(data.accountId));
  if(u.pathname==='/api/qianchuan/resume')return json(res,200,qianchuan.resumeInterrupted(data.accountId));
  if(u.pathname==='/api/qianchuan/start')return json(res,200,qianchuan.start(data.ids,data.accountId));
  if(u.pathname==='/api/qianchuan/clear-records')return json(res,200,qianchuan.clearRecords());
  if(u.pathname==='/api/qianchuan/clear-invalid')return json(res,200,qianchuan.removeInvalidRecords());
  if(u.pathname==='/api/qianchuan/retry')return json(res,200,await qianchuan.retry(data.id));
  if(u.pathname==='/api/qianchuan/remove'){qianchuan.remove(data.id);return json(res,200,{ok:true});}
  if(u.pathname==='/api/qianchuan/missing'){qianchuan.acknowledgeMissing(data.id);return json(res,200,{ok:true});}
  if(u.pathname==='/api/qianchuan/stop'){qianchuan.stop();return json(res,200,{ok:true});}
  if(u.pathname==='/api/automation/draft'){const f=path.join(WORK,'automation-draft.json');fs.writeFileSync(f+'.tmp',JSON.stringify(data));fs.renameSync(f+'.tmp',f);return json(res,200,{ok:true});}
  if(u.pathname==='/api/automation/add'){if(converter.busy()||studio.submitting||studio.active.size||studio.jobs.some(j=>j.status==='queued'))throw Error('其他视频处理任务正在运行，请完成或停止后再开始');return json(res,200,await automation.add(data));}
  if(u.pathname==='/api/automation/pause'){automation.pause();return json(res,200,{ok:true});}
  if(u.pathname==='/api/automation/resume'){if(converter.busy()||studio.submitting||studio.active.size||studio.jobs.some(j=>j.status==='queued'))throw Error('其他视频处理任务正在运行');automation.resume();return json(res,200,{ok:true});}
  if(u.pathname==='/api/automation/cancel'){automation.cancel();return json(res,200,{ok:true});}
  if(['/api/automation/clear','/api/automation/records/remove'].includes(u.pathname))return json(res,200,automation.clear(data));
  if(u.pathname==='/api/automation/open'){
   const job=automation.jobs.find(job=>job.id===data.id);
   if(!job||!job.file)throw Error('成品尚未生成');
   if(!fs.statSync(job.file,{throwIfNoEntry:false})?.isFile())throw Error('成品文件已移动或删除。原位置：'+job.file);
   const directory=path.dirname(job.file);
   await openInWindows(directory);
   return json(res,200,{ok:true,directory});
  }
  if(u.pathname==='/api/convert/draft'){const f=path.join(WORK,'convert-draft.json');fs.writeFileSync(f+'.tmp',JSON.stringify(data));fs.renameSync(f+'.tmp',f);return json(res,200,{ok:true});}
  if(u.pathname==='/api/source/compat'){if(automation.busy()||studio.active.size||studio.submitting)throw Error('剪辑任务运行中，请稍后再转码');const j=jobs.find(j=>j.id===data.id);if(!j)throw Error('溯源任务不存在');return json(res,200,converter.addCompatibility(j));}
  if(u.pathname==='/api/source/compat/cancel'){const c=converter.jobs.find(c=>c.id===data.id&&c.sourceCompat);if(!c)throw Error('兼容转码任务不存在');if(c.status==='queued'){c.status='canceled';c.message='已停止';}converter.active.get(c.id)?.abort();converter.persist();return json(res,200,{ok:true});}
  if(u.pathname==='/api/convert/add'){if(automation.busy()||studio.active.size||studio.submitting||studio.jobs.some(j=>j.status==='queued'))throw Error('剪辑任务正在运行，请完成或停止后再转格式');return json(res,200,await converter.add(data));}
  if(u.pathname==='/api/convert/cancel'){converter.cancel();return json(res,200,{ok:true});}
  if(['/api/convert/clear','/api/convert/records/remove'].includes(u.pathname))return json(res,200,converter.clear(data));
  if(u.pathname==='/api/convert/open'){
   const hasResult=job=>job?.status==='done'&&typeof job.file==='string'&&fs.statSync(job.file,{throwIfNoEntry:false})?.isFile();
   const job=data.id?converter.jobs.find(item=>item.id===data.id)
       :converter.jobs.findLast(item=>!item.sourceCompat&&hasResult(item));
   if(!hasResult(job))throw Error(data.id?'该成品文件已移动或删除。':'暂无可打开的成品，请先生成视频。');
   const directory=path.dirname(job.file);
   try{
    await openInWindows(directory);
   }catch(error){
    console.error('打开视频去重成品目录失败',error.message);
    throw Error('未能打开资源管理器。成品目录：'+directory);
   }
   return json(res,200,{ok:true,directory});
  }
  if(u.pathname==='/api/studio/draft'){if(!['golden','mix'].includes(data.mode))throw new Error('无效功能');const f=path.join(WORK,'studio-draft-'+data.mode+'.json');fs.writeFileSync(f+'.tmp',JSON.stringify(data.draft));fs.renameSync(f+'.tmp',f);return json(res,200,{ok:true});}
  if(u.pathname==='/api/studio/import'){const pattern=['videos','hook'].includes(data.kind)?videoPattern:data.kind==='music'?/\.(mp3|wav|m4a|aac|flac|ogg)$/i:imagePattern;const found=[];for(let f of String(data.text||'').split(/\r?\n/)){f=f.trim().replace(/^"|"$/g,'');if(!f)continue;if(!path.isAbsolute(f))throw new Error('请填写完整路径');const stat=fs.statSync(f);if(stat.isDirectory())found.push(...fs.readdirSync(f,{withFileTypes:true}).filter(e=>e.isFile()&&pattern.test(e.name)).map(e=>path.join(f,e.name)));else if(stat.isFile()&&pattern.test(f))found.push(f);else throw new Error('素材类型不支持：'+f);}if(found.length>300)throw new Error('单次最多选择 300 个素材');if(!found.length)throw new Error('没有找到支持的素材文件');return json(res,200,{files:[...new Set(found)]});}
  if(u.pathname==='/api/studio/check'){const check=await preflight(data);return json(res,200,check.budget);}
  if(u.pathname==='/api/studio/add'){if(data.mode==='mix')throw Error('素材混剪已并入自动化混剪，请从左侧打开自动化混剪。');if(converter.busy()||automation.busy())throw Error('其他视频处理任务正在运行，请完成或停止后再剪辑');return json(res,200,await studio.add(data));}
  if(u.pathname==='/api/studio/cancel'){studio.cancel(data.id);return json(res,200,{ok:true});}
  if(['/api/studio/clear','/api/studio/records/remove'].includes(u.pathname))return json(res,200,studio.clear(data));
  if(u.pathname==='/api/studio/open'){
   const job=studio.jobs.find(job=>job.id===data.id);
   if(!job)throw Error('任务不存在');
   const directory=job.file?path.dirname(job.file):job.directory;
   await openInWindows(directory);
   return json(res,200,{ok:true,directory});
  }
  if(u.pathname==='/api/studio/preview'){if(typeof data.file!=='string'||!(videoPattern.test(data.file)||imagePattern.test(data.file))||!path.isAbsolute(data.file)||!fs.statSync(data.file).isFile())throw new Error('无效视频文件');const image=imagePattern.test(data.file);if(!image&&previewEncodes>=2)throw Error('其他预览正在准备，请稍后重试。');if(!image)previewEncodes++;try{const media=image?{file:data.file,converted:false,truncated:false}:await require('./watermark-preview.cjs').prepare(ROOT,data.file,{force:data.force===true,seconds:300});const id=crypto.randomUUID();if(previews.size>100)previews.delete(previews.keys().next().value);previews.set(id,media.file);return json(res,200,{id,type:image?'image':'video',converted:media.converted,truncated:media.truncated,limitSeconds:media.limitSeconds});}finally{if(!image)previewEncodes--;}}
  if(u.pathname==='/api/studio/thumbnail'){const file=data.file;if(typeof file!=='string'||!path.isAbsolute(file)||!videoPattern.test(file)||!fs.statSync(file).isFile())throw new Error('无效视频文件');const stat=fs.statSync(file),key=crypto.createHash('sha256').update(file+'|'+stat.size+'|'+stat.mtimeMs).digest('hex'),dir=path.join(CACHE,'thumbnails'),out=path.join(dir,key+'.jpg');fs.mkdirSync(dir,{recursive:true});if(!fs.existsSync(out)){await studioRun(path.join(ROOT,'runtime','ffmpeg.exe'),['-v','error','-y','-i',file,'-frames:v','1','-vf','scale=240:240:force_original_aspect_ratio=decrease','-threads','1',out],{signal:AbortSignal.timeout(20000)});}const id=crypto.randomUUID();if(previews.size>500)previews.delete(previews.keys().next().value);previews.set(id,out);return json(res,200,{id});}
  if(u.pathname==='/api/studio/pick'){
   if(!['videos','images','hook','music','folder','output','subtitles','text'].includes(data.kind))throw Error('选择类型不正确');
   if(picking)throw Error('已有文件选择窗口。请在任务栏打开 yidaobujian file picker，完成选择或取消。');
   picking=true;
   pickerController=new AbortController();
   const controller=pickerController;
   const timeout=AbortSignal.timeout(180000);
   const disconnect=()=>{if(!res.writableEnded)controller.abort();};
   res.once('close',disconnect);
   try{
    const signal=AbortSignal.any([controller.signal,timeout]);
    const pickerArgs=['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'picker.ps1'),'-Kind',data.kind];
    const historyFile=path.join(WORK,'picker-history.json');
    const key=pickerHistory.folderKey(req.headers.referer,origin,data.kind,data.purpose);
    const initial=pickerHistory.initialFolder(historyFile,key,data.initialPath);
    if(initial)pickerArgs.push('-InitialPath',initial);
    if(data.multiple===false)pickerArgs.push('-Single');
    let raw;
    try{raw=await studioRun('powershell.exe',pickerArgs,{signal});}
    catch(error){
     if(signal.aborted)throw error;
     console.error('文件选择器启动失败',error.message);
     throw Error('无法打开系统选择窗口，请重新点击选择按钮。');
    }
    let selected;
    try{selected=JSON.parse(raw.replace(/^\uFEFF/,''));}catch{throw Error('无法读取选择结果，请重新选择。');}
    if(!Array.isArray(selected))throw Error('系统窗口返回了无效的选择结果，请重新选择。');
    try{pickerHistory.rememberFolder(historyFile,key,data.kind,selected);}catch(error){console.error('保存选择位置失败',error.message);}
    if(data.kind==='folder'&&selected.length){
     selected=fs.readdirSync(selected[0],{withFileTypes:true})
      .filter(entry=>entry.isFile()&&videoPattern.test(entry.name))
      .map(entry=>path.join(selected[0],entry.name));
    }
    if(data.kind==='text'&&selected.length){
     const file=selected[0];
     if(typeof file!=='string'||!path.isAbsolute(file)||!/\.(srt|vtt|txt)$/i.test(file))throw Error('请选择 SRT、VTT 或 TXT 文件。');
     if(fs.statSync(file).size>420000)throw Error('字幕文件过大，请分段导入。');
     return json(res,200,{files:[file],textData:fs.readFileSync(file).toString('base64')});
    }
    return json(res,200,{files:selected});
   }catch(error){
    if(timeout.aborted)throw Error('文件选择已超时，请重新点击选择按钮。');
    if(res.destroyed)return;
    throw error;
   }finally{
    res.removeListener('close',disconnect);
    picking=false;
    pickerController=null;
   }
  }
  if(u.pathname==='/api/settings'){config={output:sourceOutput(data.output||config.output),strict:true,preference:'legacy-source'};fs.writeFileSync(path.join(WORK,'settings.json'),JSON.stringify(config,null,2));return json(res,200,{ok:true});}
  if(u.pathname==='/api/add'){
   const channel=data.multiPlatform===true?'download':'source';const inputs=parseInputs(data.text,{multiPlatform:channel==='download'});if(!inputs.length)throw new Error(data.multiPlatform===true?'请粘贴视频分享链接或视频直链。':'请粘贴抖音分享链接或视频直链。');
   const output=sourceOutput(data.output||config.output);fs.mkdirSync(output,{recursive:true});config={output,strict:true,preference:'legacy-source'};fs.writeFileSync(path.join(WORK,'settings.json'),JSON.stringify(config,null,2));
   const scoped=jobs.filter(j=>(j.channel||(j.kind==='kuaishou'?'download':'source'))===channel);
   const strict=channel==='source';
   const existing=new Set(scoped.filter(j=>reusable(j)&&(j.status!=='done'||(downloadVerified(j)))&&compatible(j,strict)&&reuseAllowed(j,{...config,channel,strict,selectionVersion:selectionVersionFor(channel)})).map(key));let added=0;let requeued=0;
   for(const x of inputs)if(!existing.has(key(x))){existing.add(key(x));const old=scoped.find(j=>key(j)===key(x)&&['error','canceled'].includes(j.status));if(old){reset(old,strict);old.output=output;old.preference=config.preference;old.selectionVersion=selectionVersionFor(channel);requeued++;added++;continue;}jobs.push({...x,channel,id:crypto.randomUUID(),title:'等待解析',status:'queued',message:'等待中',percent:0,output,strict,preference:config.preference,selectionVersion:selectionVersionFor(channel),created:new Date().toISOString()});added++;}
   save();void pump().catch(e=>console.error(cleanError(e)));return json(res,200,{added,requeued,skipped:inputs.length-added});
  }
  if(u.pathname==='/api/source/reparse'){
   const old=jobs.find(j=>j.id===data.id);if(!old||!['done','error','canceled'].includes(old.status))throw Error('请等待原任务结束后重新解析');
   const existing=jobs.find(j=>j.id!==old.id&&['queued','resolving','downloading','processing'].includes(j.status)&&(j.channel||'source')===(old.channel||'source')&&key(j)===key(old));if(existing)return json(res,200,{ok:true,id:existing.id,skipped:true});
   const job={url:old.url,kind:old.kind,channel:old.channel,id:crypto.randomUUID(),title:old.title,status:'queued',message:'等待重新解析，不复用旧文件',percent:0,output:sourceOutput(data.output||old.output||config.output),strict:true,preference:'legacy-source',forceFresh:true,selectionVersion:10,expectedWorkId:old.workId||null,baseline:old.status==='done'?{bytes:old.bytes,width:old.audit?.width,height:old.audit?.height,duration:old.audit?.duration}:null,created:new Date().toISOString()};jobs.push(job);save();void pump().catch(e=>console.error(cleanError(e)));return json(res,200,{ok:true,id:job.id});
  }
  if(u.pathname==='/api/source/download-video'){
   const old=jobs.find(j=>j.id===data.id);if(!old||!canDownloadFallback(old))throw Error('当前记录没有可选择的源资源失败任务');
   const existing=jobs.find(j=>j.id!==old.id&&['queued','resolving','downloading','processing'].includes(j.status)&&(j.channel||'source')===(old.channel||'source')&&key(j)===key(old));if(existing)return json(res,200,{ok:true,id:existing.id,skipped:true});
   const next={url:old.url,kind:old.kind,id:crypto.randomUUID(),title:old.title,status:'queued',message:'已选择下载普通视频',percent:0,output:sourceOutput(old.output||config.output),strict:false,allowPlayback:true,preference:'legacy-source',forceFresh:true,selectionVersion:10,expectedWorkId:old.workId||null,created:new Date().toISOString()};jobs.push(next);save();void pump().catch(e=>console.error(cleanError(e)));return json(res,200,{ok:true,id:next.id});
  }
  const inChannel=j=>!data.channel||(j.channel||(j.kind==='kuaishou'?'download':'source'))===data.channel;
  if(u.pathname==='/api/retry'){for(const j of jobs)if(['error','canceled'].includes(j.status)&&inChannel(j)&&(!data.id||j.id===data.id)){reset(j,j.channel!=='download'&&!j.allowPlayback);j.preference='legacy-source';j.selectionVersion=selectionVersionFor(j.channel);}save();void pump();return json(res,200,{ok:true});}
  if(u.pathname==='/api/cancel'){downloadPool.abort(j=>inChannel(j)&&(!data.id||data.id===j.id));for(const j of jobs)if(j.status==='queued'&&inChannel(j)&&(!data.id||j.id===data.id))patch(j,{status:'canceled',message:'任务已取消'});save();return json(res,200,{ok:true});}
  if(u.pathname==='/api/login'){if(running)throw new Error('请先停止任务，再打开登录窗口，完成后重试。');return json(res,200,await browser.login());}
  if(u.pathname==='/api/reports')return json(res,200,{ok:true,disabled:true,message:'溯源仅保存视频成品，不再生成附带文件夹。'});
  if(u.pathname==='/api/open'){
   const job=data.id?jobs.find(job=>job.id===data.id):null;
   if(data.id&&!job)throw Error('下载记录不存在');
   const directory=job?.file?path.dirname(job.file):config.output;
   if(!data.id)fs.mkdirSync(directory,{recursive:true});
   await openInWindows(directory);
   return json(res,200,{ok:true,directory});
  }
  if(u.pathname==='/api/clear'){jobs=jobs.filter(j=>!inChannel(j)||(data.completedOnly?j.status!=='done':['queued','resolving','downloading','processing'].includes(j.status)));save();return json(res,200,{ok:true});}
  if(u.pathname==='/api/quit'){json(res,200,{ok:true});void shutdown();return;}
  json(res,404,{error:'不存在的操作'});
 }catch(e){json(res,400,{error:cleanError(e)});}
});
require('./cache-maintenance.cjs').schedule(CACHE,()=>running||closing||picking||studio.submitting||studio.active.size||studio.jobs.some(j=>!['done','error','canceled'].includes(j.status))||automation.busy()||converter.busy()||qianchuan.busy||qianchuan.checking||qianchuan.interacting);
server.listen(0,'127.0.0.1',()=>{origin='http://127.0.0.1:'+server.address().port;const info={pid:process.pid,created:new Date().toISOString(),url:origin+'/#'+token,port:server.address().port,token};fs.writeFileSync(path.join(CACHE,'service.json'),JSON.stringify(info));console.log('工具已启动：'+origin);void account.state().then(state=>trialLease.update(state)).catch(()=>{});});
process.on('SIGTERM',()=>void shutdown());process.on('SIGINT',()=>void shutdown());


