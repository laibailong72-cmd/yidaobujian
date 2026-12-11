'use strict';
const $=selector=>document.querySelector(selector);
const token=location.hash.slice(1)||sessionStorage.getItem('tool-token');
if(token)sessionStorage.setItem('tool-token',token);
history.replaceState(null,'',location.pathname);
const fresh=()=>({id:crypto.randomUUID(),name:'常规素材',files:[]});
const presets={
 fast:{speed:'fast',bitrate:5500,maxrate:8500,audio:160},
 balanced:{speed:'balanced',bitrate:8000,maxrate:12000,audio:192},
 quality:{speed:'quality',bitrate:12000,maxrate:22000,audio:256},
};
const hints={
 variant:'为每条素材分别生成多个版本，可调整处理强度及画质倾向。',
 creative:'通过裁剪、变速和调色生成变体。',
 watermark:'高速清理元数据并重新编码；均衡档增加画面去块，增强档再做轻度降噪。处理记录可复检。',
 remux:'重新生成容器及元数据，直接复制音视频流，输出格式跟随源文件。',
 resize:'每条输出一份，可调整画幅及适配方式。',
};
const dimensions={source:'跟随素材',portrait:'1080 × 1920',landscape:'1920 × 1080',square:'1080 × 1080',standard:'1440 × 1080',portrait34:'1080 × 1440'};
const statuses={queued:'等待',running:'处理中',done:'完成',error:'失败',canceled:'已取消'};
const terminal=new Set(['done','error','canceled']);
const values={method:'auto',preset:'balanced',copies:3,strength:2,tendency:'quality',trimStart:0,trimEnd:0,speed:1,style:'natural',fade:0,reduceTone:true,useHook:false,hookFolder:'',useCaption:false,captionLines:'',brightness:2,saturation:8,crop:1,concurrency:'auto',encoder:'auto',format:'mp4'};
let groups=[fresh()], index=0, mode='variant',aspect='source',fit='blur';
const removedGroups=new WeakMap(), selectedMaterials=new WeakMap();
const selectedRecords=new Set();let historyLimit=150,cleanupRequest;
let state={jobs:[]}, latest=[], saving, polling=false, busy=false, picking=false, importing=false, submitting=false;
let lastTable='',lastHistory='',lastGroups='';
let groupToRename,pasteGroup,groupToClear;

