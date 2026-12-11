'use strict';
const path=require('node:path'),{WorkerRPC}=require('./worker-rpc.cjs');
class AccountService{
 constructor(work){
  this.rpc=new WorkerRPC(path.join(__dirname,'account-worker.cjs'),{work});
  this.pending=null;this.cached=null;this.checked=0;
  this.state().catch(()=>{});
 }
 state(){
  const now=Date.now(),expiry=Date.parse(this.cached?.membership?.expiresAt);
  if(this.cached&&now-this.checked>=0&&now-this.checked<(this.cached.membership?.status==='active'?60000:3000)&&(!Number.isFinite(expiry)||now<expiry))return Promise.resolve(this.cached);
  if(this.pending)return this.pending;
  this.pending=this.rpc.call('state').then(state=>{this.cached=state;this.checked=Date.now();return state;}).finally(()=>{this.pending=null;});
  return this.pending;
 }
 async assertAllowed(){if(!(await this.state()).membership.allowed)throw Error('24 小时试用已结束，请到个人中心输入永久激活码；已有成品与任务记录仍可查看');}
 async update(data){const state=await this.rpc.call('update',data);this.cached=state;this.checked=Date.now();return state;}
 async activate(code){const state=await this.rpc.call('activate',code);this.cached=state;this.checked=Date.now();return state;}
 close(){return this.rpc.close();}
}
module.exports={AccountService};
