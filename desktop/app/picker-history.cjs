'use strict';

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const sections={
 '/source':'source','/download':'download','/convert':'convert','/automation':'automation',
 '/watermark-check':'watermark','/qianchuan':'qianchuan','/images':'images','/review':'review',
};
function folderKey(referer,origin,kind,purpose){
 let section='shared';
 try{
  const ref=new URL(referer);
  if(ref.origin===origin){
   section=ref.pathname==='/studio'?'golden':(sections[ref.pathname]||section);
  }
 }catch{}
 const group=purpose==='hook-folder'?'hook':purpose==='import'||kind==='folder'||kind==='videos'?'video':kind;
 return section+':'+group;
}
function validDirectory(value){
 if(typeof value!=='string'||!path.isAbsolute(value)||value.includes('\0'))return '';
 const resolved=path.resolve(value);
 try{return fs.statSync(resolved,{throwIfNoEntry:false})?.isDirectory()?resolved:'';}
 catch{return '';}
}
function read(historyFile){
 try{
  const saved=JSON.parse(fs.readFileSync(historyFile,'utf8'));
  if(saved&&typeof saved==='object'&&!Array.isArray(saved))return saved;
 }catch{}
 return {};
}
function initialFolder(historyFile,key,configured){
 const remembered=validDirectory(read(historyFile)[key]);
 if(remembered)return remembered;
 if(typeof configured!=='string'||!path.isAbsolute(configured))return '';
 return validDirectory(configured)||validDirectory(path.dirname(configured));
}
function rememberFolder(historyFile,key,kind,selected){
 if(!Array.isArray(selected)||!selected.length||typeof selected[0]!=='string')return false;
 const first=selected[0];
 const directory=validDirectory(['folder','output'].includes(kind)?first:path.dirname(first));
 if(!directory)return false;
 const history=read(historyFile);
 if(history[key]===directory)return true;
 history[key]=directory;
 const temporary=historyFile+'.'+crypto.randomUUID()+'.tmp';
 try{
  fs.writeFileSync(temporary,JSON.stringify(history,null,2),{flag:'wx'});
  fs.renameSync(temporary,historyFile);
 }finally{
  try{fs.unlinkSync(temporary);}catch{}
 }
 return true;
}
module.exports={folderKey,initialFolder,rememberFolder};