async function api(url,data) {
 const response=await fetch('/api/'+url,{
   method:data===undefined?'GET':'POST',
   headers:{'X-Tool-Token':token,'Content-Type':'application/json'},
   body:data===undefined?undefined:JSON.stringify(data),
 });
 const result=await response.json();
 if(response.status===404&&url==='convert/records/remove')throw Error('后台仍为旧版本，请到「溯源下载」点击「退出工具」，再重新打开 yidaobujian。');
 if(!response.ok)throw Error(result.error||'本地服务请求失败。');
 return result;
}
const message=value=>$('#message').textContent=value;
const fail=error=>{
 message(error.message);
 if($('#cleanupDialog').open)$('#cleanupError').textContent=error.message;
 if($('#historyDialog').open)$('#historyMessage').textContent=error.message;
};
const act=fn=>async()=>{try{await fn();}catch(error){fail(error);}};
const name=file=>file.split(/[\\/]/).at(-1);
function displayName(file){
 const base=name(file);
 const oldImport=/[\\/]convert-imports[\\/][\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.[a-z\d]+$/i.test(file);
 return oldImport?'导入视频 · '+base.slice(0,8):base;
}
function fileOrigin(file){
 const segments=file.split(/[\\/]/);
 const filename=segments.pop();
 const scratch=segments.findIndex(segment=>segment.toLowerCase()==='convert-imports');
 if(scratch>=0){
  const importId=segments[scratch+1]||filename;
  return '浏览器导入 · '+importId.slice(0,8);
 }
 return segments.join(file.includes('\\')?'\\':'/');
}
const currentGroup=()=>groups[index];
const pathKey=file=>file.replaceAll('/','\\').toLowerCase();
const batchOf=job=>job.batch||job.directory?.replace(/[\\/][^\\/]+$/,'');
const sourceGroups=()=>($('#batchScope').value==='all'?groups:[currentGroup()]).filter(group=>group.files.length);
const outputPath=()=>$('#output').value.trim().replace(/^"([^"]+)"$/,'$1');
const count=()=>mode==='resize'?1:Number($('#copies').value);
const locked=()=>busy||submitting||importing||picking;
const button=(label,fn)=>{const element=document.createElement('button');element.textContent=label;element.onclick=fn;return element;};
function data() {
 const fields=Object.fromEntries(Object.entries(values).map(([id,fallback])=>[id,typeof fallback==='boolean'?$('#'+id).checked:typeof fallback==='number'?Number($('#'+id).value):$('#'+id).value]));
 const profile={enabled:true,resolution:'source',fps:'source',width:1080,height:1920,sample:48000,volume:100,...presets[fields.preset]};
 return {
  preset:fields.preset,groups,activeGroupId:currentGroup().id,batchScope:$('#batchScope').value,profiles:[profile],output:outputPath(),outputPathVersion:1,format:fields.format,
  accelerate:fields.encoder==='auto',skipIdentical:$('#skipIdentical').checked,
  batchOptions:{...fields,mode,aspect,fit},
 };
}
function drawSettings() {
 for(const [key,current] of [['mode',mode],['aspect',aspect],['fit',fit]]){
   for(const control of document.querySelectorAll('[data-'+key+']'))control.setAttribute('aria-pressed',String(control.dataset[key]===current));
 }
 const variation=mode==='variant'||mode==='creative';
 $('#methodField').hidden=!variation;
 $('#strengthField').hidden=!variation||$('#method').value==='manual';
 $('#tendencyField').hidden=!variation||$('#method').value==='manual';
 $('#manual').hidden=!variation||$('#method').value!=='manual';
 $('#presetField').hidden=mode!=='watermark';
 $('#toneField').hidden=mode!=='watermark';
 $('#copiesField').hidden=mode==='resize';
 $('#creativeFields').hidden=mode!=='creative';
 $('#creativeOptions').hidden=mode!=='creative';
 $('#hookFolder').disabled=$('#chooseHook').disabled=!$('#useHook').checked;
 $('#captionLines').disabled=!$('#useCaption').checked;
 $('#crop').disabled=fit!=='cover';
 $('#framing').hidden=mode==='remux';
 $('#frameSize').textContent=dimensions[aspect];
 $('#modeHint').textContent=hints[mode];
}
function updateButtons() {
 const group=currentGroup(),isLocked=locked(),scope=sourceGroups();
 const total=scope.reduce((sum,item)=>sum+item.files.length,0),projected=total*count();
 for(const id of ['pickVideo','pickFolder','addGroup','pastePaths','browserPick','renameGroup','batchScope'])$('#'+id).disabled=isLocked;
 $('#deleteGroup').disabled=isLocked||groups.length===1||Boolean(group.files.length);
 $('#clearFiles').disabled=isLocked||!group.files.length;
 updateMaterialSelection();
 const endedCount=state.jobs.filter(job=>!job.sourceCompat&&terminal.has(job.status)).length;
 $('#clearRecords').disabled=$('#clear').disabled=!endedCount;
 $('#undoClearFiles').hidden=!removedGroups.has(group);
 $('#undoClearFiles').disabled=isLocked;
 $('#fileCount').textContent=group.files.length+' 个';
 $('#groupCaption').textContent='当前分类　'+group.name+' · '+group.files.length+' 条';
 $('#emptyMessage').textContent='「'+group.name+'」暂无视频，可拖入或点击「添加视频」。';
 $('#summary').textContent=($('#batchScope').value==='all'?'共 '+scope.length+' 个分类':'「'+group.name+'」')+' · '+total+' 条素材 × '+(count()||'—')+' 份 = '+(projected||0)+' 条成品';
 drawGroupMenu();
 $('#start').textContent='开始生成'+(projected?' '+projected+' 个视频':'');
 $('#start').disabled=isLocked||!projected||!outputPath();
 $('#stop').disabled=!busy&&!submitting;
}
function drawGroupMenu() {
 const list=$('#classList');
 const selection=groups[index];
 const stamp=JSON.stringify([selection.id,locked(),groups.map(group=>[group.id,group.name,group.files.length])]);
 if(stamp===lastGroups)return;
 lastGroups=stamp;
 const focused=list.contains(document.activeElement)?document.activeElement.dataset.groupId:null;
 list.replaceChildren(...groups.map((group,i)=>{
  const tab=button('',()=>{
   if(locked()||index===i)return;
   index=i;changed();drawFiles();
  });
  tab.dataset.groupId=group.id;
  tab.disabled=locked();
  tab.setAttribute('aria-pressed',String(group===selection));
  tab.setAttribute('aria-label',group.name+'，'+group.files.length+' 条视频');
  const label=document.createElement('span');label.textContent=group.name;label.title=group.name;
  const count=document.createElement('small');count.textContent=group.files.length+' 条';
  tab.append(label,count);
  return tab;
 }));
 if(focused)Array.from(list.children).find(tab=>tab.dataset.groupId===focused)?.focus();
}
function openGroupEditor(group){
 if(locked())return;
 groupToRename=group;
 const dialog=$('#groupDialog');
 $('#groupDialogTitle').textContent=group?'重命名分类':'新增分类';
 $('#groupName').value=group?.name||'';
 $('#groupError').textContent='';
 dialog.showModal();
 $('#groupName').focus();$('#groupName').select();
}
$('#groupDialog form').onsubmit=event=>{
 event.preventDefault();
 if(locked())return;
 const title=$('#groupName').value.trim();
 if(!title||/[<>:"/\\|?*\x00-\x1f]/.test(title)||/[. ]$/.test(title)){
  $('#groupError').textContent='请输入有效分类名称，名称末尾不能使用英文句点。';return;
 }
 if(groups.some(group=>group!==groupToRename&&group.name.toLowerCase()===title.toLowerCase())){
  $('#groupError').textContent='已有同名分类，请换一个名称。';return;
 }
 if(groupToRename)groupToRename.name=title;
 else if(groups.length<20){
  groups.push({id:crypto.randomUUID(),name:title,files:[]});
  index=groups.length-1;
 }else{
  $('#groupError').textContent='最多 20 个分类。';return;
 }
 $('#groupDialog').close();changed();drawFiles();
};
$('#closeGroup').onclick=()=>$('#groupDialog').close();
function changed(immediate=false) {
 drawSettings();
 updateButtons();
 clearTimeout(saving);
 if(immediate===true)void api('convert/draft',data()).catch(fail);
 else saving=setTimeout(()=>api('convert/draft',data()).catch(fail),450);
}
let previewSequence=0;
async function preview(file,force=false) {
 const sequence=++previewSequence;
 $('#previewName').textContent=displayName(file);
 $('#previewSource').textContent=fileOrigin(file)+' · 正在准备预览…';
 const player=$('#player');player.onloadeddata=null;player.onerror=null;player.removeAttribute('src');player.load();
 if(!$('#preview').open)$('#preview').showModal();
 try{const item=await api('studio/preview',{file,force});if(sequence!==previewSequence||!$('#preview').open)return;
 $('#previewSource').textContent=fileOrigin(file)+(item.converted?' · 兼容预览，原视频不变':'')+(item.truncated?' · 预览前 '+item.limitSeconds+' 秒':'');
 player.onerror=()=>{if(sequence!==previewSequence)return;if(!force)void preview(file,true).catch(fail);else $('#previewSource').textContent='预览无法解码，请用系统播放器打开原视频。';};
 player.onloadeddata=()=>{if(!player.videoWidth&&!force)void preview(file,true).catch(fail);};
 player.src='/api/studio/media?id='+encodeURIComponent(item.id)+'&token='+encodeURIComponent(token);
 }catch(error){if(sequence===previewSequence)$('#previewSource').textContent='预览失败：'+error.message;throw error;}
}
$('#preview').onclose=()=>{previewSequence++;$('#player').onerror=null;$('#player').onloadeddata=null;$('#player').removeAttribute('src');$('#player').load();};
function drawFiles() {
 const group=groups[index];
 const records=new Map();
 for(const job of state.jobs){
   if(job.sourceCompat||typeof job.input!=='string'||(job.groupId?job.groupId!==group.id:job.name!==(group.legacyName||group.name)))continue;
   const key=pathKey(job.input),previous=records.get(key);
   const row=previous&&batchOf(previous[0])===batchOf(job)?previous:[];
   row.push(job);
   records.set(key,row);
 }
 const stamp=JSON.stringify([group.id,group.name,group.files,count(),[...records.values()].flat().map(job=>[job.id,job.status,job.percent,job.message]),locked()]);
 if(stamp===lastTable)return;
 lastTable=stamp;
 const body=$('#files');
 body.replaceChildren();
 $('#empty').hidden=group.files.length>0;
 for(const [i,file] of group.files.entries()){
   const rows=records.get(pathKey(file))||[];
   const row=body.insertRow();
   const selection=row.insertCell();selection.className='selection-cell';
   const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=materialSelection(group).has(pathKey(file));checkbox.disabled=locked();checkbox.setAttribute('aria-label','选择 '+displayName(file));
   row.classList.toggle('is-selected',checkbox.checked);
   checkbox.onchange=()=>{checkbox.checked?materialSelection(group).add(pathKey(file)):materialSelection(group).delete(pathKey(file));row.classList.toggle('is-selected',checkbox.checked);updateMaterialSelection();};
   selection.append(checkbox);
   const first=row.insertCell();
   first.title=file;
   const title=document.createElement('div');title.className='file-title';title.textContent=displayName(file);
   const origin=document.createElement('div');origin.className='file-origin';origin.textContent=fileOrigin(file);
   first.append(title,origin);
   row.insertCell().textContent=rows[0]?.inputDuration?rows[0].inputDuration.toFixed(1)+' 秒':'—';
   const done=rows.filter(job=>job.status==='done').length;
   row.insertCell().textContent=rows.length?done+'/'+rows.length:count()+' 份';
   const active=rows.find(job=>job.status==='running');
   const failed=rows.filter(job=>job.status==='error').length;
   const state=active?'处理中 '+(active.percent||0)+'%':failed?'失败 '+failed+' 条':rows.some(job=>job.status==='queued')?'等待':rows.length?statuses[rows.at(-1).status]:'待处理';
   const cell=row.insertCell();cell.textContent=state;cell.title=rows.find(job=>job.status==='error')?.message||'';
   const actions=row.insertCell();
   const play=button('预览',act(()=>preview(file)));
   const remove=button('移除',()=>removeMaterials(group,[file]));
   remove.disabled=locked();
   actions.append(play,' ',remove);
 }
}
function recheckOutput(file){
 sessionStorage.setItem('yidaobujian-watermark-recheck',JSON.stringify(file));
 const nav=parent.document.querySelector('nav [data-page="watermark"]');
 if(nav)nav.click();
 else location.assign('/watermark-check#'+token);
}
function materialSelection(group=currentGroup()){
 if(!selectedMaterials.has(group))selectedMaterials.set(group,new Set());
 return selectedMaterials.get(group);
}
function completedFiles(group=currentGroup()){
 const records=new Map();
 for(const job of state.jobs){
  if(job.sourceCompat||typeof job.input!=='string'||(job.groupId?job.groupId!==group.id:job.name!==(group.legacyName||group.name)))continue;
  const key=pathKey(job.input),previous=records.get(key);
  const rows=previous&&batchOf(previous[0])===batchOf(job)?previous:[];rows.push(job);records.set(key,rows);
 }
 return group.files.filter(file=>{const rows=records.get(pathKey(file));return rows?.length&&rows.every(job=>job.status==='done');});
}
function updateMaterialSelection(){
 const group=currentGroup(),selected=materialSelection(group),keys=new Set(group.files.map(pathKey));
 for(const key of selected)if(!keys.has(key))selected.delete(key);
 $('#selectedFilesCount').textContent='已选 '+selected.size+' / '+group.files.length+' 条';
 $('#selectFiles').checked=!!group.files.length&&selected.size===group.files.length;
 $('#selectFiles').indeterminate=selected.size>0&&selected.size<group.files.length;
 $('#selectFiles').disabled=locked()||!group.files.length;
 $('#removeSelectedFiles').disabled=locked()||!selected.size;
 $('#removeCompletedFiles').disabled=locked()||!completedFiles(group).length;
}
function removeMaterials(group,files){
 if(locked()||!files.length)return;
 const keys=new Set(files.map(pathKey)),removed=group.files.filter(file=>keys.has(pathKey(file)));
 if(!removed.length)return;
 removedGroups.set(group,removed);group.files=group.files.filter(file=>!keys.has(pathKey(file)));
 changed(true);drawFiles();message('已从「'+group.name+'」移除 '+removed.length+' 条，可撤销；视频文件保留。');
}
$('#selectFiles').onchange=()=>{
 if(locked())return;
 const selected=materialSelection();selected.clear();
 if($('#selectFiles').checked)for(const file of currentGroup().files)selected.add(pathKey(file));
 lastTable='';drawFiles();updateMaterialSelection();
};
$('#removeSelectedFiles').onclick=()=>removeMaterials(currentGroup(),currentGroup().files.filter(file=>materialSelection().has(pathKey(file))));
$('#removeCompletedFiles').onclick=()=>removeMaterials(currentGroup(),completedFiles());
function historyRows(){
 const jobs=state.jobs.filter(job=>!job.sourceCompat),filter=$('#historyFilter').value;
 const last=jobs.at(-1);
 return (filter==='batch'?jobs.filter(job=>batchOf(job)===batchOf(last)):filter==='failed'?jobs.filter(job=>['error','canceled'].includes(job.status)):jobs).slice().reverse();
}
function updateHistorySelection(){
 const ended=historyRows().slice(0,historyLimit).filter(job=>terminal.has(job.status));
 const all=ended.length&&ended.every(job=>selectedRecords.has(job.id));
 $('#historySelectAll').textContent=all?'取消全选':'全选';
 $('#historySelectAll').disabled=!ended.length;
 $('#historyRemoveSelected').disabled=!selectedRecords.size;
 $('#historySelection').textContent='当前显示 '+Math.min(historyLimit,historyRows().length)+' / '+historyRows().length+' 条 · 已选 '+selectedRecords.size+' 条';
}
$('#historyFilter').onchange=()=>{selectedRecords.clear();historyLimit=150;lastHistory='';drawHistory(state.jobs.filter(job=>!job.sourceCompat));};
$('#historySelectAll').onclick=()=>{
 const ended=historyRows().slice(0,historyLimit).filter(job=>terminal.has(job.status));
 const select=ended.some(job=>!selectedRecords.has(job.id));
 for(const job of ended)select?selectedRecords.add(job.id):selectedRecords.delete(job.id);
 lastHistory='';drawHistory(state.jobs.filter(job=>!job.sourceCompat));
};
$('#historyRemoveSelected').onclick=()=>requestCleanup([...selectedRecords]);
function requestCleanup(ids){
 const ended=state.jobs.filter(job=>!job.sourceCompat&&terminal.has(job.status)&&(!ids||ids.includes(job.id)));
 if(!ended.length)return;
 cleanupRequest=ids?{ids:ended.map(job=>job.id)}:{};
 $('#cleanupError').textContent='';
 $('#cleanupNote').textContent='将清理 '+ended.length+' 条'+(ids?'所选':'已结束')+'处理记录。';
 $('#cleanupDialog').showModal();
}
$('#cancelCleanup').onclick=()=>$('#cleanupDialog').close();
$('#confirmCleanup').onclick=act(async()=>{
 const request=cleanupRequest;if(!request)return;
 $('#confirmCleanup').disabled=true;$('#confirmCleanup').textContent='正在清理…';
 try{
  const result=await api('convert/records/remove',request);
  cleanupRequest=null;$('#cleanupDialog').close();await refresh();
  const note='已清理 '+result.removed+' 条记录，视频文件保留。';
  message(note);$('#historyMessage').textContent=note;
 }finally{$('#confirmCleanup').disabled=false;$('#confirmCleanup').textContent='确认清理';}
});
function drawHistory(jobs) {
 const existing=new Set(jobs.map(job=>job.id));
 for(const id of selectedRecords)if(!existing.has(id))selectedRecords.delete(id);
 if(!$('#historyDialog').open)return;
 const rows=historyRows();
 const stamp=JSON.stringify([historyLimit,$('#historyFilter').value,rows.length,rows.slice(0,historyLimit).map(j=>[j.id,j.status,j.percent,j.message])]);
 updateHistorySelection();
 if(stamp===lastHistory)return;
 lastHistory=stamp;
 const panel=$('#jobs');panel.replaceChildren();
 if(!rows.length){panel.textContent='当前没有相符的处理记录';return;}
 for(const job of rows.slice(0,historyLimit)){
   const item=document.createElement('div');item.className='job';
   const title=document.createElement('strong');title.textContent=job.basename||displayName(job.input||'视频');
   const select=document.createElement('input');select.type='checkbox';select.checked=selectedRecords.has(job.id);select.disabled=!terminal.has(job.status);select.setAttribute('aria-label','选择记录 '+title.textContent);
   select.onchange=()=>{select.checked?selectedRecords.add(job.id):selectedRecords.delete(job.id);updateHistorySelection();};
   const heading=document.createElement('div');heading.className='record-heading';heading.append(select,title);item.append(heading);
   const detail=document.createElement('div');detail.textContent=(statuses[job.status]||'')+' · '+job.message;
   const bar=document.createElement('progress');bar.max=100;bar.value=job.percent||0;
   item.append(detail,bar);
   const actions=document.createElement('div');actions.className='actions';
   if(job.file){
    actions.append(button('预览成品',act(()=>preview(job.file))),button('打开目录',act(()=>openResult(job.id))));
    if(job.edit?.mode==='watermark')actions.append(button('复检成品',act(()=>recheckOutput(job.file))));
   }
   if(terminal.has(job.status))actions.append(button('删除记录',()=>requestCleanup([job.id])));
   item.append(actions);panel.append(item);
 }
 if(rows.length>historyLimit){
  const more=button('显示更多记录',()=>{historyLimit+=150;lastHistory='';drawHistory(jobs);});
  panel.append(more);
 }
}

function addFiles(group,files) {
 const unique=new Map([...group.files,...files].map(file=>[pathKey(file),file]));
 if(unique.size>300)throw Error('每个分类最多 300 个视频。');
 const added=Math.max(0,unique.size-group.files.length);
 group.files=[...unique.values()];changed();drawFiles();
 return added;
}
async function pick(kind) {
 if(locked())return;
 const group=groups[index];
 picking=true;message('正在为「'+group.name+'」选择素材…');updateButtons();
 try{
   const result=await api('studio/pick',{kind});
   $('#browserPick').hidden=true;
   if(result.files.length){const added=addFiles(group,result.files);message('「'+group.name+'」已添加 '+added+' 条素材。');}
   else message(kind==='folder'?'目录中没有可导入的视频，或已取消选择。':'');
 }catch(error){$('#browserPick').hidden=false;throw error;}
 finally{picking=false;updateButtons();drawFiles();}
}
async function upload(files,group) {
 if(locked())return;
 const videos=files.filter(file=>/\.(mp4|mov|m4v|mkv|avi|webm)$/i.test(file.name));
 if(!videos.length)throw Error('未找到支持的视频文件。');
 if(videos.length+group.files.length>300)throw Error('每个分类最多 300 个视频。');
 importing=true;updateButtons();
 let succeeded=0;
 const errors=[];
 try{
   for(const [i,video] of videos.entries()){
     message('「'+group.name+'」导入 '+(i+1)+' / '+videos.length+' · '+video.name);
     try {
       const response=await fetch('/api/convert/upload?name='+encodeURIComponent(video.name),{method:'POST',headers:{'X-Tool-Token':token},body:video});
       const result=await response.json();
       if(!response.ok||!result.file)throw Error(result.error||'导入失败');
       group.files.push(result.file);succeeded++;
     }catch(error){errors.push(video.name+' · '+error.message);}
   }
   message('「'+group.name+'」已导入 '+succeeded+' 个'+(errors.length?'，失败 '+errors.length+' 个 · '+errors[0]:''));
 }finally{importing=false;changed();drawFiles();}
}
async function readEntry(entry,out) {
 if(!entry||out.length>300)return;
 if(entry.isFile){out.push(await new Promise((resolve,reject)=>entry.file(resolve,reject)));return;}
 if(!entry.isDirectory)return;
 const reader=entry.createReader();
 for(;;){
   const entries=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
   if(!entries.length||out.length>300)break;
   for(const child of entries)await readEntry(child,out);
 }
}
for(const key of ['mode','aspect','fit']){
 for(const control of document.querySelectorAll('[data-'+key+']'))control.onclick=()=>{
  if(key==='mode')mode=control.dataset.mode;
  if(key==='aspect')aspect=control.dataset.aspect;
  if(key==='fit')fit=control.dataset.fit;
  changed();lastTable='';drawFiles();
 };
}
for(const id of [...Object.keys(values),'skipIdentical'].filter(id=>id!=='hookFolder'))$('#'+id).onchange=()=>{changed();lastTable='';drawFiles();};
$('#batchScope').onchange=changed;
$('#addGroup').onclick=()=>openGroupEditor(null);
$('#renameGroup').onclick=()=>openGroupEditor(currentGroup());
$('#deleteGroup').onclick=()=>{
 if(locked()||groups.length<=1||currentGroup().files.length)return;
 groups.splice(index,1);index=Math.min(index,groups.length-1);changed();drawFiles();
};
$('#clearFiles').onclick=()=>{
 if(locked())return;
 groupToClear=currentGroup();
 $('#clearGroupNote').textContent='从「'+groupToClear.name+'」移除 '+groupToClear.files.length+' 条素材记录。';
 $('#clearGroup').showModal();
};
$('#confirmClearGroup').onclick=()=>{
 if(locked())return;
 removedGroups.set(groupToClear,[...groupToClear.files]);
 groupToClear.files=[];$('#clearGroup').close();changed(true);drawFiles();
};
$('#undoClearFiles').onclick=()=>{
 if(locked())return;
 const group=currentGroup(),removed=removedGroups.get(group);
 if(!removed)return;
 group.files=[...new Set([...removed,...group.files])];removedGroups.delete(group);
 changed(true);drawFiles();message('已恢复「'+group.name+'」的素材列表。');
};
$('#pickVideo').onclick=act(()=>pick('videos'));
$('#pickFolder').onclick=act(()=>pick('folder'));
$('#browserPick').onclick=()=>{
 if(locked())return;
 const group=currentGroup();
 picking=true;updateButtons();
 const reset=()=>{input.remove();picking=false;updateButtons();};
 const input=document.createElement('input');
 input.type='file';input.accept='.mp4,.mov,.m4v,.mkv,.avi,.webm';input.multiple=true;input.hidden=true;
 input.onchange=()=>{const selected=Array.from(input.files);reset();if(selected.length)void upload(selected,group).catch(fail);};
 input.oncancel=reset;
 document.body.append(input);
 try{input.click();}catch(error){reset();fail(error);}
};
$('#pastePaths').onclick=()=>{
 if(locked())return;
 pasteGroup=currentGroup();$('#pasteTitle').textContent='粘贴素材路径 · '+pasteGroup.name;$('#paste').showModal();
};
$('#importPaths').onclick=act(async()=>{
 if(locked())return;
 const group=pasteGroup;
 picking=true;$('#importPaths').disabled=true;updateButtons();
 try{
  const result=await api('studio/import',{kind:'videos',text:$('#paths').value});
  const added=addFiles(group,result.files);$('#paths').value='';$('#paste').close();message('「'+group.name+'」已添加 '+added+' 条素材。');
 }finally{picking=false;$('#importPaths').disabled=false;updateButtons();drawFiles();}
});
$('#pickOutput').onclick=act(async()=>{
 message('正在打开目录选择窗口…');
 const result=await api('studio/pick',{kind:'output',initialPath:outputPath()});
 if(result.files[0]){$('#output').value=result.files[0];changed();}
 message('');
});
async function openResult(id){
 const result=await api('convert/open',id?{id}:{});
 const note='已打开成品目录：'+result.directory;
 message(note);
 if($('#historyDialog').open)$('#historyMessage').textContent=note;
}
$('#openOutput').onclick=act(()=>openResult());
$('#advanced').onclick=()=>$('#options').showModal();
$('#manual').onclick=()=>$('#ranges').showModal();
$('#creativeOptions').onclick=()=>$('#creativeSettings').showModal();
$('#chooseHook').onclick=act(async()=>{const r=await api('studio/pick',{kind:'output',purpose:'hook-folder',initialPath:$('#hookFolder').value});if(r.files[0]){$('#hookFolder').value=r.files[0];changed();}});
$('#help').onclick=()=>$('#helpDialog').showModal();
$('#history').onclick=()=>{$('#historyDialog').showModal();$('#historyMessage').textContent='';lastHistory='';drawHistory(state.jobs.filter(job=>!job.sourceCompat));};
$('#dropZone').ondragover=event=>{event.preventDefault();$('#dropZone').classList.add('over');};
$('#dropZone').ondragleave=()=>$('#dropZone').classList.remove('over');
$('#dropZone').ondrop=async event=>{
 event.preventDefault();
 $('#dropZone').classList.remove('over');
 if(locked())return;
 const group=currentGroup();
 picking=true;updateButtons();
 const files=[];
 const entries=[...event.dataTransfer.items].map(item=>item.webkitGetAsEntry?.()).filter(Boolean);
 try{
   if(entries.length){for(const entry of entries)await readEntry(entry,files);}
   else files.push(...event.dataTransfer.files);
   picking=false;await upload(files,group);
 }catch(error){fail(error);}finally{picking=false;updateButtons();drawFiles();}
};
$('#start').onclick=act(async()=>{
 if(locked())return;
 if(!Number.isInteger(count())||count()<1||count()>50)throw Error('每条生成份数需为 1–50。');
 const request=data();
 request.groups=sourceGroups();
 submitting=true;updateButtons();message('正在读取 '+request.groups.map(group=>'「'+group.name+'」').join('、')+' 中的素材…');
 try{
   const result=await api('convert/add',request);
   message('已加入 '+result.count+' 个视频'+(result.skipped?'，跳过 '+result.skipped+' 个完全相同文件':''));
 }finally{submitting=false;await refresh();}
});
$('#stop').onclick=act(async()=>{await api('convert/cancel',{});await refresh();});
$('#clear').onclick=$('#clearRecords').onclick=()=>requestCleanup();
function receiveWatermarkReview(){
 if(locked())return;
 const key='yidaobujian-watermark-review';
 const raw=sessionStorage.getItem(key);
 if(!raw)return;
 const request=JSON.parse(raw);
 const files=Array.isArray(request)?request:request?.files;
 if(!Array.isArray(files)||!files.length){sessionStorage.removeItem(key);return;}
 let group=groups.find(item=>item.name==='暗印检测');
 if(!group){
  if(groups.length>=20){message('分类已满，请先为暗印检测素材腾出一个分类。');return;}
  group={id:crypto.randomUUID(),name:'暗印检测',files:[]};
  groups.push(group);
 }
 const merged=[...new Set([...group.files,...files])];
 if(merged.length>300){message('暗印检测分类已满，暂未导入。');return;}
 group.files=merged;
 index=groups.indexOf(group);
 $('#batchScope').value='current';
 mode='watermark';
 if(request?.enhanced===true)$('#preset').value='quality';
 sessionStorage.removeItem(key);
 drawGroupMenu();
 changed();drawFiles();
 message('已带入 '+files.length+' 条已检测素材，请确认处理设置。');
}
async function refresh() {
 if(polling)return;
 polling=true;
 try{
   state=await api('convert/state');
   busy=state.checking||state.active>0||state.jobs.some(job=>job.status==='queued');
   const jobs=state.jobs.filter(job=>!job.sourceCompat);
   const last=jobs.at(-1);
   latest=last?jobs.filter(job=>batchOf(job)===batchOf(last)):[];
   const ended=latest.filter(job=>terminal.has(job.status)).length;
   $('#status').textContent=state.checking?'正在读取素材…':latest.length?'本批 '+ended+' / '+latest.length+' 已结束 · 成功 '+latest.filter(job=>job.status==='done').length+' · 失败 '+latest.filter(job=>job.status==='error').length:'准备开始';
   $('#total').value=latest.length?latest.reduce((sum,job)=>sum+(terminal.has(job.status)?100:(job.percent||0)),0)/latest.length:0;
   receiveWatermarkReview();
   updateButtons();drawFiles();drawHistory(jobs);
 }finally{polling=false;}
}
(async()=>{
 const [current,stored]=await Promise.all([api('convert/state'),api('convert/draft')]);
 const draft=stored.draft;
 const migrateGroups=draft?.groups?.some(group=>!group.id);
 if(draft?.groups?.length)groups=draft.groups.map(group=>group.id?group:{...group,id:crypto.randomUUID(),legacyName:group.name});
 index=Math.max(0,groups.findIndex(group=>group.id===draft?.activeGroupId));
 $('#batchScope').value=draft?.batchScope==='all'?'all':'current';
 const options=draft?.batchOptions;
 mode=Object.hasOwn(hints,options?.mode)?options.mode:'variant';
 aspect=Object.hasOwn(dimensions,options?.aspect)?options.aspect:'source';
 fit=options?.fit==='cover'?'cover':'blur';
 for(const [id,fallback] of Object.entries(values)){
   const saved=options?.[id]??(id==='preset'&&Object.hasOwn(presets,draft?.preset)?draft.preset:id==='copies'&&draft?1:fallback);
   if(typeof fallback==='boolean')$('#'+id).checked=saved;
   else $('#'+id).value=saved;
 }
 $('#skipIdentical').checked=draft?.skipIdentical!==false;
 $('#output').value=draft?.output||current.output;

 drawGroupMenu();drawSettings();updateButtons();if(migrateGroups)await api('convert/draft',data());await refresh();
 setInterval(()=>refresh().catch(fail),1500);
})().catch(fail);
