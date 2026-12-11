'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {run,inspect,ROOT,VIDEO}=require('./studio.cjs'),encoding=require('./encoding.cjs'),{saveReport}=require('./reports.cjs');
const {cpuThreads}=require('./performance.cjs');
const FF=path.join(ROOT,'runtime','ffmpeg.exe'),FP=path.join(ROOT,'runtime','ffprobe.exe');
const defaults=()=>[24,25,29.97,50,59.94,24,25,50,59.94,29.97].map((fps,i)=>({enabled:true,fps,resolution:'auto',width:1080,height:1920,bitrate:8000,maxrate:12000,audio:[192,192,320,192,160,128,160,192,320,160][i],sample:[44100,48000,44100,48000,48000,48000,44100,48000,48000,44100][i],volume:100,speed:'balanced'}));
function integer(v,min,max,label){v=Number(v);if(!Number.isInteger(v)||v<min||v>max)throw Error(label+'需为 '+min+'–'+max);return v;}
function validate(d){const batchOptions=parseBatchOptions(d.batchOptions);const output=require('./storage.cjs').output(d.output);if(!['mov','mp4'].includes(d.format))throw Error('请选择 MOV 或 MP4');if(!Array.isArray(d.profiles)||d.profiles.length>10)throw Error('最多 10 套配置');let profiles=d.profiles.map((p,i)=>({...p,index:i+1})).filter(p=>p.enabled).map(p=>{if(p.fps!=='source'&&![24,25,29.97,30,50,59.94,60].includes(Number(p.fps)))throw Error('帧率不支持');const width=integer(p.width,64,3840,'宽度'),height=integer(p.height,64,3840,'高度');if(width%2||height%2)throw Error('宽高必须为偶数');const bitrate=integer(p.bitrate,100,100000,'目标码率'),maxrate=integer(p.maxrate,100,150000,'最大码率');if(maxrate<bitrate)throw Error('最大码率不能小于目标码率');if(![44100,48000].includes(Number(p.sample)))throw Error('采样率不支持');return{index:p.index,fps:p.fps==='source'?'source':Number(p.fps),width,height,resolution:['auto','custom','source'].includes(p.resolution)?p.resolution:'auto',bitrate,maxrate,audio:integer(p.audio,64,320,'音频码率'),sample:Number(p.sample),volume:integer(p.volume,0,200,'音量'),speed:['fast','balanced','quality'].includes(p.speed)?p.speed:'balanced'};});if(!profiles.length)throw Error('请至少启用一套配置');if(batchOptions){const size=frameSizes[batchOptions.aspect];const first={...profiles[0],resolution:size?'custom':'source',...(size?{width:size[0],height:size[1]}:{})};profiles=Array.from({length:batchOptions.copies},(_,i)=>({...first,index:i+1}));}if(!Array.isArray(d.groups)||!d.groups.length||d.groups.length>20)throw Error('请选择 1–20 个素材分类');let count=0;const groups=d.groups.map((g,i)=>{if(!Array.isArray(g.files)||!g.files.length||g.files.length>300)throw Error('每类请选择 1–300 个视频');const files=[...new Set(g.files)].map(f=>{if(typeof f!=='string'||!path.isAbsolute(f)||!VIDEO.test(f)||!fs.statSync(f).isFile())throw Error('无效视频：'+f);return f;});count+=files.length*profiles.length;const groupId=typeof g.id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(g.id)?g.id:undefined;return{id:groupId,name:String(g.name||('分类'+(i+1))).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,50)||'素材',files};});if(count>3000)throw Error('单批最多 3000 条成品');return{output,format:d.format,randomFirst:!batchOptions&&!!d.randomFirst,accelerate:d.accelerate!==false,profiles,groups,count,batchOptions};}
const frameSizes = {portrait:[1080,1920],landscape:[1920,1080],square:[1080,1080],standard:[1440,1080],portrait34:[1080,1440]};
const modeLabels={variant:'裂变去重',creative:'二创变体',watermark:'暗水印处理',remux:'指纹修改',resize:'仅调整比例'};
function parseBatchOptions(values) {
 if(values===undefined)return null;
 if(!values||!Object.hasOwn(modeLabels,values.mode))throw Error('请选择有效的处理模式');
 const pick=(key,choices,fallback)=>choices.includes(values[key])?values[key]:fallback;
 const val=(key,min,max,fallback)=>{
   const n=Number(values[key]??fallback);
   if(!Number.isFinite(n)||n<min||n>max)throw Error('处理参数超出范围：'+key);
   return n;
 };
 const mode=values.mode;
 const concurrency=String(values.concurrency??'auto');
 const creative=mode==='creative';
 const hookFolder=creative&&values.useHook?String(values.hookFolder||'').trim():'';
 if(creative&&values.useHook&&(!path.isAbsolute(hookFolder)||!fs.statSync(hookFolder,{throwIfNoEntry:false})?.isDirectory()))throw Error('请选择有效的钩子文件夹');
 const captions=creative&&values.useCaption?String(values.captionLines||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean):[];
 if(creative&&values.useCaption&&(!captions.length||captions.length>50||captions.some(line=>[...line].length>30)))throw Error('请填写 1–50 行字幕，每行最多 30 字');
 return {
  mode, hookFolder, captions, reduceTone:mode==='watermark'&&values.reduceTone===true, concurrency:['1','2'].includes(concurrency)?Number(concurrency):0, copies:mode==='resize'?1:integer(values.copies??1,1,50,'每条生成份数'),
  aspect:mode==='remux'?'source':pick('aspect',['source',...Object.keys(frameSizes)],'source'),
  fit:pick('fit',['blur','cover'],'blur'),
  preset:pick('preset',['fast','balanced','quality'],'balanced'),
  method:pick('method',['auto','manual'],'auto'),
  tendency:pick('tendency',['quality','difference'],'quality'),
  strength:integer(values.strength??2,1,3,'处理强度'),
  trimStart:creative?val('trimStart',0,10,0):0,
  trimEnd:creative?val('trimEnd',0,10,0):0,
  speed:creative?val('speed',.8,1.25,1):1,
  style:creative?pick('style',['natural','warm','clear'],'natural'):'natural',
  fade:creative?val('fade',0,2,0):0,
  brightness:val('brightness',0,12,2),
  saturation:val('saturation',0,30,8),
  crop:val('crop',0,8,1),
 };
}
function chooseEdit(settings, duration) {
 if(!settings)return null;
 const vary=['variant','creative'].includes(settings.mode);
 const factor=settings.strength*(settings.tendency==='quality'?.65:1);
 const range=settings.method==='manual'?settings:{crop:.55*factor,brightness:1.8*factor,saturation:5*factor};
 const random=()=>crypto.randomInt(1001)/1000;
 const crop=vary&&settings.fit==='cover'?range.crop*random():0;
 const brightness=vary?range.brightness*(random()*2-1)/100:0;
 const saturation=vary?range.saturation*(random()*2-1)/100:0;
 const kept=duration-settings.trimStart-settings.trimEnd;
 if(kept<.2)throw Error('裁剪后时长过短，请减小裁剪秒数');
 return {...settings,crop,brightness,saturation,kept,duration:kept/settings.speed};
}
function publishResult(staged,j) {
 for(let n=0;;n++){
   const file=path.join(j.directory,j.basename+(n?'_'+n:'')+'.'+j.format);
   try{require('./publish.cjs').publish(staged,file);return file;}
   catch(e){if(e.code!=='EEXIST')throw e;}
 }
}
async function rewriteContainer(j, signal, update, source, staged) {
 const args=['-v','error','-y','-i',j.input,'-map','0:v:0','-map','0:a?','-map_metadata','-1','-map_chapters','-1','-c','copy','-metadata','comment=yidaobujian '+j.id];
 if(['mp4','mov','m4v'].includes(j.format))args.push('-movflags','+faststart','-f',j.format==='mov'?'mov':'mp4');
 update({percent:20,message:'正在重新封装'});
 await run(FF,[...args,staged],{signal});
 const out=await inspect(staged,signal);
 if(out.width!==source.width||out.height!==source.height||out.audio!==source.audio||Math.abs(out.duration-source.duration)>.35)throw Error('重新封装后的视频规格不一致');
 signal.throwIfAborted();
 const file=publishResult(staged,j);
 return {file,duration:out.duration,width:out.width,height:out.height,encoder:'原始音视频流',message:'已完成 · 重新封装'};
}
function editFilters(edit) {
 if(!edit)return [];
 const filters=[];
 if(edit.crop>0)filters.push('crop=trunc(iw*'+(1-edit.crop/50)+'/2)*2:trunc(ih*'+(1-edit.crop/50)+'/2)*2');
 if(edit.brightness||edit.saturation||edit.style==='clear'){
   filters.push('eq=brightness='+edit.brightness+':saturation='+(1+edit.saturation+(edit.style==='clear'?.12:0))+':contrast='+(edit.style==='clear'?1.04:1));
 }
 if(edit.style==='warm')filters.push('colorbalance=rs=.025:bs=-.025');
 if(edit.mode==='watermark'&&edit.preset!=='fast'){
   filters.push('format=yuv420p','deblock=filter=weak:block=8:alpha=0.045:beta=0.03:gamma=0.03:delta=0.03:planes=1');
   if(edit.preset==='quality')filters.push('hqdn3d=1.2:0.9:2:1.5');
 }
 return filters;
}
function fades(edit,type) {
 if(!edit?.fade)return '';
 const duration=Math.min(edit.fade,edit.duration/2);
 return ','+type+'=t=in:st=0:d='+duration+','+type+'=t=out:st='+(edit.duration-duration)+':d='+duration;
}
function creativeOutput(j,m,temp,args,filters,scale){
 let video='v', audio=m.audio?'a':null;
 const edit=j.edit;
 if(j.caption){
   fs.writeFileSync(path.join(temp,'caption.txt'),j.caption,'utf8');
   const esc=file=>file.replaceAll('\\','/').replaceAll(':','\\:').replaceAll("'","\\'");
   const font=esc(path.join(process.env.WINDIR||'C:/Windows','Fonts','msyh.ttc'));
   const caption=esc(path.join(temp,'caption.txt'));
   filters+=";[v]drawtext=fontfile='"+font+"':textfile='"+caption+"':expansion=none:fontcolor=white:fontsize=h/26:borderw=2:x=(w-text_w)/2:y=h/4[caption]";
   video='caption';
 }
 const hook=j.hook;
 if(hook){
   args.push('-i',hook.file);
   filters+=';[1:v]trim=duration='+hook.seconds+',setpts=PTS-STARTPTS,'+scale+'[hook_video];['+video+']setsar=1[body_video];[hook_video][body_video]concat=n=2:v=1:a=0[joined_video]';
   video='joined_video';
   if(m.audio||hook.audio){
     function normalizedAudio(input,seconds,label){
       return (input?'['+input+']aresample=48000,aformat=channel_layouts=stereo,apad':'anullsrc=r=48000:cl=stereo')+',atrim=duration='+seconds+',asetpts=PTS-STARTPTS['+label+']';
     }
     filters+=';'+normalizedAudio(hook.audio?'1:a:0':null,hook.seconds,'hook_audio')+';'+normalizedAudio(audio,edit.duration,'body_audio')+';[hook_audio][body_audio]concat=n=2:v=0:a=1[joined_audio]';
     audio='joined_audio';
   }
 }
 return {filters,video,audio};
}
async function loadHooks(settings,signal){
 if(!settings?.hookFolder)return [];
 const files=fs.readdirSync(settings.hookFolder,{withFileTypes:true})
   .filter(entry=>entry.isFile()&&VIDEO.test(entry.name)).map(entry=>path.join(settings.hookFolder,entry.name)).sort();
 if(!files.length||files.length>100)throw Error('钩子文件夹需包含 1–100 条视频');
 const hooks=[];
 for(const file of files){
   const info=await inspect(file,signal);
   if(info.duration<.2)throw Error('钩子视频过短：'+path.basename(file));
   hooks.push({file,seconds:Math.min(3,info.duration),audio:info.audio});
 }
 return hooks;
}
const rate=p=>p.fps===29.97?'30000/1001':p.fps===59.94?'60000/1001':String(p.fps);
async function render(j,signal,update){if(j.sourceCompat)return require("./source-compat.cjs").render(j,signal,update);const started=Date.now(),p=j.profile,m=await inspect(j.input,signal);let [w,h]=p.resolution==='custom'?[p.width,p.height]:p.resolution==='source'?[Math.ceil(m.width/2)*2,Math.ceil(m.height/2)*2]:m.width>m.height?[1920,1080]:[1080,1920];const temp=path.join(ROOT,'cache','convert',j.id);fs.mkdirSync(temp,{recursive:true});fs.mkdirSync(j.directory,{recursive:true});const staged=path.join(temp,'result.'+j.format);let sampleAt=null,codec='libx264',rescued=false;
try{if(j.edit?.mode==='remux')return await rewriteContainer(j,signal,update,m,staged);if(j.accelerate)codec=(await encoding.encoder(FF,run,{quality:'auto',performance:'auto'},signal)).codec;const preserveTiming=p.fps==='source'&&!j.randomFirst;const fps=p.fps==='source'?'30':rate(p),frame=1/(p.fps===29.97?30000/1001:p.fps===59.94?60000/1001:Number(fps)||30);if(j.randomFirst){sampleAt=Math.random()*Math.max(0,m.duration-.1);await run(FF,['-v','error','-y','-ss',String(sampleAt),'-i',j.input,'-frames:v','1','-threads','1',path.join(temp,'first.png')],{signal});if(!fs.existsSync(path.join(temp,'first.png'))){sampleAt=0;await run(FF,['-v','error','-y','-i',j.input,'-frames:v','1','-threads','1',path.join(temp,'first.png')],{signal});}}
const args=['-v','error','-xerror','-y','-filter_complex_threads','2','-progress','pipe:1','-i',j.input];if(j.randomFirst)args.push('-loop','1','-framerate',fps,'-i',path.join(temp,'first.png'));
const scale=`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,${preserveTiming?'':'fps='+fps+','}format=yuv420p`;
const edit=j.edit;
let filters;
if(edit){
 const pre=['trim=start='+edit.trimStart+':duration='+edit.kept,'setpts=(PTS-STARTPTS)/'+edit.speed,...editFilters(edit)].join(',');
 if(edit.fit==='blur'&&Math.abs(m.width/m.height-w/h)>.01){
   filters='[0:v]'+pre+'[prepared];[prepared]split=2[fg][bg];'+
      '[bg]scale='+w+':'+h+':force_original_aspect_ratio=increase,crop='+w+':'+h+',boxblur=16:2[back];'+
      '[fg]scale='+w+':'+h+':force_original_aspect_ratio=decrease[front];'+
      '[back][front]overlay=(W-w)/2:(H-h)/2,setsar=1'+(preserveTiming?'':',fps='+fps)+',format=yuv420p'+fades(edit,'fade')+'[v]';
 }else {
   const framing=edit.fit==='cover'?'scale='+w+':'+h+':force_original_aspect_ratio=increase,crop='+w+':'+h:scale;
   filters='[0:v]'+pre+','+framing+(edit.fit==='cover'?',setsar=1'+(preserveTiming?'':',fps='+fps)+',format=yuv420p':'')+fades(edit,'fade')+'[v]';
 }
 if(m.audio){
   const frequency=edit.tone?.peakHz;
   const notch=Number.isFinite(frequency)&&frequency>=17000&&frequency<=19500?',aresample=48000,bandreject=f='+frequency+':t=h:w=280:r=f64,bandreject=f='+frequency+':t=h:w=280:r=f64':'';
   filters+=';[0:a]atrim=start='+edit.trimStart+':duration='+edit.kept+',asetpts=PTS-STARTPTS,atempo='+edit.speed+',volume='+p.volume/100+notch+fades(edit,'afade')+'[a]';
 }
}else{
 let legacy='[0:v]setpts=PTS-STARTPTS,'+scale+'[base]';
 if(j.randomFirst)legacy+=';[1:v]'+scale+',trim=duration='+frame+',setpts=PTS-STARTPTS[head];[head][base]concat=n=2:v=1:a=0[v]';
 else legacy+=';[base]null[v]';
 if(m.audio)legacy+=';[0:a]asetpts=PTS-STARTPTS,volume='+p.volume/100+(j.randomFirst?',adelay='+Math.round(frame*p.sample)+'S:all=1':'')+'[a]';
 filters=legacy;
}

const output=creativeOutput(j,m,temp,args,filters,scale);args.push('-filter_complex',output.filters,'-map','['+output.video+']');if(output.audio)args.push('-map','['+output.audio+']');
if(j.edit?.mode==='watermark')args.push('-map_metadata','-1','-map_metadata:s','-1');
function video(c){const preset=c==='libx264'?['-preset',({fast:'ultrafast',balanced:'veryfast',quality:'medium'})[p.speed]]:c==='h264_nvenc'?['-preset',p.speed==='quality'?'p6':p.speed==='fast'?'p2':'p4']:c==='h264_qsv'?['-preset','fast']:['-quality','balanced'];return['-c:v',c,...preset,...(p.speed==='quality'&&c==='libx264'?['-crf','17']:p.speed==='quality'&&c==='h264_nvenc'?['-rc','vbr','-cq','17','-b:v','0']:['-b:v',p.bitrate+'k']),'-maxrate',p.maxrate+'k','-bufsize',p.maxrate*2+'k','-threads',String(cpuThreads({workers:j.workers||1})),'-pix_fmt','yuv420p',...(preserveTiming?['-fps_mode:v','passthrough','-enc_time_base:v','filter']:['-r',fps]),'-c:a','aac','-b:a',p.audio+'k','-ar',String(p.sample),'-ac','2','-movflags','+faststart',staged];}
const options={signal,onLine:s=>{const match=/out_time_us=(\d+)/.exec(s);if(match)update({percent:Math.min(92,Math.round(Number(match[1])/1e6/((j.edit?.duration??(m.duration+frame))+(j.hook?.seconds||0))*90)),message:'正在转码 · '+encoding.LABEL[codec]});}};
const encodeStarted=Date.now();try{await run(FF,[...args,...video(codec)],options);}catch(e){if(signal.aborted||codec==='libx264')throw e;codec='libx264';rescued=true;update({message:'显卡编码失败，切换 CPU 重新处理'});await run(FF,[...args,...video(codec)],options);}
const encodeMs=Date.now()-encodeStarted;update({percent:94,message:'检查成品信息'});const result=JSON.parse(await run(FP,['-v','error','-show_streams','-show_format','-of','json',staged],{signal}));const v=result.streams.find(s=>s.codec_type==='video'),a=result.streams.find(s=>s.codec_type==='audio'),duration=Number(result.format.duration),expected=(j.edit?.duration??(m.duration+(j.randomFirst?frame:0)))+(j.hook?.seconds||0);if(v?.width!==w||v?.height!==h||v.codec_name!=='h264'||Math.abs(duration-expected)>.3||Boolean(a)!==Boolean(output.audio)||(a&&Number(a.sample_rate)!==p.sample))throw Error('成品规格校验失败');if(signal.aborted)throw Error('已停止');const file=publishResult(staged,j);
let warning='';try{await saveReport(file,{tool:'yidaobujian',version:'2.2.0',feature:j.edit?modeLabels[j.edit.mode]:'完整视频转格式',input:j.input,profile:p,edit:j.edit,hook:j.hook,caption:j.caption,encoder:codec,cpuFallback:rescued,randomFrameTime:sampleAt,addedSeconds:j.randomFirst?frame:0,width:w,height:h,duration,created:new Date().toISOString()});}catch(e){warning='；附带记录保存失败';}return{file,duration,width:w,height:h,timings:{encodeMs,totalMs:Date.now()-started},encoder:encoding.LABEL[codec],message:'已完成'+(j.edit?.mode==='watermark'?' · 元数据已清理'+(j.edit.preset!=='fast'?' · 已去块':'')+(j.edit.preset==='quality'?' · 已轻度降噪':'')+(j.edit.tone?.peakHz?' · 已衰减 '+j.edit.tone.peakHz+' Hz':j.edit.reduceTone?(j.edit.tone?.checked?' · 未检出明显窄带峰':' · 音频样本不足'):''):'')+warning};
}finally{if(path.dirname(path.resolve(temp))===path.resolve(ROOT,'cache','convert'))fs.rmSync(temp,{recursive:true,force:true});}}
async function filterIdenticalFiles(files,signal){
 const sizes=new Map(), hashes=new Map(), unique=[];
 async function digest(file){
   const hash=crypto.createHash('sha256');
   for await(const chunk of fs.createReadStream(file,{signal}))hash.update(chunk);
   return hash.digest('hex');
 }
 for(const file of files){
   signal.throwIfAborted();
   const size=fs.statSync(file).size;
   const first=sizes.get(size);
   if(!first){sizes.set(size,file);unique.push(file);continue;}
   let known=hashes.get(size);
   if(!known){known=new Set([await digest(first)]);hashes.set(size,known);}
   const id=await digest(file);
   if(!known.has(id)){known.add(id);unique.push(file);}
 }
 return unique;
}
class Converter{constructor({jobFile='convert-jobs.json',renderJob=render}={}){this.renderJob=renderJob;this.file=path.join(ROOT,'work',jobFile);this.jobs=[];this.active=new Map();try{this.jobs=JSON.parse(fs.readFileSync(this.file,'utf8'));this.jobs.forEach(j=>{if(!['done','error','canceled'].includes(j.status))Object.assign(j,{status:'error',message:'上次任务中断，请重新开始'});});}catch{}}busy(){return !!this.checker||this.active.size>0||this.jobs.some(j=>j.status==='queued');}persist(){fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.jobs));fs.renameSync(this.file+'.tmp',this.file);}state(){return{jobs:this.jobs,checking:!!this.checker,active:this.active.size,defaults:defaults(),sourceTimingSupported:true,output:path.join(ROOT,'outputs','视频去重'),limit:this.limit||1};}async add(d){if(this.busy())throw Error('已有转格式任务，请等待或停止');const b=validate(d);this.checker=new AbortController();try{let skipped=0;if(d.skipIdentical===true){for(const group of b.groups){const unique=await filterIdenticalFiles(group.files,this.checker.signal);skipped+=group.files.length-unique.length;group.files=unique;}}const infos=new Map(),tones=new Map();let seconds=0;for(const g of b.groups)for(const f of g.files){const m=await inspect(f,AbortSignal.any([this.checker.signal,AbortSignal.timeout(20000)]));if(!Number.isFinite(m.duration)||m.duration<.1)throw Error('素材时长无效');infos.set(f,m);if(b.batchOptions?.reduceTone&&m.audio&&!tones.has(f))tones.set(f,await require('./watermark-signal.cjs').detectAudioTone(ROOT,f,m.duration,this.checker.signal));seconds+=m.duration;}const hooks=await loadHooks(b.batchOptions,this.checker.signal);if(hooks.length)seconds+=b.groups.reduce((sum,g)=>sum+g.files.length,0)*Math.max(...hooks.map(h=>h.seconds));const required=seconds*b.profiles.reduce((s,p)=>s+(p.maxrate+p.audio)*125,0)*2+512*1024*1024;require('./storage.cjs').budget(path.join(ROOT,'cache','convert'),[{path:b.output,bytes:required/2}],Math.max(...[...infos.values()].map(m=>m.duration))*Math.max(...b.profiles.map(p=>(p.maxrate+p.audio)*125))*4+512*1024*1024);if(this.checker.signal.aborted)throw Error('已停止');this.limit=b.batchOptions?.concurrency||require('./performance.cjs').renderLimit();const batch=Date.now()+'_'+crypto.randomBytes(3).toString('hex');const jobs=[];for(const [i,g]of b.groups.entries())for(const input of g.files)for(const profile of b.profiles){const inputDuration=infos.get(input).duration;let edit;try{edit=chooseEdit(b.batchOptions,inputDuration);if(edit&&tones.has(input))edit.tone=tones.get(input);}catch(e){throw Error(path.basename(input)+'：'+e.message);}const hook=hooks.length?hooks[jobs.length%hooks.length]:null;const captions=b.batchOptions?.captions||[];const caption=captions.length?captions[jobs.length%captions.length]:'';jobs.push({id:crypto.randomUUID(),batch,workers:this.limit,groupId:g.id,input,inputDuration,profile,edit,hook,caption,format:edit?.mode==='remux'?path.extname(input).slice(1).toLowerCase():b.format,randomFirst:b.randomFirst,accelerate:b.accelerate,directory:path.join(b.output,batch,(i+1)+'_'+g.name),basename:path.basename(input,path.extname(input)).slice(0,80)+(edit?'_'+modeLabels[edit.mode]+'_'+profile.index:'_配置'+profile.index),name:g.name,status:'queued',percent:0,message:'等待处理'});}this.jobs.push(...jobs);this.persist();this.pump();return{count:b.count-skipped*b.profiles.length,skipped,limit:this.limit};}finally{this.checker=null;}}pump(){if(this.closing)return;while(this.active.size<(this.limit||1)){const j=this.jobs.find(j=>j.status==='queued');if(!j)break;const c=new AbortController();this.active.set(j.id,c);j.status='running';this.renderJob(j,c.signal,p=>Object.assign(j,p)).then(p=>Object.assign(j,p,{status:'done',percent:100})).catch(e=>Object.assign(j,{status:c.signal.aborted?'canceled':'error',message:c.signal.aborted?'已停止':e.message})).finally(()=>{this.active.delete(j.id);this.persist();this.pump();});}}cancel(){this.checker?.abort();for(const j of this.jobs)if(j.status==='queued')Object.assign(j,{status:'canceled',message:'已停止'});for(const c of this.active.values())c.abort();this.persist();}async close(){this.closing=true;this.cancel();while(this.active.size)await new Promise(r=>setTimeout(r,100));}clear(data){return require('./record-cleanup.cjs').removeEndedRecords(this,data,job=>!job.sourceCompat);}}
Converter.prototype.addCompatibility=function(source){
 if(this.busy())throw Error('已有转码任务，请等待完成后再生成兼容版');
 if(source.status!=='done'||!source.file||!fs.existsSync(source.file))throw Error('原片不存在或尚未完成下载');
 const previous=this.jobs.find(j=>j.sourceId===source.id&&j.uploadBitrateVerified===true&&j.status==='done'&&j.file&&fs.existsSync(j.file));
 if(previous)return {id:previous.id,reused:true};
 const job={id:crypto.randomUUID(),sourceCompat:true,sourceId:source.id,input:source.file,directory:path.join(path.dirname(source.file),'兼容版'),basename:path.basename(source.file,path.extname(source.file))+'_兼容版',name:source.title||'溯源兼容版',format:'mp4',status:'queued',percent:0,message:'等待兼容转码'};
 this.limit=1;this.jobs.push(job);this.persist();this.pump();return {id:job.id};
};
module.exports={Converter,defaults,validate,render,rate};
