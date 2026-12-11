'use strict';
const {parentPort,workerData}=require('node:worker_threads'),{Account}=require('./account.cjs');
const account=new Account(workerData.work),allowed=new Set(['state','assertAllowed','update','activate']);
parentPort.on('message',m=>{try{if(!allowed.has(m.method))throw Error('无效的授权操作');const value=account[m.method](...m.args);parentPort.postMessage({id:m.id,ok:true,value});}catch(e){parentPort.postMessage({id:m.id,ok:false,error:String(e.message||e).slice(0,500)});}});
