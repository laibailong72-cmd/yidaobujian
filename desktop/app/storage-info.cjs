'use strict';
const fs=require('fs'),path=require('path');
const names=['segments','automation','renders','convert','audio-repair'];
async function size(p){let s;try{s=await fs.promises.lstat(p)}catch{return 0}if(s.isSymbolicLink())return 0;if(!s.isDirectory())return s.isFile()?s.size:0;let sum=0;for(const n of await fs.promises.readdir(p).catch(()=>[]))sum+=await size(path.join(p,n));return sum;}
async function inspect(root){const categories=[];for(const name of names)categories.push({name,bytes:await size(path.join(root,name))});let last=null;try{last=JSON.parse(await fs.promises.readFile(path.join(root,'cleanup-last.json'),'utf8'))}catch{}return {root,categories,bytes:categories.reduce((a,b)=>a+b.bytes,0),last,automatic:true};}
module.exports={inspect};
