'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
let cachedId;
function machineId(){if(cachedId)return cachedId;if(process.platform!=='win32')throw Error('当前机器码授权仅支持 Windows');const text=execFileSync('reg.exe',['query','HKLM\\SOFTWARE\\Microsoft\\Cryptography','/v','MachineGuid','/reg:64'],{encoding:'utf8',windowsHide:true,timeout:5000});const guid=/MachineGuid\s+REG_SZ\s+([a-f0-9-]{36})/i.exec(text)?.[1];if(!guid)throw Error('无法读取机器码，请检查系统权限');const h=crypto.createHash('sha256').update('yidaobujian-device-v1:'+guid.toLowerCase()).digest('hex').slice(0,32);return cachedId=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-')}
function crypt(input,operation){const ps="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); $r=[Security.Cryptography.ProtectedData]::"+operation+"($b,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine); [Console]::Out.Write([Convert]::ToBase64String($r))";return Buffer.from(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{stdio:['pipe','pipe','pipe'],input:Buffer.from(input).toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000}).trim(),'base64')}
class DeviceStore{
 constructor(id, options = {}) {
  this.id = id;
  const local = process.env.LOCALAPPDATA || path.join(require('node:os').homedir(), 'AppData', 'Local');
  this.dir = options.dir || path.join(local, 'yidaobujian', 'device-license');
  const name = id + '.dat';
  this.file = path.join(this.dir, name);
  const volume = path.parse(path.resolve(__dirname, '..')).root;
  const priorDirectories = [path.join(volume, 'Codex项目', 'yidaobujian-设备授权'), 'D:/Codex项目/yidaobujian-设备授权'];
  this.previousFiles = options.dir ? [] : [...new Set(priorDirectories.map(dir => path.resolve(dir, name)))];
  this.codec = options.codec || { encode: bytes => crypt(bytes, 'Protect'), decode: bytes => crypt(bytes, 'Unprotect') };
  this.cached = null;
  this.checked = 0;
 }
 load() {
  const candidates = [this.file, ...this.previousFiles].filter(file => fs.existsSync(file));
  let record = null; let savedLocally = false; this.migrationPending = false;
  for (const file of candidates) {
   try {
    const current = JSON.parse(this.codec.decode(fs.readFileSync(file)).toString('utf8'));
    if (current.machineId !== this.id || !Number.isFinite(current.started) || !Number.isFinite(current.lastSeen)) continue;
    if (!record) {
     record = current; savedLocally = file === this.file;
     continue;
    }
    record.started = Math.min(record.started, current.started);
    record.lastSeen = Math.max(record.lastSeen, current.lastSeen);
    if (!record.license && current.license) { record.license = current.license; this.migrationPending = true; }
   } catch {}
  }
  if (candidates.length && !record) throw Error('设备授权记录无法读取，请联系管理员重新激活；不会重置试用');
  this.migrationPending ||= !!record && !savedLocally; return record;
 }
 write(p){fs.mkdirSync(this.dir,{recursive:true});const temp=this.file+'.'+crypto.randomUUID()+'.tmp';try{fs.writeFileSync(temp,this.codec.encode(Buffer.from(JSON.stringify(p))));fs.renameSync(temp,this.file)}finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}this.cached=p;this.checked=Date.now();return p;}
 state(startHint){const now=Date.now();if(this.cached&&now-this.checked>=0&&now-this.checked<60000)return this.cached;const old=this.load();const hint=Number.isFinite(startHint)?Math.min(now,startHint):now;const p=old||{machineId:this.id,started:hint,lastSeen:now};p.started=Math.min(p.started,hint);p.lastSeen=Math.max(now,p.lastSeen);return this.write(p)}
 license(){return (this.cached||this.load())?.license||null}
 activate(license,startHint){let p;try{p=this.load()}catch{}p=p||{machineId:this.id,started:Number.isFinite(startHint)?Math.min(Date.now(),startHint):Date.now(),lastSeen:Date.now()};p.license=license;p.lastSeen=Math.max(p.lastSeen,Date.now());return this.write(p)}
}
module.exports={machineId,DeviceStore};
