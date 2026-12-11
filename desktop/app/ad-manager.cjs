'use strict';
const crypto=require('node:crypto');
const clean=value=>String(value??'').replace(/\s+/g,' ').trim();
const id=value=>{const s=clean(value);if(!/^\d{8,24}$/.test(s))throw Error('账户或商品 ID 格式不正确');return s;};
function money(value){const s=String(value??'');if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(s))throw Error('日预算须为正数，最多两位小数');const [a,b='']=s.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));if(n<=0)throw Error('日预算必须大于零');return n;}
function settings(input={}){
 if(!['single','group'].includes(input.mode))throw Error('请选择创建方式');
 if(!['universe','volume','power'].includes(input.delivery))throw Error('请选择投放类型');
 const count=Number(input.count);if(!Number.isInteger(count)||count<1||count>20)throw Error('每组计划数量须为 1–20');
 const roi=Number(input.roi);if(!Number.isFinite(roi)||roi<=0||roi>1000)throw Error('ROI 目标须大于 0 且不超过 1000');
 const naming=clean(input.naming);if(!naming||naming.length>80)throw Error('命名规则须为 1–80 字');
 return {mode:input.mode,delivery:input.delivery,count,budgetCents:money(input.budget),roi,naming,initialStatus:'paused'};
}
function buildDraft(input,account,now=new Date()){
 const accountId=id(account?.id),cfg=settings(input);
 if(!Array.isArray(input.products)||!input.products.length||input.products.length>200)throw Error('请选择 1–200 个商品');
 const seen=new Set(),products=input.products.map(p=>{const productId=id(p.id),name=clean(p.name);if(!name||name.length>200)throw Error('商品名称须为 1–200 字');if(seen.has(productId))throw Error('商品 ID 重复，请核对');seen.add(productId);return {id:productId,name};});
 const groups=cfg.mode==='single'?products.map(p=>[p]):[products];
 if(groups.length*cfg.count>500)throw Error('单批最多 500 个计划草稿');
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(now),plans=[];
 for(const group of groups)for(let n=0;n<cfg.count;n++){
  const name=cfg.naming.replaceAll('{商品}',group[0].name+(group.length>1?'等'+group.length+'品':'')).replaceAll('{日期}',date).replaceAll('{序号}',String(plans.length+1).padStart(3,'0'));
  if(name.length>100)throw Error('生成的计划名称超过 100 字，请缩短规则或商品名称');
  plans.push({name,productIds:group.map(p=>p.id),budgetCents:cfg.budgetCents,roi:cfg.roi,delivery:cfg.delivery,initialStatus:'paused'});
 }
 if(new Set(plans.map(p=>p.name)).size!==plans.length)throw Error('计划名称重复，请在命名规则加入 {序号}');
 return {id:crypto.randomUUID(),accountId,accountName:clean(account.name),created:now.toISOString(),status:'draft',settings:cfg,products,plans,totalBudgetCents:cfg.budgetCents*plans.length};
}
function parseTable(headers,rows,kind){
 headers=headers.map(clean);const aliases=kind==='plans'?{name:['计划名称','项目名称'],id:['计划ID','计划 ID','项目ID','项目 ID'],budget:['日预算'],spend:['消耗','广告消耗','今日消耗'],gmv:['支付成交额','支付金额'],netGmv:['净成交额'],roi:['支付ROI','支付 ROI'],netRoi:['净成交ROI','净成交 ROI'],status:['投放状态','计划状态']}:kind==='products'?{name:['商品名称','商品'],id:['商品ID','商品 ID'],status:['商品状态']} : null;
 if(!aliases)throw Error('不支持的列表类型');
 const canonical=s=>clean(s).replace(/\s/g,'').toLowerCase();
 const indexes=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,headers.findIndex(h=>names.some(n=>canonical(n)===canonical(h)))]));
 if(indexes.name<0)throw Error('当前表格缺少明确的名称列，请在千川显示该列后重试');
 const seen=new Set(),result=[];
 for(const cells of rows){if(cells.length!==headers.length)continue;const record={};for(const [key,i]of Object.entries(indexes))if(i>=0)record[key]=clean(cells[i]);const inline=/(?:计划|商品|项目)?\s*ID\s*[：:]\s*(\d{8,24})(?!\d)/i.exec(record.name);const matched=indexes.id>=0?(/^\d{8,24}$/.exec(record.id)||/\bID\s*[：:]\s*(\d{8,24})(?!\d)/i.exec(record.id)):inline;if(!matched)continue;record.id=matched[1]||matched[0];if(inline)record.name=record.name.slice(0,inline.index).trim();if(!record.name||seen.has(record.id))continue;seen.add(record.id);result.push(record);}
 if(!result.length)throw Error('没有读到可核对 ID 的记录；旧数据已保留');
 return result;
}
class AdManager{
 constructor(qianchuan){this.q=qianchuan;this.data=this.q.load('ad-manager-v1',{snapshots:[],drafts:[],templates:[],titles:[]});this.checks=new Map();this.checkedContexts=new Map();this.syncContexts=new WeakMap();this.syncStatus=null;}
 persist(){this.q.db.prepare('INSERT OR REPLACE INTO state VALUES (?,?)').run('ad-manager-v1',JSON.stringify(this.data));}
 state(){return {autoSync:this.syncStatus,...this.data,accounts:this.q.accounts,...(this.q.selectionState?.()||{}),watchingLogin:!!this.q.loginWatch,loginScan:this.q.loginScan||null,browserOpen:!!this.q.ctx,busy:this.q.busy||this.q.interacting,checks:[...this.checks.values()].map(r=>({...r,connected:!!this.q.ctx&&r.connected,stale:this.checkedContexts.get(r.accountId)!==this.q.ctx}))};}
 requestAutoSync(){
  const accountId=this.q.selectionState?.().selectedAccountId,context=this.q.ctx;
  if(!context||!accountId||this.q.loginWatch||this.q.busy||this.q.interacting||this.q.checking||this.syncStatus?.status==='running')return;
  let attempted=this.syncContexts.get(context);if(!attempted){attempted=new Set();this.syncContexts.set(context,attempted);}if(attempted.has(accountId))return;
  attempted.add(accountId);this.syncStatus={accountId,status:'running',message:'正在自动同步计划列表',startedAt:new Date().toISOString()};
  this.syncPromise=(async()=>{try{
   const entered=await this.enter({accountId,kind:'plans'});
   if(this.q.ctx!==context||this.q.selectionState?.().selectedAccountId!==accountId)throw Error('账户或登录会话已变化，已停止本次同步');
   if(entered.loginRequired)throw Error('请完成官方登录验证');
   if(entered.permissionDenied)throw Error('当前账户权限不足');
   await this.capture({accountId,kind:'plans'});
   this.syncStatus={accountId,status:'done',message:'计划列表已自动同步',finishedAt:new Date().toISOString()};
  }catch(e){this.syncStatus={accountId,status:'error',message:'自动同步未完成：'+e.message,finishedAt:new Date().toISOString()};}})();
 }
 account(accountId){const account=this.q.accounts.find(a=>a.id===id(accountId));if(!account)throw Error('请先读取并选择千川账户');return account;}
 async enter(input){
  const account=this.account(input.accountId);if(this.q.busy||this.q.interacting||this.q.checking)throw Error('千川窗口正在执行其他操作');
  this.q.interacting=true;
  try{
   const context=this.q.ctx||await this.q.context();
   let page=context.pages().find(p=>{try{const u=new URL(p.url());return !p.isClosed()&&u.protocol==='https:'&&u.hostname==='qianchuan.jinritemai.com'&&u.searchParams.get('aavid')===account.id;}catch{return false;}});
   if(!page){page=await context.newPage();await page.goto('https://qianchuan.jinritemai.com/home?aavid='+account.id,{waitUntil:'domcontentloaded',timeout:45000});}
   await page.waitForFunction(()=>!!document.body&&(document.body.innerText||'').trim().length>80,null,{timeout:15000});
   if(input.kind==='plans'&&new URL(page.url()).pathname==='/home'){
    const entry=page.getByText('查看计划详情',{exact:true});
    try{await entry.waitFor({state:'visible',timeout:15000});}catch{throw Error('计划入口未就绪，请检查平台登录与账户权限');}
    if(await entry.count()!==1)throw Error('当前账户首页未发现唯一的计划详情入口，请检查平台登录和权限');
    await entry.click({timeout:15000});
    try{await page.waitForFunction(()=>location.pathname!=='/home'||!!document.querySelector('table,[role=table],[role=grid]'),null,{timeout:15000});}catch{};
   }
   const u=new URL(page.url());if(u.protocol!=='https:'||u.hostname!=='qianchuan.jinritemai.com'||u.searchParams.get('aavid')!==account.id)throw Error('平台未进入所选账户，请检查登录或权限（'+u.origin+u.pathname+'）');
   const layout=await page.locator('body').evaluate(body=>{
    const visible=e=>!!e.getClientRects().length,text=body.innerText||'';
    return {loginRequired:/请先登录|登录已过期|登录失效|请重新登录|扫码登录/.test(text),permissionDenied:/暂无权限|没有权限|无操作权限|权限不足/.test(text),headings:[...body.querySelectorAll('h1,h2,h3,[role="heading"]')].filter(visible).map(e=>e.innerText.trim()).slice(0,20),navigation:[...body.querySelectorAll('a,button,[role="button"],[role="tab"],[role="menuitem"]')].filter(visible).map(e=>{let href;try{const u=new URL(e.getAttribute('href'),location.href);if(e.getAttribute('href')&&u.protocol==='https:'&&u.hostname==='qianchuan.jinritemai.com'){const safe=new URL(u.origin+u.pathname);const account=u.searchParams.get('aavid');if(/^\d{8,24}$/.test(account||''))safe.searchParams.set('aavid',account);href=safe.href;}}catch{}return {name:(e.innerText||e.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim().slice(0,80),href};}).filter(e=>/账户|投放|计划|商品|素材|视频|推广|乘方|全域|数据/.test(e.name)).slice(0,60),tables:[...body.querySelectorAll('table,[role="table"],[role="grid"]')].filter(visible).map(t=>({headers:[...t.querySelectorAll('thead th,[role="columnheader"]')].map(c=>c.innerText.trim()),rows:t.querySelectorAll('tbody tr,[role="row"]').length})).slice(0,10)};
   });
   const after=new URL(page.url());if(after.protocol!=='https:'||after.hostname!==u.hostname||after.searchParams.get('aavid')!==account.id)throw Error('同步时账户入口发生变化（'+after.origin+after.pathname+'；aavid='+(/^[0-9]{8,24}$/.test(after.searchParams.get('aavid')||'')?after.searchParams.get('aavid'):'无')+'；aadvid='+(/^[0-9]{8,24}$/.test(after.searchParams.get('aadvid')||'')?after.searchParams.get('aadvid'):'无')+'），已停止读取，避免混用账户');
   this.q.rememberPages?.();return {accountId:account.id,path:after.pathname,...layout};
  }finally{this.q.interacting=false;}
 }
 async preflight(input){
  const account=this.account(input.accountId);if(this.q.busy||this.q.interacting)throw Error('千川窗口正在执行其他操作');
  const report={accountId:account.id,checkedAt:new Date().toISOString(),connected:!!this.q.ctx,matchingPages:0,loginRequired:false,permissionDenied:false,entries:[],tables:[],publishing:'not-connected',planAttachment:'not-connected'};
  if(!this.q.ctx){this.checks.set(account.id,report);this.checkedContexts.set(account.id,this.q.ctx);return report;}
  this.q.interacting=true;
  try{
   for(const page of this.q.ctx.pages()){
    if(page.isClosed())continue;let u;try{u=new URL(page.url());}catch{continue;}
    if(u.protocol!=='https:'||u.hostname!=='qianchuan.jinritemai.com'||u.searchParams.get('aavid')!==account.id)continue;
    const diagnostic=await page.locator('body').evaluate(body=>{
     const text=body.innerText||'',visible=e=>!!e.getClientRects().length;
     const controls=[...body.querySelectorAll('button,[role="button"],a')].filter(visible).map(e=>({name:(e.innerText||e.getAttribute('aria-label')||'').replace(/\s+/g,'').trim(),enabled:!e.disabled&&e.getAttribute('aria-disabled')!=='true'})).filter(e=>['新建计划','创建计划','发布计划','上传视频','新建项目'].includes(e.name));
     return {loginRequired:/请先登录|登录已过期|登录失效|请重新登录|扫码登录/.test(text),permissionDenied:/暂无权限|没有权限|无操作权限|权限不足/.test(text),entries:controls,tables:[...body.querySelectorAll('table,[role="table"],[role="grid"]')].filter(visible).map(t=>({headers:[...t.querySelectorAll('thead th,[role="columnheader"]')].map(e=>e.innerText.trim()),rows:t.querySelectorAll('tbody tr,[role="row"]').length})).slice(0,12)};
    });
    const after=new URL(page.url());if(after.protocol!=='https:'||after.hostname!==u.hostname||after.searchParams.get('aavid')!==account.id)throw Error('检查时账户发生变化，请重新检查');
    report.matchingPages++;report.loginRequired||=diagnostic.loginRequired;report.permissionDenied||=diagnostic.permissionDenied;
    report.entries.push(...diagnostic.entries);report.tables.push(...diagnostic.tables.map(t=>({...t,path:u.pathname})));
   }
   this.checks.set(account.id,report);this.checkedContexts.set(account.id,this.q.ctx);return report;
  }finally{this.q.interacting=false;}
 }
 async capture(input){
  const account=this.account(input.accountId);if(this.q.busy||this.q.interacting)throw Error('千川窗口正在执行其他操作');if(!this.q.ctx)throw Error('请先在 一刀不剪 千川窗口登录');
  this.q.interacting=true;
  try{
   const pages=this.q.ctx.pages().filter(p=>{try{const u=new URL(p.url());return !p.isClosed()&&u.hostname==='qianchuan.jinritemai.com'&&u.protocol==='https:'&&u.searchParams.get('aavid')===account.id;}catch{return false;}});
   const matches=[];
   for(const page of pages){
    const tables=await page.locator('table:visible,[role="table"]:visible,[role="grid"]:visible').evaluateAll(tables=>tables.filter(t=>!tables.some(other=>other!==t&&t.contains(other))).map(t=>({headers:[...t.querySelectorAll('thead th,[role="columnheader"]')].map(c=>c.innerText),rows:[...t.querySelectorAll('tbody tr,[role="row"]')].map(r=>[...r.querySelectorAll('td,[role="cell"],[role="gridcell"]')].filter(c=>c.closest('tr,[role="row"]')===r).map(c=>c.innerText)).filter(row=>row.length)})));
    const u=new URL(page.url());if(u.hostname!=='qianchuan.jinritemai.com'||u.searchParams.get('aavid')!==account.id)throw Error('读取中账户发生变化，已停止');
    for(const table of tables){try{matches.push({rows:parseTable(table.headers,table.rows,input.kind),url:page.url()});}catch{}}
   }
   if(matches.length!==1)throw Error(matches.length?'检测到多个可读取列表，请只保留一个目标列表窗口':'请在 一刀不剪 的千川窗口打开计划或商品列表，并显示名称及 ID 列。当前页面结构未匹配，旧数据已保留');
   const snapshot={accountId:account.id,kind:input.kind,readAt:new Date().toISOString(),scope:'当前可见列表，非全账户汇总',...matches[0]};
   this.data.snapshots=this.data.snapshots.filter(s=>s.accountId!==account.id||s.kind!==input.kind);this.data.snapshots.push(snapshot);this.persist();return snapshot;
  }finally{this.q.interacting=false;}
 }
 preview(input){return buildDraft(input,this.account(input.accountId));}
 saveDraft(input){const draft=this.preview(input);this.data.drafts.unshift(draft);this.data.drafts=this.data.drafts.slice(0,200);this.persist();return draft;}
 saveTemplate(input){const cfg=settings(input),name=clean(input.templateName);if(!name||name.length>40)throw Error('模板名称须为 1–40 字');const template={id:crypto.randomUUID(),name,settings:cfg};this.data.templates.unshift(template);this.data.templates=this.data.templates.slice(0,50);this.persist();return template;}
 saveTitles(input){if(!Array.isArray(input.titles)||input.titles.length>100)throw Error('最多保存 100 个标题');const titles=[...new Set(input.titles.map(clean).filter(Boolean))];if(titles.some(t=>t.length>100))throw Error('单条标题最多 100 字');this.data.titles=titles;this.persist();return {titles};}
 removeDraft(input){const old=this.data.drafts.length;this.data.drafts=this.data.drafts.filter(d=>d.id!==input.id);this.persist();return {removed:old-this.data.drafts.length};}
}
module.exports={AdManager,buildDraft,settings,parseTable,money};
