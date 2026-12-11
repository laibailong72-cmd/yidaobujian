'use strict';
const fs=require('node:fs'),path=require('node:path');
const categories=[{id:'lightfx',name:'光效'},{id:'masks',name:'遮罩'},{id:'stickers',name:'贴纸'},{id:'textures',name:'纹理'},{id:'transitions',name:'转场'}];
function filters(intensity,seed,{low=false}={}){const a=intensity==='stable'?.25:intensity==='strong'?1:.6;const phase=(seed%1000)/1000;const result=[];
// Independent subtle light, frame mask, geometric sticker, and grain presets.
result.push(`eq=brightness='${(.009*a).toFixed(5)}*sin(t*0.65+${phase*6})':eval=frame`);
result.push(`drawbox=x=0:y=0:w=iw:h=ih:color=black@${(.05*a).toFixed(3)}:t=8`);
result.push(`drawbox=x=iw*0.91:y=ih*0.075:w=iw*0.026:h=3:color=white@${(.32*a).toFixed(3)}:t=fill:enable='lt(mod(t+${phase},7),2)'`,`drawbox=x=iw*0.922:y=ih*0.067:w=3:h=ih*0.018:color=white@${(.32*a).toFixed(3)}:t=fill:enable='lt(mod(t+${phase},7),2)'`);
if(!low)result.push(`noise=alls=${intensity==='strong'?2:1}:allf=t+u:all_seed=${seed%2147483647}`);
return result;}
function music(root,index=0){const dir=path.join(root,'runtime','yidaobujian-assets','bgm');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,`yidaobujian-ambient-${index%3+1}.wav`);if(fs.existsSync(file))return file;const rate=24000,seconds=24,length=rate*seconds;const wav=Buffer.alloc(44+length*2);wav.write('RIFF');wav.writeUInt32LE(36+length*2,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length*2,40);const chords=[[48,52,55,59],[45,48,52,55],[41,45,48,52],[43,47,50,55]];for(let i=0;i<length;i++){const t=i/rate,bar=Math.floor(t/3),local=t%3,env=Math.min(1,local/.18)*Math.exp(-local*.6),fade=Math.min(1,t/.5,(seconds-t)/.7);let sample=0;const chord=chords[(bar+index)%4];for(const [n,midi] of chord.entries()){const f=440*Math.pow(2,(midi+index*2-69)/12);sample+=Math.sin(2*Math.PI*f*t)*.038*env;sample+=Math.sin(2*Math.PI*f*2*t)*.006*env;}const beat=t%(.5+index*.04);sample+=Math.sin(2*Math.PI*65*t)*Math.exp(-beat*22)*.035;wav.writeInt16LE(Math.round(Math.max(-1,Math.min(1,sample*fade))*32767),44+i*2);}fs.writeFileSync(file,wav,{flag:'wx'});return file;}
module.exports={categories,filters,music};
