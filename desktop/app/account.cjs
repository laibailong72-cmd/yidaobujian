'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');const {machineId,DeviceStore}=require('./machine-license.cjs');
class Account {
 constructor(work,options={}){this.deviceId=options.deviceId||machineId();this.device=new DeviceStore(this.deviceId,options.store);this.work=work;this.file=path.join(work,'profile.json');this.configFile=path.join(work,'membership-config.json');}
 read(file,fallback){try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return fallback}}
 config(){return this.read(this.configFile,{plans:[],contact:'',publicKey:''})}
 profile(){let p=this.read(this.file,null);if(!p){p={id:this.deviceId,machineId:this.deviceId,nickname:'yidaobujian 用户',createdAt:new Date().toISOString(),lastSeen:Date.now()};this.save(p)}if(p.machineId!==this.deviceId){if(p.machineId){p.createdAt=new Date().toISOString();p.lastSeen=Date.now();delete p.license;}p.machineId=this.deviceId;p.id=this.deviceId;this.save(p)}return p}
 save(p){fs.mkdirSync(this.work,{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(p,null,2));fs.renameSync(this.file+'.tmp',this.file)}
 verify(code){const cfg=this.config();if(!cfg.publicKey)throw Error('授权签名尚未配置，请联系管理员');code=String(code||'').trim();const parts=code.split('.');if(parts.length!==2||code.length>10000)throw Error('激活码格式不正确');const [body,sig]=parts;if(!crypto.verify(null,Buffer.from(body),cfg.publicKey,Buffer.from(sig,'base64url')))throw Error('激活码签名无效');const p=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));if(p.installationId!==this.deviceId)throw Error('激活码不属于这台电脑');if(p.type!=='lifetime'||p.product!=='yidaobujian')throw Error('需要 yidaobujian 永久授权激活码');return p}
 state(){const p=this.profile(),cfg=this.config();let device,error;
 try{
  const saved=this.device.load();
  let permanentlyActivated=false;
  if(saved?.license){
   try{this.verify(saved.license);permanentlyActivated=true}catch{}
  }
  device=permanentlyActivated?saved:this.device.state(Date.parse(p.createdAt)); if(permanentlyActivated&&this.device.migrationPending){try{this.device.write(saved);}catch{}}
 }catch(e){error=e.code==='EPERM'||e.code==='EACCES'?'无法更新本机授权记录，请检查授权目录权限。':e.message}const now=Math.max(Date.now(),device?.lastSeen||0),end=device?device.started+86400000:0;let membership={status:device?(now<end?'trial':'expired'):'invalid',label:error||(now<end?'24 小时试用中':'试用已结束，请激活'),expiresAt:end?new Date(end).toISOString():null,remainingSeconds:Math.max(0,Math.ceil((end-now)/1000)),allowed:!!device&&now<end};const license=device?.license||p.license;if(license){try{this.verify(license);membership={status:'active',label:'永久授权 · 已绑定本机',expiresAt:null,remainingSeconds:null,allowed:true}}catch(e){membership.error=e.message}}return {profile:{id:this.deviceId,nickname:p.nickname,createdAt:device?new Date(device.started).toISOString():p.createdAt},membership,activationReady:!!cfg.publicKey,plans:Array.isArray(cfg.plans)?cfg.plans:[],contact:String(cfg.contact||''),enforcement:true,binding:'machine'};}
 assertAllowed(){if(!this.state().membership.allowed)throw Error('24 小时试用已结束，请到个人中心输入永久激活码；已有成品与任务记录仍可查看')}
 update(data){const name=String(data.nickname||'').trim();if(!name||name.length>32)throw Error('昵称需为 1–32 个字符');const p=this.profile();p.nickname=name;this.save(p);return this.state()}
 activate(code){this.verify(code);const p=this.profile();this.device.activate(String(code).trim(),Date.parse(p.createdAt));p.id=this.deviceId;delete p.license;this.save(p);return this.state()}
}
module.exports={Account};
