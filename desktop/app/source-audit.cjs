'use strict';
const path=require('node:path');
const {execFile}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..');
function run(exe,args,signal){return new Promise((resolve,reject)=>execFile(exe,args,{windowsHide:true,signal,timeout:600000,maxBuffer:4*1024*1024},(error,stdout,stderr)=>{if(error)return reject(new Error(signal?.aborted?'任务已取消':'成品完整性校验失败：'+String(stderr||error.message).slice(-600)));resolve(stdout);}));}
function assess(raw){const video=raw.streams?.find(s=>s.codec_type==='video'),audio=raw.streams?.find(s=>s.codec_type==='audio');const duration=Number(raw.format?.duration);if(!video||!audio||!Number.isFinite(duration)||duration<=0||!video.width||!video.height)throw Error('成品缺少有效画面、音轨或时长');return{width:video.width,height:video.height,duration,videoBitrate:Number(video.bit_rate)||null,videoCodec:video.codec_name,frameRate:video.avg_frame_rate||video.r_frame_rate||null,pixelFormat:video.pix_fmt||null,colorTransfer:video.color_transfer||null,audioCodec:audio.codec_name};}
function evidence(media,properties,duplicates=[]){const qualityWarnings=[];
 if(media.width&&media.height&&properties.width*properties.height<media.width*media.height)qualityWarnings.push('成品实际分辨率低于平台标注；未放大补像素，请检查其他可用资源');
 if(properties.videoBitrate&&properties.videoBitrate<516000)qualityWarnings.push('实际视频码率低于上传预检下限，需另存上传兼容版');
 if(media.selection?.resolutionFallback)qualityWarnings.push('声明分辨率较高的资源未取得，已回退至其他可用资源；请核对实际画质');
 if(properties.width&&properties.height&&Math.min(properties.width,properties.height)<720)qualityWarnings.push('当前资源实际分辨率 '+properties.width+'×'+properties.height+'，短边低于 720 像素；未进行放大，请对照原视频确认清晰度');
 return{version:2,qualityWarnings,checkedAt:new Date().toISOString(),integrity:'full-decode-passed',...properties,resourceClass:media.strategy==='source-address'?'source-address-candidate':media.strategy==='direct'?'user-direct-link':'platform-playback',originalVerified:false,watermarkStatus:'not-tested',semanticAnalysis:'not-configured',exactDuplicates:duplicates.map(j=>({id:j.id,title:j.title})),notice:'已校验完整解码与音轨；未验证上传原片、暗水印、原创性或首发资格。完全重复仅按文件哈希比较，不代表内容相似度。'};}
async function inspect(file,{signal,media={},sha256,jobs=[]}={}){const raw=JSON.parse(await run(path.join(ROOT,'runtime','ffprobe.exe'),['-v','error','-show_streams','-show_format','-of','json',file],signal));const properties=assess(raw);await run(path.join(ROOT,'runtime','ffmpeg.exe'),['-v','error','-xerror','-nostdin','-i',file,'-map','0:v:0','-map','0:a:0','-f','null','-'],signal);return evidence(media,properties,sha256?jobs.filter(j=>j.status==='done'&&j.sha256===sha256):[]);}
module.exports={inspect,assess,evidence};
