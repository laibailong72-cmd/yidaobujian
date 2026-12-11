'use strict';
// Source outputs preserve the input video codec family. The separate upload
// compatibility converter keeps its explicit H.264 contract.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {run,ROOT}=require('./studio.cjs'),{publish}=require('./publish.cjs'),{supported}=require('./source-compat.cjs');
const FF=path.join(ROOT,'runtime','ffmpeg.exe'),FP=path.join(ROOT,'runtime','ffprobe.exe'),detected=new Map();
const cpuThreads=()=>Math.min(4,Math.max(1,Math.floor(os.availableParallelism()/2)));
function family(video){if(!['h264','hevc'].includes(video.codec_name))throw Error('当前源视频编码为 '+video.codec_name+'，暂不自动转换编码类型；请选择兼容转码处理');return video.codec_name;}
function pixels(video){const ten=/10|p010/.test(video.pix_fmt||'');if(ten&&video.codec_name!=='hevc')throw Error('此视频为高位深 H.264，暂不自动降低位深');return ten?'yuv420p10le':'yuv420p';}
function profile(codec,video){
 const kind=family(video),cpu=kind==='hevc'?'libx265':'libx264',threads=String(cpuThreads());
 if(![cpu,kind+'_nvenc',kind+'_qsv',kind+'_amf'].includes(codec))throw Error('编码器与原视频编码类型不匹配');
 let args,label;
 if(codec.endsWith('_nvenc')){args=['-preset','p2','-rc','vbr','-cq','17','-b:v','0','-spatial-aq','1'];label='NVIDIA 显卡加速';}
 else if(codec.endsWith('_qsv')){args=['-preset','veryfast','-global_quality','17'];label='Intel 显卡加速';}
 else if(codec.endsWith('_amf')){args=['-quality','speed','-rc','cqp','-qp_i','17','-qp_p','19'];label='AMD 显卡加速';}
 else if(kind==='hevc'){args=['-preset','veryfast','-crf','18','-x265-params','pools='+threads+':frame-threads=2:log-level=error'];label='CPU · H.265';}
 else{args=['-preset','veryfast','-crf','18'];label='CPU · H.264';}
 return{codec,label,args:['-c:v',codec,...args,'-threads',threads],cpu};
}
async function encoder(video,signal){
 const kind=family(video),pixel=pixels(video),key=kind+':'+pixel;
 if(!detected.has(key))detected.set(key,(async()=>{
  for(const codec of [kind+'_nvenc',kind+'_qsv',kind+'_amf'])try{
   const enc=profile(codec,video);
   await run(FF,['-v','error','-nostdin','-f','lavfi','-i','color=s=640x360:r=30','-frames:v','2',...enc.args,'-pix_fmt',pixel,'-f','null','-'],{signal:AbortSignal.timeout(5000)});return codec;
  }catch{}
  return kind==='hevc'?'libx265':'libx264';
 })());
 const codec=await detected.get(key);if(signal?.aborted)throw Error('任务已取消');return profile(codec,video);
}
async function metadata(file,signal){return JSON.parse(await run(FP,['-v','error','-show_streams','-show_format','-of','json',file],{signal}));}
async function render(j,signal,update=()=>{},options={}){
 if(signal?.aborted)throw Error('任务已取消');const started=Date.now(),timings={};let t=Date.now();
 const raw=await metadata(j.input,signal),iv=supported(raw),kind=family(iv),pixel=pixels(iv),ia=raw.streams.find(s=>s.codec_type==='audio');
 const rotation=Math.abs(Number(iv.side_data_list?.find(s=>s.rotation!==undefined)?.rotation||iv.tags?.rotate||0)),swapped=rotation%180===90;
 const info={width:swapped?iv.height:iv.width,height:swapped?iv.width:iv.height,duration:Number(raw.format.duration)},width=Math.ceil(info.width/2)*2,height=Math.ceil(info.height/2)*2;
 timings.inputProbeMs=Date.now()-t;
 const temp=path.join(ROOT,'cache','source-compat',j.id),staged=path.join(temp,'result.mp4');
 // Budget headroom is only a disk-space check, never an encoding size target.
 require('./storage.cjs').budget(temp,[{path:j.directory,bytes:Math.max(fs.statSync(j.input).size*4,info.duration*3000000)}],Math.max(fs.statSync(j.input).size*4,info.duration*3000000));fs.mkdirSync(temp,{recursive:true});
 try{
  t=Date.now();let enc=options.codec?profile(options.codec,iv):await encoder(iv,signal),gpuFallback=false,passes=0;timings.encoderDetectMs=Date.now()-t;
  const audioCopied=ia?.codec_name==='aac',audioArgs=!ia?[]:audioCopied?['-c:a','copy']:['-c:a','aac','-b:a','192k','-ar','48000'];
  const args=()=>['-v','error','-xerror','-nostdin','-y','-threads',String(Math.min(6,Math.max(2,Math.floor(os.availableParallelism()/2)))),'-filter_threads','1','-i',j.input,'-map','0:v:0','-map','0:a:0?','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2,format='+pixel,...enc.args,'-fps_mode','passthrough',...audioArgs,...(kind==='hevc'?['-tag:v','hvc1']:[]),'-movflags','+faststart','-t',String(info.duration),'-progress','pipe:1',staged];
  const transcode=async()=>{passes++;update({message:'按原编码重编码画面 · '+(kind==='hevc'?'H.265':'H.264')+' · '+enc.label,percent:0});await (options.run||run)(FF,args(),{signal,onLine:line=>{const m=/out_time_us=(\d+)/.exec(line);if(m)update({percent:Math.min(93,Math.floor(Number(m[1])/1e6/info.duration*93))});}});};
  t=Date.now();try{await transcode();}catch(e){if(signal?.aborted||enc.codec===enc.cpu)throw e;gpuFallback=true;enc=profile(enc.cpu,iv);update({message:'显卡暂不可用，按原编码使用 CPU 继续',percent:0});await transcode();}timings.encodeMs=Date.now()-t;
  t=Date.now();update({message:'检查成品时长、帧数与音轨',percent:95});const out=await metadata(staged,signal),v=out.streams.find(s=>s.codec_type==='video'),a=out.streams.find(s=>s.codec_type==='audio');timings.outputProbeMs=Date.now()-t;
  if(Number(out.format.duration)>info.duration+.01||Math.abs(Number(out.format.duration)-info.duration)>.1||(Number(iv.nb_frames)>0&&Number(v?.nb_frames)>0&&Number(iv.nb_frames)!==Number(v.nb_frames)))throw Error('转码后时长或帧数与原视频不符，未发布成品');
  const expectedAudioRate=audioCopied?Number(ia.sample_rate):48000;
  if(v?.codec_name!==kind||v.pix_fmt!==pixel||v.width!==width||v.height!==height||Boolean(a)!==Boolean(ia)||(a&&(a.codec_name!=='aac'||Number(a.sample_rate)!==expectedAudioRate||audioCopied&&Number(a.channels)!==Number(ia.channels))))throw Error('成品音画规格校验失败，未发布成品');
  const fps=s=>{const [n,d]=String(s).split('/').map(Number);return d?n/d:n;};
  if(fps(iv.avg_frame_rate)>0&&Math.abs(fps(v.avg_frame_rate)-fps(iv.avg_frame_rate))>.01)throw Error('成品帧率与原视频不符，未发布成品');
  if(signal?.aborted)throw Error('任务已取消');let file;t=Date.now();for(let n=0;;n++){file=path.join(j.directory,j.basename+(n?'_'+n:'')+'.mp4');try{publish(staged,file);break;}catch(e){if(e.code!=='EEXIST')throw e;}}timings.publishMs=Date.now()-t;timings.totalMs=Date.now()-started;
  return{file,mediaInfo:{width:v.width,height:v.height,duration:Number(out.format.duration),videoBitrate:Number(v.bit_rate)||null,videoCodec:v.codec_name,audioCodec:a?.codec_name||null,frameRate:v.avg_frame_rate||v.r_frame_rate||null,pixelFormat:v.pix_fmt,colorTransfer:v.color_transfer||null},encoder:enc.label,encoderCodec:enc.codec,gpuFallback,passes,audioCopied,uploadBitrateVerified:Number(v.bit_rate)>=516000,timings};
 }finally{if(path.dirname(path.resolve(temp))===path.resolve(ROOT,'cache','source-compat'))fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={render,profile,family,pixels};
