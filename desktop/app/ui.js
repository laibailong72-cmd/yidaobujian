'use strict';
window.yidaobujianSendToQianchuan = files => {
  const key = 'yidaobujian-qianchuan-handoff';
  let previous = [];
  try { const saved = JSON.parse(sessionStorage.getItem(key)); if (Array.isArray(saved)) previous = saved; } catch {}
  const pending = [...new Set([...previous, ...files].filter(file => typeof file === 'string' && file))];
  if (!files.length || pending.length > 100) throw Error('请先选择成品，每批最多带入 100 条。');
  sessionStorage.setItem(key, JSON.stringify(pending));
  const nav = parent.document.querySelector('nav [data-page="qianchuan"]');
  if (nav) nav.click();
  else location.assign('/qianchuan' + location.hash);
};

(function(){
 const route=location.pathname,key=route==='/ad-manager'?'ads':(route==='/source'||route==='/download')?'source':route==='/watermark-check'?'watermark':route==='/studio'?'studio':route==='/qianchuan'?'qianchuan':route==='/review'?'review':route==='/ab'?'ab':route==='/automation'?'automation':route==='/convert'?'convert':route==='/account'?'account':route==='/roi'?'roi':route==='/images'?'images':'shell';
 document.body.classList.add(key==='shell'?'yidaobujian-shell':'yidaobujian-page-'+key);if(window.self!==window.top)document.body.classList.add('yidaobujian-embedded');
 for(const field of document.querySelectorAll('input[type=number]'))field.setAttribute('inputmode','decimal');
 for(const id of ['message','notice','status','checking']){const e=document.getElementById(id);if(e&&!e.hasAttribute('role'))e.setAttribute('role','status');}
 const icons={adPlans:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h4m-4 4h7"/>',ads:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 15v-4m5 4V8m5 7v-6"/>',compass:'<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 15v6h16v-6"/>',watermark:'<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4m-12-9h6m-3-3v6"/>',home:'<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',source:'<path d="m10 13 4-4m-6 6H7a4 4 0 0 1 0-8h4m2 0h4a4 4 0 0 1 0 8h-1m-4-1v7m-3-3 3 3 3-3"/>',golden:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',mix:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/>',convert:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',automation:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16m-7-11 4 3-4 3z"/>',qianchuan:'<path d="M12 17V3m-4 4 4-4 4 4M4 14v7h16v-7"/>',images:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',roi:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h1m3 0h1m3 0h.1M8 15h1m3 0h1m3 0h.1M8 19h1m3 0h4"/>',account:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>'};
 for (const button of document.querySelectorAll('.yidaobujian-shell button[data-page]')) {
  const icon = button.querySelector('.tool-icon');
  const shape = icons[button.dataset.page];
  if (icon && shape) icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + shape + '</svg>';
 }
})();

