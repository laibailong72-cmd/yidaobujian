'use strict';
const fs=require('fs'),path=require('path');
function target(cache,id){if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw Error('无效的临时任务编号');return path.join(path.resolve(cache),'source-downloads',id);}
function create(cache,id){const dir=target(cache,id);fs.mkdirSync(dir,{recursive:true});if(path.resolve(fs.realpathSync(dir)).toLowerCase()!==path.resolve(dir).toLowerCase())throw Error('临时目录不得重定向到其他位置');return dir;}
function cleanup(cache,id){const dir=target(cache,id),base=path.join(path.resolve(cache),'source-downloads');if(path.dirname(dir)!==base)throw Error('临时目录超出范围');if(!fs.existsSync(dir))return;if(fs.lstatSync(dir).isSymbolicLink()||path.resolve(fs.realpathSync(dir)).toLowerCase()!==path.resolve(dir).toLowerCase())throw Error('拒绝清理重定向临时目录');fs.rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
module.exports={target,create,cleanup};