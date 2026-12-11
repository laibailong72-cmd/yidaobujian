'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),runtime=path.join(root,'desktop/runtime');
const results=[];function check(name,fn){try{const detail=fn();results.push({name,ok:true,detail});}catch(e){results.push({name,ok:false,error:e.message});}}
check('Windows x64',()=>{if(process.platform!=='win32'||process.arch!=='x64')throw Error('Desktop requires Windows x64');return process.platform+'/'+process.arch;});
check('Node.js',()=>{if(Number(process.versions.node.split('.')[0])<24)throw Error('Requires Node >=24');return process.versions.node;});
check('SQLite',()=>{require('node:sqlite');return 'available';});
check('Playwright',()=>require('playwright-core/package.json').version);
check('Microsoft Edge',()=>{const p=require('../desktop/app/edge-path.cjs').edgePath();if(!p)throw Error('Install Microsoft Edge: https://www.microsoft.com/edge/download');return p;});
for(const name of ['ffmpeg','ffprobe'])check(name,()=>{const r=spawnSync(path.join(runtime,name+'.exe'),['-version'],{encoding:'utf8',windowsHide:true,timeout:15000});if(r.error)throw r.error;if(r.status!==0)throw Error(r.stderr||'Cannot start');return r.stdout.split(/\r?\n/)[0];});
check('Extension resources',()=>{const dir=path.join(root,'browser-extension'),m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));const files=[m.background.service_worker,...m.content_scripts.flatMap(c=>c.js||[]),...Object.values(m.icons),...m.web_accessible_resources.flatMap(r=>r.resources)];for(const f of files)if(!fs.existsSync(path.join(dir,f)))throw Error('Missing '+f);return m.name+' '+m.version;});
check('Writable project folder',()=>{const p=path.join(root,'desktop/cache');fs.mkdirSync(p,{recursive:true});const f=path.join(p,'.doctor-'+process.pid);fs.writeFileSync(f,'ok',{flag:'wx'});fs.unlinkSync(f);return p;});
console.log(JSON.stringify({ok:results.every(r=>r.ok),checks:results},null,2));if(results.some(r=>!r.ok))process.exitCode=1;
