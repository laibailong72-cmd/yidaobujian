'use strict';

const get=id=>document.getElementById(id);
const token=location.hash.slice(1)||sessionStorage.getItem('tool-token')||'';
if(location.hash){
 sessionStorage.setItem('tool-token',token);
 history.replaceState(null,'',location.pathname);
}
const maxFiles=30;
const handoffKey='yidaobujian-watermark-review';
const verdicts={review:'未通过 · 需复核',observed:'已通过本次抽样',insufficient:'抽样不足'};
let records=[],removedRecords=[];
let working=false;
let choosing=false;
const locked=()=>working||choosing;
const status=message=>get('status').textContent=message;
const basename=file=>file.split(/[\\/]/).at(-1);
const needsReview=()=>records.filter(row=>row.report?.verdict==='review');

async function api(route,data){
 const response=await fetch('/api/'+route,{
  method:'POST',
  headers:{'X-Tool-Token':token,'Content-Type':'application/json'},
  body:JSON.stringify(data),
 });
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'本地服务未能完成操作。');
 return result;
}
function line(parent,tag,value,className){
 const node=document.createElement(tag);
 node.textContent=value;
 if(className)node.className=className;
 parent.append(node);
 return node;
}
const act=fn=>async()=>{try{await fn();}catch(error){status(error.message);}};
function button(parent,title,handler,disabled=false){
 const node=line(parent,'button',title);
 node.type='button';
 node.disabled=disabled;
 node.onclick=act(handler);
 return node;
}
function updateButtons(){
 for(const id of ['pick','folder','path'])get(id).disabled=locked();
 get('addPath').disabled=locked()||!get('path').value.trim();
 const selected=records.filter(row=>row.selected).length;
 get('scan').disabled=locked()||!selected;
 get('clear').disabled=locked()||!records.length;
 get('removeSelected').disabled=locked()||!selected;
 get('undoClear').disabled=locked();
 get('selectAll').disabled=locked()||!records.length;
 get('selectAll').textContent=selected&&selected===records.length?'取消全选':'全选';
 get('export').disabled=!records.some(row=>row.report||row.error);
 const failed=needsReview().length;
 get('processReview').disabled=locked()||!failed;
 get('processReview').textContent='未通过 '+failed+' 条 · 点击去处理';
 get('selectionCount').textContent=records.length+' / '+maxFiles+' · 已选 '+selected+' 条';
}
function recommendation(report){
 if(report.verdict==='review')return '建议用「暗水印处理 · 增强」，结合分项结果对比处理前后成片。';
 if(report.verdict==='insufficient')return '抽样未取得足够信息。确认视频能正常播放，再检测一份完整文件。';
 return '本次各项未达到复核阈值，可继续检查下一条。';
}
function renderProgress(completed,total,label){
 const progress=get('progress');
 progress.max=Math.max(1,total);
 progress.value=completed;
 get('batchCount').textContent=total?completed+' / '+total+' 条 · '+Math.floor(completed*100/total)+'%':'0 / 0 条';
 get('batchStatus').textContent=label;
}
function drawList(){
 const panel=get('results');
 panel.replaceChildren();
 const review=needsReview().length;
 const observed=records.filter(row=>row.report?.verdict==='observed').length;
 const insufficient=records.filter(row=>row.report?.verdict==='insufficient').length;
 const errors=records.filter(row=>row.error).length;
 get('summary').textContent='已通过 '+observed+' · 未通过 '+review+' · 样本不足 '+insufficient+' · 读取失败 '+errors;
 if(!records.length)line(panel,'p','导入视频后，点击「开始检测」。','hint');
 for(const row of records){
  const item=document.createElement('article');
  item.className='result-row';
  panel.append(item);
  const selected=document.createElement('input');
  selected.type='checkbox';selected.checked=row.selected;selected.disabled=locked();
  selected.setAttribute('aria-label','选择 '+basename(row.file));
  selected.onchange=()=>{row.selected=selected.checked;updateButtons();};
  item.append(selected);
  const info=document.createElement('div');
  item.append(info);
  const title=line(info,'strong',basename(row.file));title.title=row.file;
  if(row.error)line(info,'p','检测失败 · '+row.error,'failed');
  else if(row.report){
   const report=row.report;
   const text=verdicts[report.verdict]+(report.score===null?'':' · 痕迹 '+report.score+'/100')+(report.sources.length?' · 有来源标记':'');
   const size=report.size>0?(report.size/1048576).toFixed(1)+' MiB · ':'';
   line(info,'p',size+text,report.verdict==='review'?'flagged':'file-facts');
   if(report.verdict!=='observed')line(info,'p',recommendation(report),'hint');
  }else line(info,'p',row.scanning?'检测中…':'待检测','hint');
  const actions=document.createElement('div');actions.className='row';
  item.append(actions);
  button(actions,'详情',()=>details(row),!row.report);
  button(actions,'查看',()=>preview(row.file),locked());
  button(actions,'移除',()=>{records=records.filter(item=>item!==row);drawList();},locked());
 }
 updateButtons();
}
function addFiles(incoming){
 const normalize=file=>file.replaceAll('/','\\').toLowerCase();
 const existing=new Set(records.map(row=>normalize(row.file)));
 let added=0, limited=false;
 for(const file of incoming){
  if(typeof file!=='string'||!file||existing.has(normalize(file)))continue;
  if(records.length===maxFiles){limited=true;break;}
  existing.add(normalize(file));
  records.push({file,selected:true});
  added++;
 }
 drawList();
 status(limited?'已达到 30 条上限。':added?'已导入 '+added+' 条。':'所选视频已在列表中。');
}
async function choose(kind){
 if(locked())return;
 choosing=true;updateButtons();status('正在打开选择窗口…');
 try{
  const result=await api('studio/pick',{kind});
  if(!result.files.length){status(kind==='folder'?'未选择目录或目录内没有可检测的视频。':'');return;}
  addFiles(result.files);
 }finally{choosing=false;updateButtons();receiveRecheck();}
}
function addPath(){
 if(locked()||!get('path').value.trim())return;
 const file=get('path').value.trim().replace(/^"|"$/g,'');
 if(!/^(?:[a-z]:[\\/]|\\\\)/i.test(file)||!/\.(mp4|mov|m4v|mkv|avi|webm)$/i.test(file)){
  throw Error('请填写支持格式的视频完整路径。');
 }
 get('path').value='';
 addFiles([file]);
}
function details({report,file}){
 if(!report)return;
 const panel=get('detailBody');
 panel.replaceChildren();
 line(panel,'p',basename(file),'hint').title=file;
 const verdict=document.createElement('div');verdict.className='verdict';panel.append(verdict);
 line(verdict,'strong',verdicts[report.verdict]);
 line(verdict,'strong',report.score===null?'暂无分值':'痕迹分值 '+report.score+'/100');
 const suggestion=document.createElement('div');suggestion.className='advice';panel.append(suggestion);
 line(suggestion,'strong','检测建议');line(suggestion,'p',recommendation(report),'hint');
 if(report.sourceScore)line(panel,'p','画面与音频分 '+(report.signalScore??'抽样不足')+' · 来源复核分 '+report.sourceScore+' · 综合取较高项。','hint');
 const metrics=document.createElement('div');
 metrics.className='metrics';panel.append(metrics);
 for(const item of report.findings){
  const cell=document.createElement('div');
  cell.className='metric';metrics.append(cell);
  const heading=document.createElement('div');heading.className='metric-head';cell.append(heading);
  line(heading,'strong',item.name);
  line(heading,'span',item.score===null?'样本不足':item.score+'/100');
  line(cell,'p',item.note,'hint');
  if(item.score!==null){
   const meter=document.createElement('meter');meter.max=100;meter.value=item.score;
   meter.setAttribute('aria-label',item.name+'痕迹强度');cell.append(meter);
  }
 }
 for(const [label,items] of [['水印相关标签',report.hits],['平台或作品来源',report.sources]]){
  if(!items.length)continue;
  line(panel,'h3',label);
  for(const item of items)line(panel,'p',item.scope+' · '+item.key+' = '+item.value,'hint');
 }
 line(panel,'p','分值表示本次抽样的统计痕迹强度。编码压缩、画面纹理或素材本身的声音都可能产生类似特征。作品 ID 与来源字段仅用于来源复核。','hint');
 get('detailDialog').showModal();
}
let previewRequest;
let previewTimer;
const player=get('previewVideo');
const previewStatus=message=>get('previewStatus').textContent=message;
function previewFailed(){
 const request=previewRequest;
 if(!request||request.loading)return;
 clearTimeout(previewTimer);
 if(request.original&&!request.retried){void loadPreview(request,true);return;}
 previewStatus('网页预览未能播放，请用系统播放器打开。');
}
async function loadPreview(request,force=false){
 clearTimeout(previewTimer);
 request.loading=true;
 request.retried=force;
 player.removeAttribute('src');player.load();
 previewStatus(force?'正在生成兼容预览…':'正在准备视频预览…');
 try{
  const result=await api('watermark/preview',{file:request.file,force});
  if(previewRequest!==request)return;
  request.original=!result.converted;
  request.note=result.truncated?'网页预览前 '+result.limitSeconds+' 秒，完整视频可用系统播放器查看。':'';
  request.loading=false;
  player.src='/api/studio/media?id='+encodeURIComponent(result.id)+'&token='+encodeURIComponent(token);
  previewTimer=setTimeout(()=>{if(previewRequest===request&&player.readyState<2)previewFailed();},9000);
 }catch(error){
  if(previewRequest===request){request.loading=false;previewStatus(error.message);}
 }
}
player.onloadeddata=()=>{
 if(!previewRequest)return;
 clearTimeout(previewTimer);
 previewStatus(previewRequest.note);
};
player.onerror=()=>{if(player.getAttribute('src'))previewFailed();};
function preview(file){
 const dialog=get('previewDialog');
 if(dialog.open)return;
 get('previewTitle').textContent=basename(file);
 previewRequest={file,loading:false,original:false,retried:false,note:''};
 dialog.showModal();
 return loadPreview(previewRequest);
}
get('playOriginal').onclick=async()=>{
 const request=previewRequest;
 if(!request)return;
 try{await api('watermark/play',{file:request.file});}
 catch(error){if(previewRequest===request)previewStatus(error.message);}
};
function exportReport(){
 const selected=records.filter(row=>row.selected&&(row.report||row.error));
 const rows=selected.length?selected:records.filter(row=>row.report||row.error);
 const header=['文件','状态','综合分','画面与音频分','来源复核分','检测时间','频域与量化','块网格','周期结构','色度','音频','容器与元数据','相关标签','来源字段','检测建议','读取失败原因'];
 const csvCell=value=>{
  const text=String(value??'');
  return '"'+(/^[\s]*[=+@-]/.test(text)?"'"+text:text).replaceAll('"','""')+'"';
 };
 const format=items=>(items||[]).map(item=>item.scope+' · '+item.key+' = '+item.value).join('；');
 const data=rows.map(({file,report,error})=>[file,error?'读取失败':verdicts[report.verdict],report?.score,report?.signalScore,report?.sourceScore,report?.detectedAt,
   ...Array.from({length:6},(_,i)=>{const entry=report?.findings[i];return entry?(entry.score===null?'':entry.score+'/100 · ')+entry.note:'';}),
   format(report?.hits),format(report?.sources),report?recommendation(report):'',error]);
 const href=URL.createObjectURL(new Blob(['\uFEFF'+[header,...data].map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');link.href=href;link.download='yidaobujian-暗印检测报告.csv';link.click();
 setTimeout(()=>URL.revokeObjectURL(href),1000);
}
function handoff(){
 const files=needsReview().map(row=>row.file);
 if(!files.length)return;
 sessionStorage.setItem(handoffKey,JSON.stringify({files,enhanced:true}));
 const nav=parent.document.querySelector('nav [data-page="convert"]');
 if(nav)nav.click();
 else location.assign('/convert#'+token);
}
async function scan(requested){
 if(locked())return;
 const selected=requested||records.filter(row=>row.selected);
 if(!selected.length)return;
 working=true;drawList();
 renderProgress(0,selected.length,'准备检测 '+selected.length+' 条。');
 let completed=0,errors=0;
 status('');
 try{
  for(const [index,row] of selected.entries()){
   renderProgress(completed,selected.length,'正在检测第 '+(index+1)+' 条 · '+basename(row.file));
   row.report=null;row.error='';row.scanning=true;drawList();
   try{row.report=await api('watermark/scan',{file:row.file});}
   catch(error){row.error=error.message;errors++;}
   row.scanning=false;completed++;
   renderProgress(completed,selected.length,'已处理 '+completed+' 条。');
   drawList();
  }
  renderProgress(completed,selected.length,'检测完成 · 成功读取 '+(completed-errors)+' 条 · 读取失败 '+errors+' 条');
 }finally{working=false;drawList();receiveRecheck();}
}
function receiveRecheck(){
 if(locked())return;
 const key='yidaobujian-watermark-recheck';
 const pending=sessionStorage.getItem(key);
 if(!pending)return;
 sessionStorage.removeItem(key);
 let file;
 try{file=JSON.parse(pending);}catch{return;}
 if(typeof file!=='string'||!file)return;
 let row=records.find(item=>item.file.toLowerCase()===file.toLowerCase());
 if(!row){
  if(records.length>=maxFiles){status('检测列表已满，请先移除一条，再从处理记录带入。');return;}
  row={file,selected:true};records.push(row);
 }
 row.selected=true;
 void act(()=>scan([row]))();
}
window.addEventListener('storage',event=>{if(event.key==='yidaobujian-watermark-recheck')receiveRecheck();});
get('pick').onclick=act(()=>choose('videos'));
get('folder').onclick=act(()=>choose('folder'));
get('addPath').onclick=act(addPath);
get('path').oninput=updateButtons;
get('path').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();get('addPath').click();}};
get('scan').onclick=act(scan);
get('clear').onclick=()=>{
 if(locked()||!records.length)return;
 removedRecords=records;records=[];
 get('undoClear').hidden=false;
 renderProgress(0,0,'等待开始检测');drawList();
 status('已移除全部检测记录，可点击撤销移除。');
};
get('removeSelected').onclick=()=>{
 if(locked())return;
 removedRecords=records.filter(row=>row.selected);
 if(!removedRecords.length)return;
 records=records.filter(row=>!row.selected);get('undoClear').hidden=false;
 renderProgress(records.filter(row=>row.report||row.error).length,records.length,'已移除所选检测记录');drawList();
 status('已移除 '+removedRecords.length+' 条记录，可撤销；视频文件保留。');
};
get('undoClear').onclick=()=>{
 if(locked())return;
 const combined=new Map();
 for(const row of [...removedRecords,...records])combined.set(row.file.toLowerCase(),row);
 if(combined.size>maxFiles){status('恢复后超过 '+maxFiles+' 条，请先移除部分新视频。');return;}
 records=[...combined.values()];removedRecords=[];get('undoClear').hidden=true;
 renderProgress(records.filter(row=>row.report||row.error).length,records.length,'已恢复检测列表');drawList();status('已恢复检测列表。');
};
get('selectAll').onclick=()=>{if(!locked()){const select=records.some(row=>!row.selected);for(const row of records)row.selected=select;drawList();}};
get('export').onclick=act(exportReport);
get('processReview').onclick=act(handoff);
get('previewDialog').onclose=()=>{
 previewRequest=null;
 clearTimeout(previewTimer);
 player.removeAttribute('src');player.load();
 previewStatus('');
};
drawList();
receiveRecheck();