(function(){
 const free=['/','/account'],shell=location.pathname==='/',protectedPage=!free.includes(location.pathname);
 let allowed=false,pending=null,timer=null,lastCheck=0,mask=null,navRequest=0;
 function activate(){
   if(parent!==window)parent.postMessage({type:'yidaobujian-navigate',page:'account'},location.origin);
   else{const button=document.querySelector('[data-page="account"]');if(shell&&button)button.click();else location.assign('/account'+location.hash);}
 }
 function showBlock(message){
   if(!protectedPage)return;
   if(!mask){
     mask=document.createElement('div');mask.id='yidaobujian-access-lock';mask.setAttribute('role','alert');
     mask.style.cssText='position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#f4f7fc';
     const box=document.createElement('div');box.style.cssText='max-width:460px;text-align:center;background:white;border:1px solid #dce5f2;border-radius:16px;padding:36px';
     const title=document.createElement('h2');title.textContent='本机授权';
     const note=document.createElement('p');note.id='yidaobujian-access-message';
     const button=document.createElement('button');button.className='primary';button.textContent='前往卡密激活';button.onclick=activate;
     box.append(title,note,button);mask.append(box);
     for(const node of document.body.children)if(node instanceof HTMLElement&&!node.inert){node.inert=true;node.dataset.yidaobujianAccessInert='1';}
     document.body.append(mask);
   }
   mask.querySelector('#yidaobujian-access-message').textContent=message;
 }
 function render(state){
   allowed=state?.membership?.allowed===true;
   window.yidaobujianAccess.allowed=allowed;
   document.documentElement.dataset.yidaobujianAccess=allowed?'allowed':'locked';
   for(const button of document.querySelectorAll('[data-page]')){
     if(['home','account'].includes(button.dataset.page))continue;
     button.classList.toggle('yidaobujian-locked',!allowed);
     button.setAttribute('aria-disabled',String(!allowed));
   }
   if(allowed){
     mask?.remove();mask=null;
     for(const node of document.querySelectorAll('[data-yidaobujian-access-inert]')){node.inert=false;delete node.dataset.yidaobujianAccessInert;}
   }else showBlock(state?.membership?.label||'无法读取授权，请重新启动 一刀不剪 或到个人中心检查。');
   clearTimeout(timer);
   const end=Date.parse(state?.membership?.expiresAt);
   if(allowed&&state.membership.status==='trial'&&Number.isFinite(end))timer=setTimeout(refresh,Math.max(50,end-Date.now()+100));
 }
 async function refresh(){
   if(pending)return pending;
   pending=(async()=>{
     try{
       const token=location.hash.slice(1)||sessionStorage.getItem('tool-token')||'';
       const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
       let response;try{response=await fetch('/api/account/state',{headers:{'X-Tool-Token':token},signal:controller.signal});}finally{clearTimeout(timeout);}
       if(!response.ok)throw Error('授权连接已失效，请通过启动文件重新打开 一刀不剪。');
       render(await response.json());
     }catch(error){render({membership:{allowed:false,label:error.message}});}
     finally{pending=null;lastCheck=Date.now();}
   })();
   return pending;
 }
 window.yidaobujianAccess={allowed:false,refresh};
 if(protectedPage)showBlock('正在读取本机授权…');
 if(shell)document.addEventListener('click',event=>{
   const button=event.target.closest?.('[data-page]');
   if(button&&!['home','account'].includes(button.dataset.page)&&!allowed){
     event.preventDefault();event.stopImmediatePropagation();
     const request=++navRequest;button.setAttribute('aria-busy','true');
     void (async()=>{try{await refresh();if(request!==navRequest)return;if(allowed&&button.isConnected)button.click();else activate();}finally{button.removeAttribute('aria-busy');}})();
   }
 },true);
 window.addEventListener('message',event=>{
   if(event.origin===location.origin&&event.data?.type==='yidaobujian-license-updated')void refresh();
 });
 window.addEventListener('focus',()=>{if(Date.now()-lastCheck>30000)void refresh();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastCheck>30000)void refresh();});
 window.yidaobujianAccess.ready=refresh();
})();

window.yidaobujianConfirmRecordCleanup = count => new Promise(resolve=>{
 if(document.querySelector('[data-record-confirm]')){resolve(false);return;}
 const dialog=document.createElement('dialog');dialog.dataset.recordConfirm='1';
 dialog.style.cssText='width:min(460px,90vw);padding:24px;border:1px solid #dce5f2;border-radius:14px;background:white;color:#1b3150';
 const title=document.createElement('h2');title.textContent='清理处理记录';
 const note=document.createElement('p');note.textContent='清理 '+count+' 条记录，原视频和成品文件保留。正在处理的任务不会移除。';
 const actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:10px;margin-top:20px';
 const cancel=document.createElement('button');cancel.textContent='取消';
 const confirm=document.createElement('button');confirm.textContent='确认清理';
 cancel.onclick=()=>dialog.close();confirm.onclick=()=>dialog.close('confirm');
 actions.append(cancel,confirm);dialog.append(title,note,actions);document.body.append(dialog);
 dialog.onclose=()=>{const accepted=dialog.returnValue==='confirm';dialog.remove();resolve(accepted);};
 dialog.showModal();cancel.focus();
});
