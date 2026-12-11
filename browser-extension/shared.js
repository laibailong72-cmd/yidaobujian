'use strict';
(function(g){
 function safeUrl(value,base){if(typeof value!=='string'||!value.trim())return null;try{const u=new URL(value,base);if(u.protocol!=='https:'||u.username||u.password||u.hostname.includes(':')||/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u.hostname)||/\.(local|localhost)$/i.test(u.hostname))return null;return u;}catch{return null;}}
 const domain=(host,name)=>host===name||host.endsWith('.'+name);
 function classify(value,base){const u=safeUrl(value,base);if(!u)return null;let id;
  if(domain(u.hostname,'douyin.com')&&(id=/^\/video\/(\d{15,22})(?:\/|$)/.exec(u.pathname)?.[1]))return {type:'video',id,url:'https://www.douyin.com/video/'+id};
  if(domain(u.hostname,'kuaishou.com')&&(id=/^\/short-video\/([a-z0-9_-]+)(?:\/|$)/i.exec(u.pathname)?.[1]))return {type:'video',id,url:'https://www.kuaishou.com/short-video/'+id};
  if(domain(u.hostname,'jinritemai.com')||domain(u.hostname,'kwaixiaodian.com')){id=u.searchParams.get('product_id')||u.searchParams.get('productId')||u.searchParams.get('promotion_id');if(/^\d{8,24}$/.test(id||''))return {type:'product',id,url:u.href};}
  if(/\.(mp4|webm|mov|m4v)(?:$)/i.test(u.pathname))return {type:'media',id:'',url:u.href};return null;
 }
 function filename(value){return String(value||'视频').replace(/[<>:"/\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,100)||'视频';}
 const api={safeUrl,classify,filename};g.PageHelper=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
