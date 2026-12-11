'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {EventEmitter}=require('node:events');
const {UA,findDetail,sleep,canceled,isDouyin}=require('./core.cjs');
function disconnected(){
  return Object.assign(new Error('溯源专用浏览器连接中断'),{code:'BROWSER_DISCONNECTED'});
}
class CDP extends EventEmitter{
  constructor(ws){super();this.ws=ws;this.seq=0;this.pending=new Map();ws.addEventListener('message',e=>{let m;try{m=JSON.parse(e.data);}catch{return;}if(m.id){const p=this.pending.get(m.id);if(p){clearTimeout(p.t);this.pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result||{});}}else this.emit(m.method,m.params||{});});ws.addEventListener('close',()=>{for(const p of this.pending.values()){clearTimeout(p.t);p.reject(new Error('浏览器已关闭'));}this.pending.clear();});}
  static async connect(url){const ws=new WebSocket(url);await new Promise((resolve,reject)=>{const t=setTimeout(()=>{ws.close();reject(new Error('浏览器连接超时'));},10000);ws.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});ws.addEventListener('error',()=>{clearTimeout(t);reject(new Error('浏览器连接失败'));},{once:true});});return new CDP(ws);}
  call(method,params={}){
    if(this.ws.readyState!==WebSocket.OPEN)return Promise.reject(disconnected());
    const id=++this.seq;
    return new Promise((resolve,reject)=>{
      const t=setTimeout(()=>{this.pending.delete(id);reject(new Error('浏览器响应超时'));},12000);
      this.pending.set(id,{resolve,reject,t});
      try{this.ws.send(JSON.stringify({id,method,params}));}
      catch{clearTimeout(t);this.pending.delete(id);reject(disconnected());}
    });
  }
  close(){this.ws.close();}
}
const {edgePath}=require('./edge-path.cjs');
class Browser{
  constructor(root){this.root=root;this.profile=path.join(root,'cache','browser-profile');this.port=0;this.process=null;this.visible=false;this.starting=null;}
  async ensure(visible=false,signal){canceled(signal);if(this.port){try{const r=await fetch(`http://127.0.0.1:${this.port}/json/version`,{signal:AbortSignal.timeout(1500)});if(!r.ok)throw disconnected();if(!visible||this.visible)return this.port;await this.close();}catch{this.port=0;}}
    if(this.starting)return this.starting;this.starting=this.start(visible,signal);try{return await this.starting;}finally{this.starting=null;}}
  async start(visible,signal){canceled(signal);const exe=edgePath();if(!exe)throw new Error('没有找到 Microsoft Edge，请先安装 Edge');fs.mkdirSync(this.profile,{recursive:true});const marker=path.join(this.profile,'DevToolsActivePort');let existing=0;try{const value=fs.readFileSync(marker,'utf8').split('\n')[0].trim();if(/^\d{1,5}$/.test(value)&&Number(value)>0&&Number(value)<=65535){const candidate=Number(value),r=await fetch('http://127.0.0.1:'+candidate+'/json/version',{signal:AbortSignal.timeout(1500)});if(r.ok){const data=await r.json();if(typeof data.webSocketDebuggerUrl==='string'&&data.webSocketDebuggerUrl.startsWith('ws://127.0.0.1:'+candidate+'/devtools/browser/'))existing=candidate;}}}catch{}canceled(signal);if(existing){this.port=existing;if(!visible)return existing;await this.close();}
    const args=['--user-data-dir='+this.profile,'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--no-first-run','--no-default-browser-check','--disable-background-networking','--disk-cache-size=67108864','--disable-features=msEdgeSidebarV2','--autoplay-policy=user-gesture-required'];if(!visible)args.push('--headless');args.push(visible?'https://www.douyin.com/':'about:blank');
    this.process=spawn(exe,args,{windowsHide:!visible,stdio:'ignore',env:{...process.env,TEMP:path.join(this.root,'cache'),TMP:path.join(this.root,'cache')}});let launchError;this.process.on('error',e=>{launchError=e;});this.visible=visible;
    for(let i=0;i<80;i++){canceled(signal);if(launchError)throw new Error('无法启动浏览器：'+launchError.message);if(fs.existsSync(marker)){const port=Number(fs.readFileSync(marker,'utf8').split('\n')[0]);try{const r=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(1000)});if(r.ok){this.port=port;return port;}}catch{}}await sleep(250,signal);}
    throw new Error('专用浏览器启动失败，请关闭工具后重新打开');
  }
  async close(){if(this.port){try{const data=await (await fetch(`http://127.0.0.1:${this.port}/json/version`,{signal:AbortSignal.timeout(1500)})).json();const c=await CDP.connect(data.webSocketDebuggerUrl);await c.call('Browser.close').catch(()=>{});c.close();}catch{}}this.port=0;await sleep(500);}
  async newTab(url='about:blank',signal,visible=false){
    const port=await this.ensure(visible,signal);
    try{
      const r=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`,{method:'PUT',signal:AbortSignal.timeout(5000)});
      if(!r.ok)throw disconnected();
      const info=await r.json();
      return {info,port,client:await CDP.connect(info.webSocketDebuggerUrl)};
    }catch{canceled(signal);throw disconnected();}
  }
  async login(){await this.ensure(true);return {ok:true,message:'已打开专用浏览器。请完成登录或验证，再回工具点击重试。'};}
  async resolve(url,{signal,onStatus=()=>{}}={}){
    const retryable=error=>error.code==='BROWSER_DISCONNECTED'||error.message==='浏览器已关闭';
    try{return await this.resolveOnce(url,{signal,onStatus});}
    catch(error){
      canceled(signal);
      if(!retryable(error))throw error;
      onStatus('专用浏览器断开，切换到可见窗口重试一次');
      try{return await this.resolveOnce(url,{signal,onStatus,visible:true});}
      catch(retryError){
        canceled(signal);
        if(!retryable(retryError))throw retryError;
        throw new Error('溯源专用浏览器重复断开。请点“登录 / 验证”，保持该窗口打开后重试。');
      }
    }
  }
  async resolveOnce(url,{signal,onStatus,visible=false}){
    canceled(signal);const u=new URL(url);if(!isDouyin(u.hostname))throw new Error('当前仅支持抖音分享链接');
    const {info,port,client:c}=await this.newTab('about:blank',signal,visible);let detail=null,workId=u.pathname.match(/\/(?:video|note)\/(\d+)/)?.[1]||'',pending=new Map(),lastLocation=url,earlyBodies=[];
    const accept=(data)=>{if(!workId){if(earlyBodies.length<3)earlyBodies.push(data);return;}if(workId){const d=findDetail(data,workId);if(d)detail=d;}};
    c.on('Network.responseReceived',p=>{const r=p.response;if(!r||!isDouyin((()=>{try{return new URL(r.url).hostname;}catch{return '';}})()))return;if(/json/.test(r.mimeType)&&/aweme|detail|iteminfo/.test(r.url))pending.set(p.requestId,r.url);});
    c.on('Network.loadingFinished',p=>{if(!pending.has(p.requestId))return;pending.delete(p.requestId);c.call('Network.getResponseBody',{requestId:p.requestId}).then(r=>{const text=r.base64Encoded?Buffer.from(r.body,'base64').toString():r.body;if(text.length<6e6)try{accept(JSON.parse(text));}catch{}}).catch(()=>{});});
    try{
      await c.call('Network.enable',{maxTotalBufferSize:12000000,maxResourceBufferSize:6000000});await c.call('Page.enable');await c.call('Network.setUserAgentOverride',{userAgent:UA});
      onStatus('正在打开分享页面');const nav=await c.call('Page.navigate',{url});if(nav.errorText)throw new Error('分享页面无法打开：'+nav.errorText);
      const deadline=Date.now()+45000;for(let i=0;Date.now()<deadline;i++){canceled(signal);if(detail)break;
        const r=await c.call('Runtime.evaluate',{expression:`JSON.stringify({href:location.href,title:document.title,body:document.body?document.body.innerText.slice(0,600):'',data:[...document.querySelectorAll('script[type="application/json"],script#RENDER_DATA,script#__NEXT_DATA__,script#SIGI_STATE')].map(x=>x.textContent).filter(x=>x.length<5000000),router:window._ROUTER_DATA||window.__INITIAL_STATE__||window.SIGI_STATE||null})`,returnByValue:true}).catch(error=>{if(error.code==='BROWSER_DISCONNECTED'||error.message==='浏览器已关闭')throw error;return null;});
        let snapshot;try{snapshot=JSON.parse(r?.result?.value||'{}');}catch{snapshot={};}
        lastLocation=snapshot.href||lastLocation;workId=workId||lastLocation.match(/\/(?:video|note)\/(\d+)/)?.[1]||new URL(lastLocation).searchParams.get('modal_id')||new URL(lastLocation).searchParams.get('item_id')||'';
        if(workId&&earlyBodies.length){for(const data of earlyBodies)accept(data);earlyBodies=[];}if(snapshot.router)accept(snapshot.router);for(const raw of snapshot.data||[]){try{accept(JSON.parse(raw));}catch{try{accept(JSON.parse(decodeURIComponent(raw)));}catch{}}}
        if(detail)break;
        if(Date.now()>deadline-39000&&/验证码|安全验证|验证后继续|请完成验证/.test(snapshot.body||''))throw new Error('平台要求安全验证。点击“登录 / 验证”，完成后重试。');
        if(Date.now()>deadline-39000&&/视频不见了|作品不存在|已删除|暂时无法观看/.test(snapshot.body||''))throw new Error('作品已删除、不可见或当前账号没有访问权限');
        onStatus(workId?'正在读取作品详情（需要时请先登录）':'正在识别分享链接');await sleep(i<15?300:900,signal);
      }
      if(!detail)throw new Error('没有取得作品详情。请先点击“登录 / 验证”完成登录，再重试；也可能是链接失效或平台规则变化。');
      return {detail,id:workId,title:detail.desc||'抖音视频_'+workId,author:detail.author?.nickname||'',pageUrl:`https://www.douyin.com/video/${workId}`};
    }finally{c.close();await fetch(`http://127.0.0.1:${port}/json/close/${info.id}`,{signal:AbortSignal.timeout(2000)}).catch(()=>{});}
  }
}
module.exports={CDP,Browser,edgePath};
