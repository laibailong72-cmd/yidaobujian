'use strict';
const fs=require('node:fs'),path=require('node:path');
const FOLDER='附带文件',VIDEO=/\.(mp4|mov|m4v|webm|mkv|avi)$/i;
const same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
const escaped=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function owned(name,report,directory){
 if(!report||typeof report!=='object')return false;
 if(report.feature==='溯源兼容转码'&&report.originalPreserved===true&&typeof report.input==='string'&&path.isAbsolute(report.input))return /\.(mp4|mov|m4v|webm|mkv|avi)(?:_\d+)?\.json$/i.test(name);
 if(![2,3].includes(report.version)||!['source-address','public-playback','direct'].includes(report.strategy)||typeof report.file!=='string'||!path.isAbsolute(report.file)||!VIDEO.test(report.file)||!same(path.dirname(report.file),directory)||!report.audit||typeof report.inputUrl!=='string')return false;
 try{if(!['https:','http:'].includes(new URL(report.inputUrl).protocol))return false;}catch{return false;}
 return new RegExp('^'+escaped(path.basename(report.file))+'(?:_\\d+)?\\.json$','i').test(name);
}
function cleanup(output){
 if(typeof output!=='string'||!path.isAbsolute(output))throw Error('清理目录必须是完整路径');
 const root=path.resolve(output),directory=path.join(root,FOLDER),result={removed:0,folderRemoved:false};
 if(!fs.existsSync(directory))return result;
 for(const p of [root,directory])if(fs.lstatSync(p).isSymbolicLink()||!same(fs.realpathSync(p),p))throw Error('拒绝清理重定向的附带文件目录');
 if(!fs.lstatSync(directory).isDirectory())return result;
 for(const name of fs.readdirSync(directory)){
  if(!name.toLowerCase().endsWith('.json'))continue;
  const file=path.join(directory,name),stat=fs.lstatSync(file);if(stat.isSymbolicLink()||!stat.isFile()||stat.size>2*1024*1024)continue;
  let report;try{report=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}catch{continue;}
  if(!owned(name,report,root))continue;
  if(!same(fs.realpathSync(directory),directory))throw Error('附带文件目录被重定向，已停止清理');
  fs.unlinkSync(file);result.removed++;
 }
 if(!fs.readdirSync(directory).length){fs.rmdirSync(directory);result.folderRemoved=true;}
 return result;
}
module.exports={cleanup,owned};
