'use strict';
const ACCOUNT = new Set(['/api/account/state','/api/account/storage','/api/account/profile','/api/account/activate','/api/account/clean','/api/quit']);
function requiresLicense(method,pathname){
  return method==='POST' && !ACCOUNT.has(pathname) || method==='GET' && (pathname==='/api/studio/media'||pathname==='/api/ad-manager/state');
}
class TrialLease{
  constructor(read,expire,options={}){
    this.read=read;this.expire=expire;
    this.now=options.now||Date.now;this.set=options.set||setTimeout;this.clear=options.clear||clearTimeout;
  }
  update(state){
    this.close();
    if(state.membership?.status==='active')return;
    const end=Date.parse(state.membership?.expiresAt);
    const wait=state.membership?.allowed && Number.isFinite(end)?Math.max(1,end-this.now()+50):1;
    this.timer=this.set(async()=>{
      this.timer=null;
      try{const fresh=await this.read();if(fresh.membership?.allowed)this.update(fresh);else await this.expire();}
      catch{await this.expire();}
    },Math.min(wait,2147483647));
    this.timer?.unref?.();
  }
  close(){if(this.timer!=null)this.clear(this.timer);this.timer=null;}
}
module.exports={requiresLicense,TrialLease};
