'use strict';

const fs=require('node:fs');
const path=require('node:path');

function boxHeader(buffer,available){
 if(buffer.length<8)return null;
 const shortSize=buffer.readUInt32BE(0);
 const header=shortSize===1?16:8;
 if(buffer.length<header)return null;
 const size=shortSize===1?Number(buffer.readBigUInt64BE(8)):shortSize||available;
 if(!Number.isSafeInteger(size)||size<header||size>available)return null;
 return {size,header,type:buffer.toString('latin1',4,8)};
}
function* boxes(buffer,start=0){
 while(start+8<=buffer.length){
  const box=boxHeader(buffer.subarray(start,start+16),buffer.length-start);
  if(!box)return;
  yield {type:box.type,body:buffer.subarray(start+box.header,start+box.size)};
  start+=box.size;
 }
}
function artworkIndex(keys){
 if(!keys||keys.length<8)return 0;
 let index=0;
 for(const key of boxes(keys,8)){
  index++;
  if(key.type==='mdta'&&key.body.toString('utf8')==='com.apple.quicktime.artwork')return index;
 }
 return 0;
}
function sourceInUserData(buffer){
 for(const item of boxes(buffer)){
  if(item.type!=='meta'||item.body.length<4)continue;
  const children=[...boxes(item.body,4)];
  const artwork=artworkIndex(children.find(box=>box.type==='keys')?.body);
  const entries=children.find(box=>box.type==='ilst')?.body;
  if(!artwork||!entries)continue;
  for(const entry of boxes(entries)){
   if(Buffer.from(entry.type,'latin1').readUInt32BE(0)!==artwork)continue;
   for(const part of boxes(entry.body)){
    if(part.type!=='data'||part.body.length<9||part.body.length>256*1024)continue;
    const text=part.body.subarray(8).toString('utf8').replace(/\0+$/,'').trim();
    if(!text.startsWith('{'))continue;
    try{
     const data=JSON.parse(text);
     const source=data?.source_type;
     if(typeof source==='string'&&/^douyin(?:_[a-z0-9]+)*$/i.test(source)){
      return {scope:'MP4 扩展元数据',key:'artwork.source_type',value:source,matched:true};
     }
    }catch{}
   }
  }
 }
 return null;
}
function sourceFromContainer(file,size){
 if(!/^\.(mp4|m4v|mov)$/i.test(path.extname(file)))return null;
 const fd=fs.openSync(file,'r');
 try{
  const header=Buffer.alloc(16);
  for(let cursor=0;cursor+8<=size;){
   const read=fs.readSync(fd,header,0,Math.min(16,size-cursor),cursor);
   const box=boxHeader(header.subarray(0,read),size-cursor);
   if(!box)return null;
   if(box.type==='moov'&&box.size<=16*1024*1024){
    const body=Buffer.alloc(box.size-box.header);
    if(fs.readSync(fd,body,0,body.length,cursor+box.header)!==body.length)return null;
    for(const child of boxes(body)){
     if(child.type==='udta'){
      const recognized=sourceInUserData(child.body);
      if(recognized)return recognized;
     }
    }
    return null;
   }
   cursor+=box.size;
  }
  return null;
 }finally{fs.closeSync(fd);}
}
module.exports={sourceFromContainer};
