'use strict';

const path=require('node:path');
const {spawn}=require('node:child_process');

const detail=(name,note,score=null)=>({name,note,score:score===null?null:Math.round(Math.max(0,Math.min(100,score)))});
const scale=(value,low,high)=>100*(value-low)/(high-low);
const show=(n,places=2)=>n.toFixed(places);
const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const range=(count)=>Array.from({length:count},(_,i)=>i);
const visionNames=['频域与量化痕迹','块网格痕迹','周期结构','色度痕迹'];
const soundName='音频痕迹';

function sample(exe,args,signal,maxBytes){
 return new Promise((resolve,reject)=>{
  signal.throwIfAborted();
  const child=spawn(exe,['-nostdin','-v','error','-threads','1','-filter_threads','1',...args],{windowsHide:true,stdio:['ignore','pipe','ignore']});
  const buffers=[];
  let received=0;
  const abort=()=>child.kill();
  signal.addEventListener('abort',abort,{once:true});
  child.stdout.on('data',buffer=>{
   received+=buffer.length;
   if(received>maxBytes)child.kill();
   else buffers.push(buffer);
  });
  child.once('error',reject);
  child.once('close',code=>{
   signal.removeEventListener('abort',abort);
   if(signal.aborted||code!==0||received>maxBytes)reject(Error('抽样未完成'));
   else resolve(Buffer.concat(buffers,received));
  });
 });
}
function positions(duration,count,seconds=0){
 const end=Math.max(0,duration-seconds);
 return end===0?[0]:range(count).map(i=>end*(i+1)/(count+1));
}
const basis=range(8).map(k=>range(8).map(i=>Math.cos(Math.PI*(i+.5)*k/8)));
function quantization(y,w,h){
 const strength=(shift)=>{
  let high=0,total=0;
  for(let j=shift;j+7<h;j+=16){
   for(let i=shift;i+7<w;i+=16){
    let ac=0,power=0;
    for(const axis of [true,false]){
     const lines=[0,0,0,0,0,0,0,0];
     for(let a=0;a<8;a++)for(let b=0;b<8;b++)lines[a]+=y[(j+(axis?b:a))*w+i+(axis?a:b)];
     for(let k=1;k<8;k++){
      const weight=lines.reduce((s,value,p)=>s+value*basis[k][p],0)**2;
      power+=weight;
      if(k>=4)ac+=weight;
     }
    }
    if(power>=1e5){high+=ac;total+=power;}
   }
  }
  return total?high/total:null;
 };
 const aligned=strength(0),off=strength(4);
 return aligned===null||off===null?null:Math.abs(aligned-off);
}
function blockGrid(y,w,h){
 const phases=new Float64Array(8),counts=new Float64Array(8);
 for(let j=1;j<h;j++){
  for(let i=1;i<w;i++){
   const at=j*w+i;
   phases[i%8]+=Math.abs(y[at]-y[at-1]);counts[i%8]++;
   phases[j%8]+=Math.abs(y[at]-y[at-w]);counts[j%8]++;
  }
 }
 const energies=Array.from(phases,(value,i)=>value/counts[i]);
 const inner=mean(energies.slice(1));
 return inner>=.6?energies[0]/inner:null;
}
function periodicity(y,w,h){
 const residual=new Float32Array(w*h);
 let squares=0,count=0;
 for(let j=1;j<h-1;j++){
  for(let i=1;i<w-1;i++){
   const a=j*w+i;
   const value=y[a]-(y[a-1]+y[a+1]+y[a-w]+y[a+w])/4;
   residual[a]=value;squares+=value**2;count++;
  }
 }
 if(squares/count<1)return null;
 let peak=0;
 for(const horizontal of [false,true]){
  for(let lag=3;lag<=32;lag++){
   if(lag%8===0)continue;
   let sum=0,powerA=0,powerB=0;
   for(let j=1;j<h-1-(horizontal?0:lag);j+=3){
    for(let i=1;i<w-1-(horizontal?lag:0);i+=3){
     const at=j*w+i,a=residual[at],b=residual[at+(horizontal?lag:lag*w)];
     sum+=a*b;powerA+=a*a;powerB+=b*b;
    }
   }
   if(powerA*powerB>0)peak=Math.max(peak,Math.abs(sum)/Math.sqrt(powerA*powerB));
  }
 }
 return peak;
}
function chromaParity(buffer,y,w,h){
 const cWidth=w/2, cHeight=h/2, plane=cWidth*cHeight, offsets=w*h;
 let eligible=0,odd=0;
 for(let j=1;j<cHeight;j++){
  for(let i=1;i<cWidth;i++){
   const a=j*2*w+i*2;
   const activity=Math.abs(y[a]-y[a-2])+Math.abs(y[a]-y[a-2*w]);
   if(activity<16)continue;
   const u=buffer[offsets+j*cWidth+i],v=buffer[offsets+plane+j*cWidth+i];
   if(u<=16||u>=240||v<=16||v>=240)continue;
   odd+=(u&1)+(v&1);eligible+=2;
  }
 }
 return eligible<128?null:Math.abs(odd/eligible-.5);
}
async function visual(exe,file,video,duration,signal){
 const w=Math.floor(Math.min(384,video.width)/8)*8,h=Math.floor(Math.min(384,video.height)/8)*8;
 if(w<64||h<64)return visionNames.map(name=>detail(name,'尺寸过小，采样不足。'));
 const bytes=w*h*3/2;
 const rows=[];
 for(const at of positions(duration,4)){
  signal.throwIfAborted();
  const frame=await sample(exe,['-ss',String(at),'-noautorotate','-protocol_whitelist','file','-i',file,'-map','0:'+video.index,'-an','-sn','-dn','-frames:v','1','-vf','crop='+w+':'+h+':trunc((iw-ow)/16)*8:trunc((ih-oh)/16)*8','-pix_fmt','yuv420p','-threads','1','-f','rawvideo','pipe:1'],signal,bytes).catch(()=>null);
  if(frame?.length!==bytes)continue;
  const y=frame.subarray(0,w*h);
  rows.push([quantization(y,w,h),blockGrid(y,w,h),periodicity(y,w,h),video.pix_fmt==='yuv420p'?chromaParity(frame,y,w,h):null]);
 }
 const measurements=[
  ['8×8 对齐与偏移块高频能量占比差',.015,.085,4],
  ['8 像素边界平均梯度 / 块内梯度',1.18,2.6,2],
  ['高通残差非 8 倍周期峰相关系数',.40,.88,3],
  ['活跃区域色度最低位偏差',.13,.42,3],
 ];
 return measurements.map(([label,low,high,digits],i)=>{
  const values=rows.map(row=>row[i]).filter(value=>value!==null);
  if(!values.length)return detail(visionNames[i],i===3&&video.pix_fmt!=='yuv420p'?'仅对原生 8 位 YUV420 素材评估色度最低位。':'未取得足够的有效画面样本。');
  const value=median(values);
  return detail(visionNames[i],label+' '+show(value,digits)+' · 有效抽样 '+values.length+' 帧',scale(value,low,high));
 });
}
function spectrum(pcm,offset,n){
 const real=new Float64Array(n),imag=new Float64Array(n);
 for(let i=0,j=0;i<n;i++){
  real[j]=pcm.readInt16LE((offset+i)*2)*(.5-.5*Math.cos(2*Math.PI*i/(n-1)));
  let bit=n>>1;
  for(;j&bit;bit>>=1)j^=bit;
  j^=bit;
 }
 for(let size=2;size<=n;size*=2){
  const half=size/2;
  for(let k=0;k<half;k++){
   const re=Math.cos(-2*Math.PI*k/size),im=Math.sin(-2*Math.PI*k/size);
   for(let i=k;i<n;i+=size){
    const j=i+half,a=real[j]*re-imag[j]*im,b=real[j]*im+imag[j]*re;
    real[j]=real[i]-a;imag[j]=imag[i]-b;real[i]+=a;imag[i]+=b;
   }
  }
 }
 return range(n/2).map(i=>real[i]**2+imag[i]**2);
}
function audioProfile(pcm){
 const n=4096, sampleRate=48000, frames=Math.min(12,Math.floor(pcm.length/2/n));
 if(!frames)return null;
 const bins=new Float64Array(n/2);
 for(const i of range(frames))spectrum(pcm,i*n,n).forEach((power,bin)=>bins[bin]+=power);
 let total=0,high=0,peak=0,peakPower=0;
 for(let i=1;i<bins.length;i++){
  const hz=i*sampleRate/n;
  total+=bins[i];
  if(hz>=16500)high+=bins[i];
  if(hz>=17000&&hz<=19500&&bins[i]>peakPower){peak=i;peakPower=bins[i];}
 }
 if(total<1e8)return null;
 const energy=high/total;
 let nearby=0;
 if(peak)for(let offset=-18;offset<=18;offset++)if(Math.abs(offset)>3)nearby+=bins[peak+offset];
 const ratio=peak?bins[peak]/Math.max(nearby/30,total*1e-7):0;
 const score=energy<.0008?0:Math.min(scale(energy,.0008,.009),scale(ratio,12,60));
 return {energy,ratio,frequency:peak*sampleRate/n,score};
}
async function audio(exe,file,stream,duration,signal){
 if(!stream)return detail(soundName,'素材无音轨。');
 if(Number(stream.sample_rate)<40000)return detail(soundName,'源音频采样率不足以覆盖 17–19.5 kHz。');
 const clips=[];
 for(const at of positions(duration,3,1.1)){
  signal.throwIfAborted();
  const pcm=await sample(exe,['-ss',String(at),'-protocol_whitelist','file','-i',file,'-map','0:'+stream.index,'-vn','-sn','-dn','-t','1.1','-ar','48000','-ac','1','-f','s16le','pipe:1'],signal,110000).catch(()=>null);
  const profile=pcm&&audioProfile(pcm);
  if(profile)clips.push({...profile,at});
 }
 const best=clips.sort((a,b)=>b.score-a.score)[0];
 if(!best)return detail(soundName,'音轨过短、静音或抽样未完成。');
 const peak=best.energy>=.0008&&best.ratio>=12?'17–19.5 kHz 峰 '+show(best.frequency,0)+' Hz · 峰背景比 '+show(best.ratio):'17–19.5 kHz 未见显著窄带峰';
 return {...detail(soundName,show(best.at,1)+' 秒附近 · 16.5 kHz 以上能量占比 '+show(best.energy*100,4)+'% · '+peak,best.score),peakHz:best.score>=65?Number(show(best.frequency,0)):null};
}
async function analyze(root,file,video,audioStream,duration){
 const exe=path.join(root,'runtime','ffmpeg.exe');
 const signal=AbortSignal.timeout(14000);
 const analyses=await Promise.allSettled([visual(exe,file,video,duration,signal),audio(exe,file,audioStream,duration,signal)]);
 return [
  ...(analyses[0].status==='fulfilled'?analyses[0].value:visionNames.map(name=>detail(name,'画面采样超时。'))),
  analyses[1].status==='fulfilled'?analyses[1].value:detail(soundName,'音频采样超时。'),
 ];
}

async function detectAudioTone(root,file,duration,parentSignal){
 const signal=AbortSignal.any([parentSignal,AbortSignal.timeout(6500)]);
 const runtime=path.join(root,'runtime');
 try{
  const data=JSON.parse(await require('./studio.cjs').run(path.join(runtime,'ffprobe.exe'),[
   '-v','error','-protocol_whitelist','file','-select_streams','a:0','-show_entries','stream=index,sample_rate','-of','json',file,
  ],{signal}));
  const result=await audio(path.join(runtime,'ffmpeg.exe'),file,data.streams?.[0],duration,signal);
  return {checked:result.score!==null,peakHz:result.peakHz??null};
 }catch{
  parentSignal.throwIfAborted();
  return {checked:false,peakHz:null};
 }
}
module.exports={analyze,detectAudioTone};
