'use strict';
const {Worker}=require('node:worker_threads');
class WorkerRPC{
 constructor(file,data,{timeout=60000}={}){this.timeout=timeout;this.sequence=0;this.pending=new Map();this.closed=false;this.failure=null;this.worker=new Worker(file,{workerData:data});this.worker.on('message',m=>{const item=this.pending.get(m.id);if(!item)return;this.pending.delete(m.id);clearTimeout(item.timer);m.ok?item.resolve(m.value):item.reject(Error(m.error||'授权检查失败'));});this.worker.on('error',e=>this.fail(e));this.worker.on('exit',code=>{if(!this.closed)this.fail(Error('授权检查服务已退出（'+code+'）'));});}
 fail(error){this.failure=error;for(const item of this.pending.values()){clearTimeout(item.timer);item.reject(error);}this.pending.clear();}
 call(method,...args){if(this.closed||this.failure)return Promise.reject(this.failure||Error('授权检查服务正在退出'));const id=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('授权检查响应超时，请稍后重试'));},this.timeout);this.pending.set(id,{resolve,reject,timer});try{this.worker.postMessage({id,method,args});}catch(e){this.pending.delete(id);clearTimeout(timer);reject(e);}});}
 async close(){if(this.closed)return;this.closed=true;this.fail(Error('授权检查服务正在退出'));await this.worker.terminate();}
}
module.exports={WorkerRPC};
