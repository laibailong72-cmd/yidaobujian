'use strict';

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {run,VIDEO}=require('./studio.cjs');
const encoding=require('./encoding.cjs'),{cpuThreads}=require('./performance.cjs');

const limitSeconds=60;
const inFlight=new Map();

function localVideo(file){
 if(typeof file!=='string'||!path.isAbsolute(file)||!VIDEO.test(file)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
  throw Error('找不到可播放的视频文件。');
 }
 return file;
}

function browserFormat(file,video,audio){
 const ext=path.extname(file).toLowerCase();
 if(ext==='.webm')return ['vp8','vp9','av1'].includes(video.codec_name)&&(!audio||['opus','vorbis'].includes(audio.codec_name));
 return ['.mp4','.m4v'].includes(ext)&&video.codec_name==='h264'&&['yuv420p','yuvj420p'].includes(video.pix_fmt)&&(!audio||audio.codec_name==='aac');
}

function prune(directory,keep){
 const clips=fs.readdirSync(directory,{withFileTypes:true}).filter(entry=>entry.isFile()&&/^[a-f0-9]{64}\.mp4$/.test(entry.name))
  .map(entry=>{const file=path.join(directory,entry.name);const stat=fs.statSync(file,{throwIfNoEntry:false});return {file,mtime:stat?.mtimeMs??0,size:stat?.size??0};})
  .sort((a,b)=>b.mtime-a.mtime);
 let bytes=clips.find(item=>item.file===keep)?.size||0,count=1;
 for(const item of clips){if(item.file===keep)continue;
  if(count>=12||bytes+item.size>512*1024*1024||Date.now()-item.mtime>6*60*60*1000){try{fs.unlinkSync(item.file);}catch{}}else{bytes+=item.size;count++;}
 }
}

async function prepare(root,file,{force=false,seconds=limitSeconds}={}){
 const previewSeconds=Math.min(300,Math.max(1,Number(seconds)||limitSeconds));
 localVideo(file);
 const info=fs.statSync(file);
 const signal=AbortSignal.timeout(85000);
 const runtime=path.join(root,'runtime');
 const data=JSON.parse(await run(path.join(runtime,'ffprobe.exe'),[
  '-v','error','-protocol_whitelist','file','-show_format','-show_streams','-of','json',file,
 ],{signal}));
 const video=data.streams.find(stream=>stream.codec_type==='video'&&!stream.disposition?.attached_pic);
 if(!video)throw Error('没有可播放的画面。');
 const audio=data.streams.find(stream=>stream.codec_type==='audio');
 if(!force&&browserFormat(file,video,audio))return {file,converted:false,truncated:false};

 const directory=path.join(root,'cache','watermark-preview');
 fs.mkdirSync(directory,{recursive:true});
 const key=crypto.createHash('sha256').update(file+'|'+info.size+'|'+info.mtimeMs+'|preview3|'+previewSeconds).digest('hex');
 const out=path.join(directory,key+'.mp4');
 let pending=inFlight.get(out);
 if(!pending){
  pending=(async()=>{
   if(fs.statSync(out,{throwIfNoEntry:false})?.size)return;
   const temp=path.join(directory,key+'-'+crypto.randomUUID()+'.tmp');
   try{
    const ff=path.join(runtime,'ffmpeg.exe'),threads=String(Math.min(4,cpuThreads({workers:2}))),enc=await encoding.encoder(ff,run,{quality:'auto',performance:'auto'},signal);
    const command=hardware=>[
     '-nostdin','-v','error','-y','-threads',threads,'-filter_threads','1',...(hardware?['-hwaccel','cuda']:[]),'-protocol_whitelist','file','-i',file,
     '-map','0:'+video.index,'-map','0:a:0?','-t',String(previewSeconds),
     '-vf',"scale=w='min(720,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p,setsar=1",
     ...(hardware?['-c:v','h264_nvenc','-preset','p2','-cq','21','-b:v','0']:['-c:v','libx264','-preset','ultrafast','-crf','22']),'-maxrate','4000k','-bufsize','8000k','-threads',threads,'-c:a','aac','-ac','2',
     '-map_metadata','-1','-movflags','+faststart','-f','mp4',temp,
    ];
    try{await run(ff,command(enc.codec==='h264_nvenc'),{signal});}
    catch(error){if(signal.aborted||enc.codec!=='h264_nvenc')throw error;await run(ff,command(false),{signal});}
    if(!fs.statSync(temp,{throwIfNoEntry:false})?.size)throw Error('预览转换没有产生可播放的画面。');
    fs.renameSync(temp,out);
    prune(directory,out);
   }finally{try{fs.unlinkSync(temp);}catch{}}
  })().finally(()=>inFlight.delete(out));
  inFlight.set(out,pending);
 }
 await pending;
 try{fs.utimesSync(out,new Date(),new Date());prune(directory,out);}catch{}
 const duration=Number(data.format?.duration||video.duration);
 return {file:out,converted:true,truncated:!Number.isFinite(duration)||duration>previewSeconds,limitSeconds:previewSeconds};
}
module.exports={prepare,localVideo,prune};
