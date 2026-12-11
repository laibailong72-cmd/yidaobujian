'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
// The MIT public edition has no activation, machine binding, or trial timer.
class Account{
 constructor(work){this.file=path.join(work,'profile.json');}
 profile(){let p;try{p=JSON.parse(fs.readFileSync(this.file,'utf8'));}catch{}if(!p||typeof p.id!=='string'){p={id:crypto.randomUUID(),nickname:'一刀不剪用户',createdAt:new Date().toISOString()};this.save(p);}return p;}
 save(p){fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(p,null,2));fs.renameSync(this.file+'.tmp',this.file);}
 state(){const p=this.profile();return{profile:{id:p.id,nickname:p.nickname,createdAt:p.createdAt},membership:{status:'active',label:'开源版 · 免费使用',allowed:true,expiresAt:null,remainingSeconds:null},activationReady:false,plans:[],contact:'MIT 开源版，无需卡密或机器码',enforcement:false,binding:'none',edition:'community'};}
 assertAllowed(){}
 update(data){const nickname=String(data.nickname||'').trim();if(!nickname||nickname.length>32)throw Error('昵称需为 1–32 个字符');const p=this.profile();p.nickname=nickname;this.save(p);return this.state();}
 activate(){throw Error('开源版无需激活，请直接使用');}
}
module.exports={Account};
