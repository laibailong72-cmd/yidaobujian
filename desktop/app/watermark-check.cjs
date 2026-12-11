'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {run,VIDEO}=require('./studio.cjs');

async function scan(root,file){
  if(typeof file!=='string'||!path.isAbsolute(file)||!VIDEO.test(file))throw Error('请选择支持格式的本地视频。');
  let info;
  try{info=fs.statSync(file,{throwIfNoEntry:false});}catch{throw Error('无法读取该视频，请检查位置和权限。');}
  if(!info?.isFile())throw Error('找不到视频，可能已移动或删除。');
  if(!info.size)throw Error('视频文件为空。');
  const signal=AbortSignal.timeout(15000);
  let data;
  try{
    const raw=await run(path.join(root,'runtime','ffprobe.exe'),[
      '-v','error','-protocol_whitelist','file','-show_format','-show_streams','-of','json',file,
    ],{signal});
    data=JSON.parse(raw);
  }catch(error){
    if(signal.aborted)throw Error('读取视频超时，请将文件复制到本地磁盘后重试。');
    if(error.code==='ENOENT')throw Error('检测组件未找到，请重新安装完整的 一刀不剪。');
    if(/Invalid data|moov atom not found|End of file|EBML header/i.test(error.message))throw Error('视频文件不完整或格式已损坏。');
    throw Error('无法读取视频轨道信息，请确认视频能正常播放。');
  }
  const streams=data.streams||[];
  const video=streams.find(stream=>stream.codec_type==='video'&&!stream.disposition?.attached_pic);
  if(!video)throw Error('文件没有可读取的视频画面。');
  const detectedAt=new Date().toISOString();
  const duration=Number(video.duration||data.format?.duration)||0;
  const hits=[],sources=[];
  const scopes=[['文件',data.format?.tags],...streams.map(stream=>['轨道 '+stream.index,stream.tags])];
  for(const [scope,tags] of scopes){
    for(const [key,value] of Object.entries(tags||{})){
      const label={scope,key:key.slice(0,80),value:String(value).slice(0,180)};
      if(hits.length<25&&(/watermark|暗水印|暗印|水印|forensic.?mark/i.test(key)||/watermark|暗水印|暗印|水印|forensic.?mark/i.test(String(value))))hits.push(label);
      const platformField=/^(?:platform|source|origin|origin_url|source_url|description|comment)$/i.test(key);
      const sourceId=platformField?String(value).match(/(?:^|[\s;,{])vid\s*[:=]\s*(v[0-9a-z]{12,80})(?=$|[^0-9a-z])/i):null;
      if(sources.length<25){
        if(sourceId)sources.push({scope,key:key+'.vid',value:sourceId[1],matched:true});
        else if(/^(?:vid|video_id|aweme_id)$/i.test(key)&&/^(?:v[a-z0-9]{12,80}|\d{15,22})$/i.test(String(value)))sources.push({...label,matched:true});
        else if(platformField&&/douyin\.com|iesdouyin\.com|抖音|^douyin$/i.test(String(value)))sources.push(label);
      }
    }
  }
  try{
    const extra=require('./watermark-mp4.cjs').sourceFromContainer(file,info.size);
    if(extra)sources.push(extra);
  }catch{}
  const findings=await require('./watermark-signal.cjs').analyze(root,file,video,streams.find(stream=>stream.codec_type==='audio'),duration);
  const values=findings.map(item=>item.score).filter(score=>score!==null);
  const signalScore=values.length?Math.max(...values):null;
  const sourceScore=hits.length||sources.some(item=>item.matched)?60:0;
  const score=signalScore===null&&!sourceScore?null:Math.max(signalScore??0,sourceScore);
  const verdict=sourceScore||signalScore>=65?'review':values.length?'observed':'insufficient';
  const metadata={name:'容器与元数据',score:sourceScore?100:0,note:sourceScore?'命中明确来源标记或水印字段，按复核规则计入 60 分。':sources.length?'读取到来源提示文字。':'未发现明确水印字段或已知来源字段。'};
  return {name:path.basename(file),codec:video.codec_name,width:video.width,height:video.height,
    duration,size:info.size,score,signalScore,sourceScore,verdict,hits,sources,findings:[...findings,metadata],detectedAt};
}
module.exports={scan};
