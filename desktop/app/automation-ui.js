'use strict';
const $=s=>document.querySelector(s),token=location.hash.slice(1)||sessionStorage.getItem('tool-token');if(token)sessionStorage.setItem('tool-token',token);history.replaceState(null,'',location.pathname);const fresh=()=>({name:'商品 '+(products.length+1),videos:[],images:[],hook:'',count:1});let products=[{name:'商品 1',videos:[],images:[],hook:'',count:1}],protect=true,tab='完整流程',target,saveTimer,busy=false,submitting=false,historyLimit=50;
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));async function api(p,data){const r=await fetch('/api/'+p,{method:data===undefined?'GET':'POST',headers:{'X-Tool-Token':token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});const v=await r.json();if(r.status===404&&p==='automation/records/remove')throw Error('后台仍为旧版本，请在溯源下载点击「退出工具」后重新打开 yidaobujian。');if(!r.ok)throw Error(v.error);return v;}const act=fn=>async()=>{try{await fn();}catch(e){$('#message').textContent=e.message;}};
function payload(){return{products,settings:{...mixSettings(),output:$('#output').value,format:$('#format').value,durationMode:'natural',combination:$('#combination').value,aspect:$('#aspect').value,sliceMin:Number($('#sliceMin').value),sliceMax:Number($('#sliceMax').value),maxClips:Number($('#maxClips').value),subtitleMode:$('#subtitleMode').value,subtitleText:$('#subtitleText').value,subtitleFile:$('#subtitleFile').value,subtitleSize:Number($('#subtitleSize').value),subtitlePosition:$('#subtitlePosition').value,originalVolume:Number($('#originalVolume').value)/100,musicFile:$('#musicFile').value,bgm:$('#bgm').checked,volume:Number($('#volume').value)/100,assets:$('#assets').checked,protect,accelerate:$('#accelerate').checked}};}
function updateStartButton() { $('#start').disabled = busy || submitting || !products.some(product => product.videos.length); }

const chosenForUpload=new Set(), selectedResultIds=new Set();
let recordJobs=[],recordRows=[];
const isEndedRecord=job=>['done','error','canceled'].includes(job.status);
function resultSelectionState(){
 const eligible=recordRows.filter(isEndedRecord);
 $('#selectAllResults').disabled=!eligible.length;
 $('#selectAllResults').textContent=eligible.length&&eligible.every(job=>selectedResultIds.has(job.id))?'取消全选':'全选';
 $('#removeSelectedResults').disabled=!selectedResultIds.size;
 $('#clear').disabled=!recordJobs.some(isEndedRecord);
 $('#resultSelectionCount').textContent='当前显示 '+recordRows.length+' 条 · 已选 '+selectedResultIds.size+' 条';
}
async function clearResultRecords(ids){
 const jobs=recordJobs.filter(job=>isEndedRecord(job)&&(!ids||ids.includes(job.id)));
 if(!jobs.length||!await yidaobujianConfirmRecordCleanup(jobs.length))return;
 try{
  const result=await api('automation/records/remove',ids?{ids:jobs.map(job=>job.id)}:{});
  $('#resultActionMessage').textContent='已清理 '+result.removed+' 条记录，成品文件保留。';await refresh();
 }catch(error){$('#resultActionMessage').textContent=error.message;throw error;}
}
$('#selectAllResults').onclick=act(async()=>{
 const rows=recordRows.filter(isEndedRecord),select=rows.some(job=>!selectedResultIds.has(job.id));
 for(const job of rows){select?selectedResultIds.add(job.id):selectedResultIds.delete(job.id);if(job.file){select?chosenForUpload.add(job.file):chosenForUpload.delete(job.file);}}
 await refresh();
});
$('#removeSelectedResults').onclick=act(()=>clearResultRecords([...selectedResultIds]));
$('#clear').onclick=act(()=>clearResultRecords());
const removedMaterials=new WeakMap();
$('#sendChosen').onclick=()=>{try{yidaobujianSendToQianchuan([...chosenForUpload.values()]);}catch(error){$('#message').textContent=error.message;}};
function renderMaterialList() {
  const list=$('#materialList');
  if(!list)return;
  list.replaceChildren();
  if(!products[mixProduct]?.videos.length){
    const note=document.createElement('p');
    note.textContent='导入视频开始混剪。切片混剪至少需要两条素材。';
    list.append(note);return;
  }
  for(const [productIndex,product] of products.entries()){
    const section=document.createElement('details');
    if(productIndex!==mixProduct)continue; section.open=true;
    const caption=document.createElement('summary');
    caption.textContent=(product.name||'未命名商品')+' · '+product.videos.length+' 条视频';
    section.append(caption);
    for(const [index,file] of product.videos.entries()){
      const row=document.createElement('div');
      row.className='row media-item';
      const name=document.createElement('span');
      name.textContent=file.split(/[\\/]/).at(-1);
      name.title=file;
      const preview=document.createElement('button');
      preview.type='button';preview.textContent='预览';preview.onclick=()=>previewVideo(file);
      const remove=document.createElement('button');
      remove.type='button';remove.textContent='移除';
      remove.onclick=()=>{product.videos.splice(index,1);draw();save();};
      row.append(name,preview,remove);
      section.append(row);
    }
    list.append(section);
  }
}
let previewOrder=0, previewFile='', previewFallback=false, previewNote='';
const resultMessages=new Map(), openingResults=new Set();
async function previewVideo(file) {
  const request=++previewOrder;
  try{
    previewFile='';
    $('#previewPlayer').pause();$('#previewPlayer').removeAttribute('src');$('#previewPlayer').load();
    previewFile=file;previewFallback=false;previewNote='';
    $('#previewTitle').textContent=file.split(/[\\/]/).at(-1);
    $('#previewNotice').textContent='正在打开预览…';
    if(!$('#videoPreview').open)$('#videoPreview').showModal();
    const media=await api('studio/preview',{file});
    if(request!==previewOrder)return;
    previewNote=media.truncated?'兼容预览前 '+media.limitSeconds+' 秒，原视频不变。':media.converted?'兼容预览，原视频不变。':'';
    $('#previewTitle').textContent=file.split(/[\\/]/).at(-1);
    $('#previewPlayer').src='/api/studio/media?id='+encodeURIComponent(media.id)+'&token='+encodeURIComponent(token);
    if(!$('#videoPreview').open)$('#videoPreview').showModal();
  }catch(error){if(request===previewOrder)$('#previewNotice').textContent=error.message;}
}
$('#previewPlayer').onloadeddata=()=>{$('#previewNotice').textContent=previewNote||(previewFallback?'兼容预览，最多显示前 60 秒。':'');};
$('#previewPlayer').onerror=async()=>{
  if(!$('#previewPlayer').getAttribute('src')||!previewFile)return;
  if(previewFallback){$('#previewNotice').textContent='网页无法播放，请点击系统播放器。';return;}
  const request=previewOrder;previewFallback=true;
  $('#previewNotice').textContent='正在准备兼容预览…';
  try{
    const media=await api('watermark/preview',{file:previewFile,force:true});
    if(request!==previewOrder)return;
    $('#previewPlayer').src='/api/studio/media?id='+encodeURIComponent(media.id)+'&token='+encodeURIComponent(token);
  }catch(error){if(request===previewOrder)$('#previewNotice').textContent=error.message;}
};
$('#playInSystem').onclick=async()=>{
  const request=previewOrder;
  try{await api('watermark/play',{file:previewFile});if(request===previewOrder)$('#previewNotice').textContent='已交给系统播放器。';}
  catch(error){if(request===previewOrder)$('#previewNotice').textContent=error.message;}
};
async function openJobResult(job){
  if(openingResults.has(job.id))return;
  openingResults.add(job.id);
  resultMessages.set(job.id,'正在打开成品目录…');
  try{
    const result=await api('automation/open',{id:job.id});
    resultMessages.set(job.id,'已打开 '+result.directory);
  }catch(error){resultMessages.set(job.id,error.message);}
  finally{openingResults.delete(job.id);try{await refresh();}catch(error){$('#message').textContent=error.message;}}
}
$('#closePreview').onclick=()=>$('#videoPreview').close();
$('#videoPreview').onclose=()=>{
  previewOrder++;previewFile='';
  $('#previewPlayer').removeAttribute('src');
  $('#previewPlayer').load();
};
$('#resultFilter').onchange=()=>{selectedResultIds.clear();chosenForUpload.clear();historyLimit=50;void refresh().catch(error=>$('#message').textContent=error.message);};
function batchProgress(jobs) {
  const batch = job => job.directory?.replace(/[\\/][^\\/]+[\\/]*$/, '') || job.id;
  const latest = jobs.findLast(job => ['running', 'queued'].includes(job.status)) || jobs.at(-1);
  const current = latest ? jobs.filter(job => batch(job) === batch(latest)) : [];
  const count = status => current.filter(job => job.status === status).length;
  const ended = count('done') + count('error') + count('canceled');
  const partial = current.reduce((sum, job) => sum + (job.status === 'running' ? Math.min(99, Math.max(0, Number(job.percent) || 0)) / 100 : 0), 0);
  return {
    current,
    percent: current.length ? Math.floor((ended + partial) / current.length * 100) : 0,
    totals: current.length
      ? '已结束 ' + ended + '/' + current.length + ' 条 · 成功 ' + count('done') + ' · 失败 ' + count('error') + ' · 已停止 ' + count('canceled') + ' · 等待 ' + count('queued')
      : '暂无批次',
  };
}

function editingVisibility(){ updateMixEditor(); $('#sliceSettings').hidden=$('#combination').value!=='slice';const mode=$('#subtitleMode').value;for(const id of ['subtitleText','subtitleFile','subtitleSize','subtitlePosition'])$('#'+id).closest('label').hidden=mode==='none'||id==='subtitleText'&&mode!=='text'||id==='subtitleFile'&&mode!=='srt';$('#volume').disabled=!$('#bgm').checked;}
function save(){editingVisibility();clearTimeout(saveTimer);saveTimer=setTimeout(()=>api('automation/draft',payload()).catch(e=>$('#message').textContent=e.message),400);matrix();}
function draw(){ updateMixProducts(); renderMaterialList(); updateStartButton(); $('#products').innerHTML=products.map((p,i)=>`<div class="product"><div class="row"><input aria-label="商品 ${i+1} 名称" data-name="${i}" value="${escape(p.name)}"><button data-delete="${i}">移除</button></div><div class="files">视频 ${p.videos.length} 条 · 商品图 ${p.images.length} 张<br>${p.videos.map(f=>escape(f.split(/[\\/]/).pop())).join('<br>')}</div><div class="row"><button data-pick="${i}" data-kind="videos">选择视频</button><button data-pick="${i}" data-kind="folder">选择文件夹</button><button data-path="${i}" data-kind="videos">粘贴路径</button></div><hr><div class="row"><button data-pick="${i}" data-kind="hook">固定开头</button><button data-path="${i}" data-kind="hook">粘贴开头</button><button data-clear="${i}" data-kind="hook">清除</button></div><div class="files">${p.hook?escape(p.hook.split(/[\\/]/).pop()):'未设置 · 组合顺序自动变化'}<br>固定开头完整保留，不截取 3 秒。</div><details ${p.images.length?'open':''}><summary>插图混剪 · 单视频加 5 张图片</summary><div class="row"><button data-pick="${i}" data-kind="images">选择图片</button><button data-path="${i}" data-kind="images">粘贴图片</button><button data-clear="${i}" data-kind="images">清空图片</button></div><small>5 张图片全屏尾接，每张 1.5 秒。</small></details><div class="counts"><button data-count="${i}" data-value="1">先出 1 条</button><button data-count="${i}" data-value="10">10 条</button><button data-count="${i}" data-value="50">50 条</button></div><label>目标成片总量（可自定义 1–999）<input type="number" min="1" max="999" aria-label="商品 ${i+1} 成品数量" data-number="${i}" value="${p.count}"></label></div>`).join('');$('#products').querySelectorAll('[data-name]').forEach(e=>e.oninput=()=>{products[e.dataset.name].name=e.value;$('#mixProduct').options[e.dataset.name].textContent=e.value||'商品 '+(Number(e.dataset.name)+1);save();});$('#products').querySelectorAll('[data-number]').forEach(e=>e.oninput=()=>{products[e.dataset.number].count=Number(e.value);if(Number(e.dataset.number)===mixProduct)$('#mixCount').value=e.value;save();});$('#products').querySelectorAll('[data-count]').forEach(e=>e.onclick=()=>{products[e.dataset.count].count=Number(e.dataset.value);draw();save();});$('#products').querySelectorAll('[data-delete]').forEach(e=>e.onclick=()=>{products.splice(Number(e.dataset.delete),1);draw();save();});$('#products').querySelectorAll('[data-clear]').forEach(e=>e.onclick=()=>{products[e.dataset.clear][e.dataset.kind]=e.dataset.kind==='hook'?'':[];draw();save();});$('#products').querySelectorAll('[data-pick]').forEach(e=>e.onclick=act(async()=>{const p=products[e.dataset.pick],kind=e.dataset.kind,r=await api('studio/pick',{kind});if(!r.files.length)return;if(kind==='hook')p.hook=r.files[0];else {const key=kind==='folder'?'videos':kind;p[key]=[...new Set([...p[key],...r.files])];}draw();save();}));$('#products').querySelectorAll('[data-path]').forEach(e=>e.onclick=()=>{target={index:Number(e.dataset.path),kind:e.dataset.kind};$('#pathsDialog').showModal();});}
const flows={
'完整流程':[['素材扫描','读取素材，按画幅、帧率、色彩分组'],['成品组合','按设置随机、顺序或逐条输出，保留完整片段'],['原声保留','原声可调节音量，画面字幕保留；可叠加文字或SRT'],['固定开头','完整使用指定开头，不按秒截断'],['不拆镜头','保持每条视频内部顺序和结尾'],['资产分流','多素材直接拼接；单片配图可轻量叠加'],['音频混合','低音量 BGM 与原声合成并限制峰值'],['审片导出','成品、封面、来源清单与规格报告']],
'混剪结构':[['完整前贴','完整 A 放在完整 B 前面'],['完整后接','通过组合顺序生成 B+A'],['完整中插','三条完整视频按顺序组合'],['固定首段','指定视频放在每条成品最前面'],['组合轮换','同组排列轮换，超过排列数会复用'],['时长保护','完整素材随机组合，最多270秒；超长素材跳过']],
'画面处理':[['画面完整','保留素材内部时间顺序，不裁镜头'],['画幅适配','保持比例并补边；横屏 1920×1080，竖屏 1080×1920'],['色彩分组','HDR / 高位深当前明确报错，不自动改色'],['护色模式',protect?'已开启：关闭锐化和资产叠加':'已关闭：单片配图允许轻锐化及资产叠加'],['画面保护','多素材不加贴纸、蒙版、纹理或滤镜'],['产品图尾接','使用 5 张商品图，每张 1.5 秒']],
'资产叠加':[['BGM 池','从本地音乐轮换，混合音量由设置决定'],['通用小贴纸','单片配图、护色关闭时，在角落短时显示'],['轻蒙版 / 纹理','单片配图时低透明度短时叠加'],['连接点素材 / 扫光','单片配图轻量窗口叠加；多素材不启用'],['素材实际数量','按可读取文件计数，不使用固定展示数'],['来源说明','读取 yidaobujian 随附素材库；库缺失时仅保留自带 3 首 BGM']],
'音频封面':[['主音频保留','每段原声跟随对应完整视频'],['静音补齐','静音片段补空音轨，保持后续拼接对齐'],['BGM 低混','不替换口播，按设置混合背景音乐'],['音频限幅','限制混合后峰值，避免超幅'],['封面截取','从首段不同时间点截取，保存 JPG']],
'审片导出':[['视频输出','按所选 MOV / MP4 导出'],['封面输出','每条成品对应一张 JPG'],['上传清单','每条成品附 CSV，记录版本、路径与来源'],['规格检查','检查尺寸、音轨、时长和完整解码'],['审片备注','字幕、商品信息与平台规范需人工确认'],['统一归档','封面、清单和报告进入成品旁的“附带文件”']],
'过审增强':[['组合差异','使用不同完整视频顺序，保留内容语义'],['原声字幕同步','原声按模块合成，画面内字幕保持'],['商品露出','不裁掉每段原片结尾'],['BGM 轮换','不同版本轮换本地低音量音乐'],['封装重写','输出新文件并移除旧容器文字元数据'],['实际边界','不保证原创、首发、去重识别或审核通过']]};
function matrix(){$('#tabs').innerHTML=Object.keys(flows).map(k=>`<button data-tab="${k}" class="${tab===k?'active':''}">${k}</button>`).join('')+`<button id="protectButton" class="${protect?'active':''}">护色模式　${protect?'已开启':'已关闭'}</button>`;$('#tabs').querySelectorAll('[data-tab]').forEach(e=>e.onclick=()=>{tab=e.dataset.tab;matrix();});$('#protectButton').onclick=()=>{protect=!protect;save();};$('#matrix').innerHTML=flows[tab].map(([name,note],i)=>`<div class="step"><b><span>${String(i+1).padStart(2,'0')}</span>${name}</b><p>${note}</p></div>`).join('');}
$('#chooseSubtitle').onclick=act(async()=>{const r=await api('studio/pick',{kind:'subtitles'});if(r.files[0]){$('#subtitleFile').value=r.files[0];save();}});
$('#chooseMusic').onclick=act(async()=>{const r=await api('studio/pick',{kind:'music'});if(r.files[0]){$('#musicFile').value=r.files[0];$('#bgm').checked=true;save();}});$('#clearMusic').onclick=()=>{$('#musicFile').value='';save();};
$('#addProduct').onclick=()=>{if(products.length>=20)return;products.push(fresh());draw();save();};$('#closeDialog').onclick=()=>$('#pathsDialog').close();$('#import').onclick=act(async()=>{const r=await api('studio/import',{kind:target.kind,text:$('#paths').value}),p=products[target.index];if(target.kind==='hook')p.hook=r.files[0];else p[target.kind]=[...new Set([...p[target.kind],...r.files])];$('#pathsDialog').close();$('#paths').value='';draw();save();});$('#chooseOutput').onclick=act(async()=>{const r=await api('studio/pick',{kind:'output',initialPath:$('#output').value});if(r.files[0])$('#output').value=r.files[0];save();});['format','bgm','volume','assets','accelerate','combination','aspect','sliceMin','sliceMax','maxClips','subtitleMode','subtitleText','subtitleFile','subtitleSize','subtitlePosition','originalVolume','musicFile'].forEach(id=>$('#'+id).onchange=save);
$('#start').onclick=act(async()=>{validateMixEffects();submitting=true;updateStartButton();$('#message').textContent='检查素材、组合与可用磁盘空间…';try{const r=await api('automation/add',payload());$('#message').textContent='已加入 '+r.count+' 条成品。'+'已按所选方式组合素材，最长约 '+Math.ceil(r.maxDuration)+' 秒（不超过270秒）。'+(r.skipped?'已跳过 '+r.skipped+' 条超长素材。':'');}finally{submitting=false;updateStartButton();await refresh();}});for(const key of ['pause','resume','cancel'])$('#'+key).onclick=act(async()=>{await api('automation/'+key,{});await refresh();});
async function refresh(){const s=await api('automation/state');busy=s.checking||s.jobs.some(j=>['queued','running'].includes(j.status));updateStartButton();$('#pause').disabled=!busy||s.paused||s.checking;$('#resume').disabled=!s.paused;$('#cancel').disabled=!busy;const {percent,totals,current}=batchProgress(s.jobs);$('#topStatus').textContent=s.checking?'检查中':s.paused?(s.active?'暂停中 · 等当前成片完成':'已暂停'):busy?'处理中':'待启动';$('#percent').textContent=percent+'%';$('#progress').value=percent;$('#totals').textContent=totals; $('#warehouse').innerHTML=s.bank.categories.map(c=>`<div class="asset">${escape(c.name)}<strong>${c.count}</strong></div>`).join('');$('#assetSummary').textContent='实际文件 '+s.bank.categories.reduce((n,c)=>n+c.count,0)+' 个';$('#bankSource').textContent=s.bank.external?'本地素材库：'+s.bank.root:'随附素材库未找到；使用 yidaobujian 自带配乐';const view=$('#resultFilter').value;
const shown=view==='batch'?current:view==='failed'?s.jobs.filter(job=>['error','canceled'].includes(job.status)):s.jobs;
updateMixResults(current);
const rows=[...shown.filter(job=>['running','queued'].includes(job.status)),...shown.filter(job=>!['running','queued'].includes(job.status)).reverse()];
recordJobs=s.jobs;recordRows=rows.slice(0,historyLimit);
const existing=new Set(s.jobs.map(job=>job.id)),existingFiles=new Set(s.jobs.map(job=>job.file));
for(const id of selectedResultIds)if(!existing.has(id))selectedResultIds.delete(id);
for(const file of chosenForUpload)if(!existingFiles.has(file))chosenForUpload.delete(file);
resultSelectionState();
const panel=$('#jobs');
panel.replaceChildren();
if(!rows.length){const empty=document.createElement('p');empty.textContent='当前没有相符的成品记录。';panel.append(empty);}
for(const job of rows.slice(0,historyLimit)){
  const row=document.createElement('div');
  row.className='job';
  const name=document.createElement('strong');
  name.textContent=job.name+' / '+job.filename;
  const message=document.createElement('p');
  const elapsed=job.status==='running'&&job.stageStartedAt ? Math.max(0,Math.floor((Date.now()-Date.parse(job.stageStartedAt))/1000)) : null;
  message.textContent=job.message+(Number.isFinite(elapsed)?' · 本阶段 '+elapsed+' 秒':'');
  const progress=document.createElement('progress');
  progress.max=100;progress.value=job.percent||0;
  row.append(name,message,progress);
  if(isEndedRecord(job)){
    const select=document.createElement('input');
    select.type='checkbox';select.checked=selectedResultIds.has(job.id);select.setAttribute('aria-label','选择记录 '+job.filename);
    select.onchange=()=>{select.checked?selectedResultIds.add(job.id):selectedResultIds.delete(job.id);if(job.file){select.checked?chosenForUpload.add(job.file):chosenForUpload.delete(job.file);}resultSelectionState();};
    const label=document.createElement('label');
    label.append(select,job.file?' 选中成品':' 选择记录');
    row.append(label);
  }
  if(job.file&&job.status==='done'){
    const preview=document.createElement('button');
    preview.textContent='预览';preview.onclick=()=>previewVideo(job.file);
    const open=document.createElement('button');
    open.textContent=openingResults.has(job.id)?'正在打开…':'打开目录';
    open.disabled=openingResults.has(job.id);
    open.onclick=()=>{open.disabled=true;open.textContent='正在打开…';void openJobResult(job);};
    row.append(preview,open);
    if(resultMessages.has(job.id)){
      const notice=document.createElement('p');
      notice.className='result-action-status';notice.setAttribute('role','status');
      notice.textContent=resultMessages.get(job.id);
      row.append(notice);
    }
  }
  panel.append(row);
}
if(rows.length>historyLimit){
  const more=document.createElement('button');
  more.textContent='显示更多 · 当前 '+historyLimit+'/'+rows.length;
  more.onclick=act(async()=>{historyLimit+=50;await refresh();});
  panel.append(more);
}
return s;}
let mixProduct = 0;
const mixDefaults = {
  sliceMethod:'random', sliceAudio:'base', mixFit:'contain', sceneThreshold:10, openingSeconds:3, mixTransition:'none', mixTransitionSeconds:.4,
  coverEnabled:false, coverFile:'', coverSeconds:.5,
  overlayFromStart:true, pipEnabled:false, pipFile:'', pipScale:25, pipFull:true, pipPosition:'br', pipOpacity:100,
  stickerEnabled:false, stickerFile:'', stickerScale:15, stickerPosition:'tr', stickerOpacity:100,
  marqueeEnabled:false, marqueeText:'', marqueeSize:40, marqueeColor:'#ffffff', marqueeOpacity:100, marqueeInterval:5,
  advancedEnabled:false, advancedMode:'fixed', mixMirror:false, mixZoomMotion:'off', mixZoomAmplitude:5, mixRotate:0, mixZoom:100, mixCrop:0,
  mixOffsetX:0, mixOffsetY:0, mixBrightness:0, mixContrast:100, mixSaturation:100, mixGamma:100,
  mixSharpen:0, mixDenoise:0, mixFadeIn:0, mixFadeOut:0,
};
function mixSettings() {
  return Object.fromEntries(Object.entries(mixDefaults).map(([id, fallback]) => {
    const control = $('#'+id);
    const value = typeof fallback === 'boolean' ? control.checked : typeof fallback === 'number' ? control.valueAsNumber : control.value;
    return [id, value];
  }));
}
function restoreMixSettings(settings) {
  for (const [id, fallback] of Object.entries(mixDefaults)) {
    const control = $('#'+id);
    if (typeof fallback === 'boolean') control.checked = settings[id] === undefined ? fallback : settings[id] === true;
    else control.value = settings[id] ?? fallback;
  }
  const cleared = [];
  for (const [effect, field, label] of [
    ['cover','coverFile','片头封面'], ['pip','pipFile','画中画'],
    ['sticker','stickerFile','贴纸'], ['marquee','marqueeText','移动文字']
  ]) {
    if ($('#'+effect+'Enabled').checked && !$('#'+field).value.trim()) {
      $('#'+effect+'Enabled').checked = false;
      cleared.push(label);
    }
  }
  $('#mixGpu').value = settings.accelerate === false ? 'cpu' : 'auto';
  return cleared;
}

function validateMixEffects() {
  for (const [effect, field, message] of [
    ['cover','coverFile','请选择片头封面图片，或关闭片头封面。'],
    ['pip','pipFile','请选择画中画视频，或关闭画中画。'],
    ['sticker','stickerFile','请选择贴纸图片，或关闭贴纸。'],
    ['marquee','marqueeText','请填写 1–120 字的移动文字，或关闭移动文字。']
  ]) {
    const control = $('#'+field);
    if (!$('#'+effect+'Enabled').checked) continue;
    const value = control.value.trim();
    if (!value || effect === 'marquee' && value.length > 120) {
      showMixTab('effects');
      document.querySelector('[data-effect-tab="'+effect+'"]').click();
      editingVisibility();
      control.focus();
      throw Error(message);
    }
  }
}
function showMixTab(id) {
  for (const button of document.querySelectorAll('[data-mix-tab]')) {
    button.setAttribute('aria-selected', String(button.dataset.mixTab === id));
  }
  for (const panel of document.querySelectorAll('[data-mix-panel]')) panel.hidden = panel.dataset.mixPanel !== id;
}
function updateMixProducts() {
  if (!products[mixProduct]) mixProduct = Math.max(0, products.length - 1);
  const selector = $('#mixProduct');
  selector.replaceChildren(...products.map((product,index) => new Option(product.name || '商品 '+(index+1), index)));
  selector.value = String(mixProduct);
  $('#mixCount').value = products[mixProduct]?.count ?? 1;
  for (const id of ['mixCount','mixImportVideos','mixImportFolder']) $('#'+id).disabled = !products[mixProduct];
  const count = products[mixProduct]?.videos.length || 0;
  $('#mediaCount').textContent = count+' 条';
  $('#mixClearVideos').disabled = !count;
  $('#mixClearVideos').title = '移除当前商品的全部 '+count+' 条视频';
  $('#mixUndoVideos').hidden = !removedMaterials.has(products[mixProduct]);
  if (!count) {
    const note = document.createElement('p');
    note.textContent = '导入视频开始混剪。切片混剪至少需要两条素材。';
    $('#materialList').replaceChildren(note);
  }
}
function updateMixEditor() {
  const mode = $('#combination').value;
  const hints = {
    slice:$('#sliceAudio').value==='base'?'按导入顺序轮换开头和完整原声，成片跟随基准素材时长。':'从其他素材切取片段，保留各片段原声。',
    ordered:'按导入顺序拼接完整素材。',
    single:'按素材顺序轮换，每条成片使用一条完整素材。',
    random:'随机组合完整素材。',
  };
  for (const button of document.querySelectorAll('[data-mix-mode]')) {
    button.setAttribute('aria-pressed',String(button.dataset.mixMode === mode));
  }
  $('#modeHint').textContent = hints[mode];
  $('#sceneThreshold').closest('label').hidden = $('#sliceMethod').value !== 'scene';
  $('#mixTransitionSeconds').disabled = $('#mixTransition').value === 'none';
  $('#advancedFields').disabled = !$('#advancedEnabled').checked;
  $('#advancedMode').disabled = !$('#advancedEnabled').checked;
  $('#mixZoomAmplitude').disabled = $('#mixZoomMotion').value==='off';
  $('#advancedHint').textContent = $('#advancedMode').value === 'fixed' ? '固定值应用于每条成片。' : '每条成片在默认值与所填值之间随机取值。';
  for (const button of document.querySelectorAll('[data-effect-tab]')) {
    const id = button.dataset.effectTab;
    const enabled = $('#'+id+'Enabled').checked;
    button.querySelector('small').textContent = enabled ? '已开启' : '未开启';
    document.querySelector('[data-effect-fields="'+id+'"]').disabled = !enabled;
  }
}
function updateMixResults(current) {
  const list = document.createElement('ul');
  for (const job of current.slice(0,4)) {
    const item = document.createElement('li');
    item.textContent = job.filename+' · '+job.message;
    list.append(item);
  }
  const panel = $('#mixQuickResults');
  panel.replaceChildren(current.length ? list : document.createTextNode('暂无成片'));
}
for (const button of document.querySelectorAll('[data-mix-tab]')) button.onclick = () => showMixTab(button.dataset.mixTab);
for (const button of document.querySelectorAll('[data-mix-mode]')) button.onclick = () => { $('#combination').value = button.dataset.mixMode; save(); };
for (const button of document.querySelectorAll('[data-effect-tab]')) {
  button.onclick = () => {
    for (const item of document.querySelectorAll('[data-effect-tab]')) item.setAttribute('aria-pressed',String(item===button));
    for (const panel of document.querySelectorAll('[data-effect-panel]')) panel.hidden = panel.dataset.effectPanel !== button.dataset.effectTab;
  };
}
document.querySelector('[data-effect-tab]').click();
for (const button of document.querySelectorAll('[data-effect-pick]')) {
  button.onclick = act(async () => {
    const id = button.dataset.effectPick;
    const result = await api('studio/pick', {kind:id==='pipFile'?'videos':'images',multiple:false});
    if (result.files[0]) { $('#'+id).value = result.files[0]; save(); }
  });
}
for (const id of Object.keys(mixDefaults)) $('#'+id).onchange = save;
$('#mixGpu').onchange = () => { $('#accelerate').checked = $('#mixGpu').value === 'auto'; save(); };
$('#mixProduct').onchange = () => { mixProduct = Number($('#mixProduct').value); draw(); };
$('#mixCount').onchange = () => { if(products[mixProduct]) { products[mixProduct].count = $('#mixCount').valueAsNumber; draw(); save(); } };
$('#mixImportVideos').onclick = () => document.querySelector('[data-pick="'+mixProduct+'"][data-kind="videos"]')?.click();
$('#mixImportFolder').onclick = () => document.querySelector('[data-pick="'+mixProduct+'"][data-kind="folder"]')?.click();
$('#mixClearVideos').onclick = () => {
  const product=products[mixProduct];
  if(!product?.videos.length)return;
  const count=product.videos.length;
  removedMaterials.set(product,[...product.videos]);
  product.videos=[];
  draw();save();
  $('#message').textContent='已从「'+product.name+'」移除 '+count+' 条视频，可点击撤销移除。';
};
$('#mixUndoVideos').onclick = () => {
  const product=products[mixProduct],removed=removedMaterials.get(product);
  if(!removed)return;
  product.videos=[...new Set([...removed,...product.videos])];
  removedMaterials.delete(product);
  draw();save();
  $('#message').textContent='已恢复「'+product.name+'」的视频列表。';
};
$('#mixSeeResults').onclick = () => showMixTab('results');
$('#advancedReset').onclick = () => {
  const settings = {...mixSettings(), accelerate:$('#accelerate').checked};
  for (const id of ['advancedMode','mixMirror','mixZoomMotion','mixZoomAmplitude','mixRotate','mixZoom','mixCrop','mixOffsetX','mixOffsetY','mixBrightness','mixContrast','mixSaturation','mixGamma','mixSharpen','mixDenoise','mixFadeIn','mixFadeOut']) settings[id] = mixDefaults[id];
  restoreMixSettings(settings);
  save();
};
showMixTab('rules');
(async()=>{const [s,d]=await Promise.all([api('automation/state'),api('automation/draft')]);if(d.draft){products=d.draft.products;const v=d.draft.settings; const clearedEffects=restoreMixSettings(v);for(const [key,fallback] of Object.entries({combination:'random',aspect:'source',sliceMin:2,sliceMax:5,maxClips:3,subtitleMode:'none',subtitleText:'',subtitleFile:'',subtitleSize:40,subtitlePosition:'bottom',musicFile:''}))$('#'+key).value=v[key]??fallback;$('#originalVolume').value=(v.originalVolume??1)*100;protect=v.protect!==false;$('#format').value=v.format;$('#bgm').checked=v.bgm;$('#volume').value=v.volume*100;$('#assets').checked=v.assets;$('#accelerate').checked=v.accelerate;$('#output').value=v.output;if(clearedEffects.length){
$('#message').textContent='已关闭未填写内容的旧设置（'+clearedEffects.join('、')+'），可直接开始混剪。';
await api('automation/draft',payload());
}}else {$('#output').value=s.output;$('#combination').value='slice';$('#aspect').value='portrait';}draw();matrix();editingVisibility();await refresh();setInterval(()=>refresh().catch(e=>$('#message').textContent=e.message),1800);})().catch(e=>$('#message').textContent=e.message);
