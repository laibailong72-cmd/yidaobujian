'use strict';
class WorkPool{
 constructor({items,run,limit=()=>2,changed=()=>{},failed=(job,e,signal)=>Object.assign(job,{status:signal.aborted?'canceled':'error',message:e.message})}){Object.assign(this,{items,run,limit,changed,failed});this.active=new Map();this.closed=false;}
 pump(){if(this.closed)return;while(this.active.size<Math.max(1,this.limit())){const job=this.items().find(j=>j.status==='queued');if(!job)break;const controller=new AbortController(),entry={job,controller};job.status='resolving';this.active.set(job.id,entry);this.changed();entry.promise=Promise.resolve().then(()=>{if(controller.signal.aborted)throw Error('已停止');return this.run(job,controller.signal);}).catch(e=>this.failed(job,e,controller.signal)).finally(()=>{this.active.delete(job.id);this.changed();this.pump();});entry.promise.catch(e=>console.error('任务收尾失败',e.message));}}
 abort(predicate=()=>true){for(const entry of this.active.values())if(predicate(entry.job))entry.controller.abort();}
 async close(){this.closed=true;this.abort();await Promise.allSettled([...this.active.values()].map(e=>e.promise));}
}
class SerialGate{
 constructor(){this.queue=[];this.active=false;}
 run(task,signal){if(signal?.aborted)return Promise.reject(Error('已停止'));return new Promise((resolve,reject)=>{const entry={task,signal,resolve,reject};entry.abort=()=>{const at=this.queue.indexOf(entry);if(at>=0){this.queue.splice(at,1);signal.removeEventListener('abort',entry.abort);reject(Error('已停止'));}};signal?.addEventListener('abort',entry.abort,{once:true});this.queue.push(entry);this.pump();});}
 pump(){if(this.active)return;const e=this.queue.shift();if(!e)return;this.active=true;e.signal?.removeEventListener('abort',e.abort);Promise.resolve().then(()=>{if(e.signal?.aborted)throw Error('已停止');return e.task();}).then(e.resolve,e.reject).finally(()=>{this.active=false;this.pump();});}
}
module.exports={WorkPool,SerialGate};
