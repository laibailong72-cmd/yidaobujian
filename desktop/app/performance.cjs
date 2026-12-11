'use strict';
const os=require('node:os');
function resources(o={}){return {cpus:Math.max(1,Number(o.cpus??os.availableParallelism())||1),free:Math.max(0,Number(o.free??os.freemem())||0)};}
function cpuThreads(o={}){const {cpus,free}=resources(o);if(o.low)return 1;const workers=Math.max(1,Number(o.workers)||1),available=Math.max(1,Math.floor((cpus>3?cpus-2:cpus-1)/workers));const cap=free<512*1024**2?2:free<1536*1024**2?4:free<3*1024**3?6:8;return Math.min(cap,available);}
function renderLimit(o={}){const {cpus,free}=resources(o);return cpus>=8&&free>6*1024**3?2:1;}
function downloadLimit(o={}){return resources(o).free<512*1024**2?1:2;}
function copySegment(clip,{width,height,rate,altered=false}={}){const m=clip.info||{};return !altered&&!clip.image&&!(clip.start>0)&&m.codec==='h264'&&m.pixelFormat==='yuv420p'&&m.width===width&&m.height===height&&m.rate===rate&&m.nominalRate===m.rate&&m.hasBFrames===0&&Number.isFinite(m.startTime)&&Math.abs(m.startTime)<.001&&Number.isFinite(m.duration)&&Math.abs(clip.duration-m.duration)<.001&&!(m.rotation%360);}
module.exports={cpuThreads,renderLimit,downloadLimit,copySegment};
