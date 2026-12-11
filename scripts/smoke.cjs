'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),desktop=path.join(root,'desktop'),dir=path.join(desktop,'cache','smoke-'+Date.now());fs.mkdirSync(dir,{recursive:true});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 let child,info;const checks=[];
 try{
  const metadata=path.join(desktop,'cache/service.json');let old;try{old=JSON.parse(fs.readFileSync(metadata,'utf8'));}catch{}
  if(old){try{process.kill(old.pid,0);throw Error('App may already be running; close it before smoke test');}catch(e){if(e.code!=='ESRCH')throw e;}}
  let stderr='';child=spawn(process.execPath,['app/server.cjs'],{cwd:desktop,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stderr.on('data',b=>{stderr+=b;});child.stdout.resume();
  for(let i=0;i<150;i++){try{const x=JSON.parse(fs.readFileSync(metadata,'utf8'));if(x.pid===child.pid){info=x;break;}}catch{}if(child.exitCode!==null)throw Error('Backend exited: '+stderr);await delay(100);}
  assert(info,'Backend did not start: '+stderr);
  const base='http://127.0.0.1:'+info.port;
  const api=async(route,data)=>{const r=await fetch(base+route,{method:data?'POST':'GET',headers:{'X-Tool-Token':info.token,Origin:base,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(15000)});assert.equal(r.status,200,route+': '+await r.clone().text());return r.json();};
  const member=await api('/api/account/state');assert.equal(member.membership.allowed,true);assert.equal(member.binding,'none');assert.equal(member.edition,'community');checks.push('Free community account; no machine binding');
  const denied=await fetch(base+'/api/account/state');assert.equal(denied.status,403);checks.push('API rejects missing token');
  for(const route of ['/api/state','/api/convert/state','/api/studio/state','/api/automation/state','/api/qianchuan/state'])await api(route);checks.push('All local state endpoints respond');
  const urls=new Set(['/','/account','/convert','/studio?mode=golden','/automation','/compass','/qianchuan','/review']);
  for(const route of [...urls]){const r=await fetch(base+route);assert.equal(r.status,200,route);const html=await r.text();for(const m of html.matchAll(/(?:src|href)=["'](\/[^"'#?]+\.(?:js|css))["']/g))urls.add(m[1]);}
  for(const route of urls){const r=await fetch(base+route);assert.equal(r.status,200,route);}checks.push('Local pages and JS/CSS resources load ('+urls.size+')');
  await api('/api/quit',{});await new Promise(resolve=>{if(child.exitCode!==null)return resolve();const t=setTimeout(resolve,10000);child.once('exit',()=>{clearTimeout(t);resolve();});});assert.notEqual(child.exitCode,null,'Backend did not quit');checks.push('Backend graceful shutdown');
  const {run,inspect}=require('../desktop/app/studio.cjs');const ff=path.join(desktop,'runtime/ffmpeg.exe'),fixture=path.join(dir,'input.mp4');
  await run(ff,['-v','error','-y','-f','lavfi','-i','testsrc2=size=160x240:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','2','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac',fixture],{signal:AbortSignal.timeout(30000)});
  const {render,defaults}=require('../desktop/app/convert.cjs');const outputDir=path.join(dir,'output');fs.mkdirSync(outputDir,{recursive:true});
  const profile={...defaults()[0],fps:30,width:160,height:240,resolution:'source',bitrate:800,maxrate:1200,speed:'fast'};
  const result=await render({id:'smoke',input:fixture,inputDuration:2,profile,format:'mp4',accelerate:false,directory:outputDir,basename:'converted',workers:1},AbortSignal.timeout(60000),()=>{});
  assert(result.file&&fs.statSync(result.file).size>1000);const media=await inspect(result.file,AbortSignal.timeout(15000));assert.equal(media.width,160);assert.equal(media.height,240);assert.equal(media.audio,true);assert(Math.abs(media.duration-2)<.3);checks.push('Real video conversion preserves size, duration and audio');
  const report={ok:true,checks,at:new Date().toISOString()};fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{if(child&&child.exitCode===null)child.kill();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
