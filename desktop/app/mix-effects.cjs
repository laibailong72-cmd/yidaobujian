'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const advanced = {
  mixZoomAmplitude:[5,0,30], mixRotate:[0,-15,15], mixZoom:[100,100,140], mixCrop:[0,0,15],
  mixOffsetX:[0,-100,100], mixOffsetY:[0,-100,100], mixBrightness:[0,-25,25],
  mixContrast:[100,50,150], mixSaturation:[100,0,180], mixGamma:[100,50,150],
  mixSharpen:[0,0,100], mixDenoise:[0,0,100], mixFadeIn:[0,0,10], mixFadeOut:[0,0,10],
};
function mixOptions(s, number, choice, videoPattern) {
  function selection(enabled, value, pattern, label, maximum = Infinity) {
    if (!enabled) return '';
    const file = typeof value === 'string' && value.trim();
    const info = file && path.isAbsolute(file) && pattern.test(file) && fs.statSync(file,{throwIfNoEntry:false});
    if (!info || !info.isFile() || info.size > maximum) throw Error('请选择有效的'+label);
    return file;
  }
  const marqueeText = s.marqueeEnabled ? String(s.marqueeText ?? '').trim() : '';
  if (s.marqueeEnabled && (!marqueeText || marqueeText.length > 120)) throw Error('请填写 1–120 字的移动文字');
  const adjustments = s.advancedEnabled ? Object.fromEntries(Object.entries(advanced).map(([key,[fallback,min,max]]) => [key,number(s[key],min,max,fallback)])) : null;
  if (adjustments) {
    adjustments.mirror = s.mixMirror === true;
    adjustments.zoomMotion = choice(s.mixZoomMotion,['off','in','out'],'off');
    adjustments.mode = choice(s.advancedMode,['fixed','random'],'fixed');
  }
  const positions=['tl','tr','bl','br','center'];
  const marqueeColor=/^#[a-f\d]{6}$/i.test(s.marqueeColor)?s.marqueeColor:'#ffffff';
  return {
    sliceMethod:choice(s.sliceMethod,['random','scene'],'random'),
    sliceAudio:choice(s.sliceAudio,['base','clips'],'clips'),
    fit:choice(s.mixFit,['contain','cover'],'contain'),
    sceneThreshold:number(s.sceneThreshold,1,100,10),
    openingSeconds:number(s.openingSeconds,0,30,3),
    transition:choice(s.mixTransition,['none','dip'],'none'),
    transitionSeconds:number(s.mixTransitionSeconds,.1,2,.4),
    coverFile:selection(s.coverEnabled,s.coverFile,/\.(jpe?g|png)$/i,'封面图片（JPG / PNG，最大 10 MB）',10*1024*1024),
    coverSeconds:number(s.coverSeconds,.1,10,.5),
    pipFile:selection(s.pipEnabled,s.pipFile,videoPattern,'画中画视频'),
    pipScale:number(s.pipScale,10,60,25),
    pipPosition:choice(s.pipPosition,positions,'br'), pipOpacity:number(s.pipOpacity,0,100,100), pipFull:s.pipFull===true,
    overlayFromStart:s.overlayFromStart!==false,
    stickerFile:selection(s.stickerEnabled,s.stickerFile,/\.(jpe?g|png)$/i,'贴纸图片'),
    stickerScale:number(s.stickerScale,5,50,15),
    stickerPosition:choice(s.stickerPosition,positions,'tr'), stickerOpacity:number(s.stickerOpacity,0,100,100),
    marqueeColor, marqueeOpacity:number(s.marqueeOpacity,0,100,100), marqueeInterval:number(s.marqueeInterval,1,30,5),
    marqueeText, marqueeSize:number(s.marqueeSize,16,96,40), adjustments,
  };
}
function recipeAdjustments(settings) {
  if (!settings || settings.mode !== 'random') return settings;
  const chosen = {};
  for (const [key,[fallback]] of Object.entries(advanced)) {
    chosen[key] = Number((fallback+(settings[key]-fallback)*crypto.randomInt(1001)/1000).toFixed(4));
  }
  chosen.zoomMotion=settings.zoomMotion;
  chosen.mirror = settings.mirror && crypto.randomInt(2) === 1;
  return chosen;
}
function adjustVideo(a,w,h,duration,rate) {
  if (!a) return [];
  const result = [];
  if (a.mirror) result.push('hflip');
  const angle = a.mixRotate * Math.PI / 180;
  const rotationFit = Math.cos(angle) + Math.abs(Math.sin(angle)) * Math.max(w/h,h/w);
  const scale = Math.max(a.mixZoom/100/(1-a.mixCrop/50), rotationFit);
  if (angle) result.push('rotate='+angle+':fillcolor=black');
  if (scale > 1) {
    const cropW = Math.max(2, Math.floor(w/scale/2)*2);
    const cropH = Math.max(2, Math.floor(h/scale/2)*2);
    const x = Math.round((w-cropW)*(.5+a.mixOffsetX/200));
    const y = Math.round((h-cropH)*(.5+a.mixOffsetY/200));
    result.push('crop='+cropW+':'+cropH+':'+x+':'+y,'scale='+w+':'+h,'setsar=1');
  }
  if(a.zoomMotion && a.zoomMotion!=='off' && a.mixZoomAmplitude){
    const [num,den=1]=String(rate).split('/').map(Number);
    const frames=Math.max(1,Math.round(duration*num/den)-1);
    const progress='min(on/'+frames+',1)';
    const ramp=a.zoomMotion==='in'?progress:'1-'+progress;
    const zoom='1+'+a.mixZoomAmplitude/100+'*('+ramp+')';
    result.push('scale='+w*2+':'+h*2,"zoompan=z='"+zoom+"':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s="+w+'x'+h+':fps='+rate,'setsar=1');
  }
  if (a.mixBrightness || a.mixContrast !== 100 || a.mixSaturation !== 100 || a.mixGamma !== 100) {
    result.push('eq=brightness='+a.mixBrightness/100+':contrast='+a.mixContrast/100+':saturation='+a.mixSaturation/100+':gamma='+a.mixGamma/100);
  }
  if (a.mixSharpen) result.push('unsharp=5:5:'+a.mixSharpen/100);
  if (a.mixDenoise) result.push('hqdn3d='+a.mixDenoise*.04);
  if (a.mixFadeIn) result.push('fade=t=in:st=0:d='+Math.min(a.mixFadeIn,duration/2));
  if (a.mixFadeOut) {
    const d = Math.min(a.mixFadeOut,duration/2);
    result.push('fade=t=out:st='+(duration-d)+':d='+d);
  }
  return result;
}
function addVisualEffects({settings:s,recipe:r,args,filters,last,w,h,temp,firstInput}) {
  const visual = adjustVideo(r.adjustments,w,h,r.duration,r.rate);
  if (visual.length) {
    filters.push('['+last+']'+visual.join(',')+'[adjusted]');
    last = 'adjusted';
  }
  let input = firstInput;
  const positions={tl:['24','24'],tr:['W-w-24','24'],bl:['24','H-h-24'],br:['W-w-24','H-h-24'],center:['(W-w)/2','(H-h)/2']};
  const opening=Math.min(r.duration,r.clips[0].duration,s.openingSeconds||0);
  function addLayer(layer){
    if (!layer.file) return;
    if (layer.id !== 'pip') args.push('-loop','1','-framerate',r.rate);
    else if(s.pipFull)args.push('-stream_loop','-1');
    args.push('-i',layer.file);
    const name = 'mix_'+layer.id;
    const scale = 'scale='+layer.width+':'+layer.height+':force_original_aspect_ratio=decrease';
    const pad = layer.id === 'cover' ? ',pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2' : '';
    const format=layer.id==='cover'?'':',format=rgba,colorchannelmixer=aa='+layer.opacity/100;
    const [x,y]=layer.id==='cover'?['0','0']:positions[layer.position];
    const delay=layer.id==='pip'&&s.overlayFromStart===false?',setpts=PTS-STARTPTS+'+opening+'/TB':'';
    filters.push('['+(input++)+':v]'+scale+pad+format+',setsar=1'+delay+'['+name+']');
    const enable = layer.id === 'cover' ? ":enable='lt(t,"+s.coverSeconds+")'" : layer.id==='pip'&&s.overlayFromStart===false?":enable='gte(t,"+opening+")'":'';
    filters.push('['+last+']['+name+']overlay=x='+x+':y='+y+':eof_action=pass'+enable+'['+name+'_out]');
    last = name+'_out';
  }
  addLayer({id:'pip',file:s.pipFile,width:Math.round(w*s.pipScale/100),height:Math.round(h*.65),position:s.pipPosition||'br',opacity:s.pipOpacity??100});
  addLayer({id:'sticker',file:s.stickerFile,width:Math.round(w*s.stickerScale/100),height:Math.round(h*.5),position:s.stickerPosition||'tr',opacity:s.stickerOpacity??100});
  if (s.marqueeText) {
    const file = path.join(temp,'marquee.txt');
    const lines=s.marqueeText.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    fs.writeFileSync(file,lines[crypto.randomInt(lines.length)],'utf8');
    const font = path.join(process.env.WINDIR||'C:/Windows','Fonts','msyh.ttc');
    const escaped = filePath => filePath.replaceAll('\\','/').replaceAll(':','\\:').replaceAll("'","\\'");
    const draw = "drawtext=fontfile='"+escaped(font)+"':textfile='"+escaped(file)+"':expansion=none:fontcolor=0x"+(s.marqueeColor||'#ffffff').slice(1)+'@'+(s.marqueeOpacity??100)/100+":fontsize="+s.marqueeSize+":x='w-(w+text_w)*mod(t,"+(s.marqueeInterval||5)+")/"+(s.marqueeInterval||5)+"':y=h*.07"+(s.overlayFromStart===false?":enable='gte(t,"+opening+")'":'');
    filters.push('['+last+']'+draw+'[marquee]');
    last = 'marquee';
  }
  addLayer({id:'cover',file:s.coverFile,width:w,height:h});
  return last;
}
module.exports = {mixOptions,recipeAdjustments,addVisualEffects};