'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..');
function normalized(value){
 if(typeof value!=='string')return '';
 let result=value.trim().replace(/^"([^"]+)".*$/,'$1').replace(/,\s*-?\d+\s*$/,'');
 result=result.replace(/%([^%]+)%/g,(all,key)=>process.env[key]||all);
 return result;
}
function findEdge(options={}){
 const env=options.env||process.env,root=options.root||ROOT;
 const exists=options.exists||((file)=>{try{return fs.statSync(file).isFile();}catch{return false;}});
 const valid=value=>{const file=normalized(value);return path.isAbsolute(file)&&path.basename(file).toLowerCase()==='msedge.exe'&&exists(file)?file:'';};
 const choose=(values,source)=>{for(const value of values){const file=valid(value);if(file)return {path:file,source};}return null;};
 let configured='';try{configured=JSON.parse(fs.readFileSync(path.join(root,'work/browser.json'),'utf8')).edgePath||'';}catch{}
 let result=choose([env.YIDAOBUJIAN_EDGE_PATH,configured],'configured');
 if(result)return result;
 const bases=[env.ProgramW6432,env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean);
 const candidates=bases.flatMap(base=>[
  path.join(base,'Microsoft','Edge','Application','msedge.exe'),
  path.join(base,'Edge','App','msedge.exe'),
  path.join(base,'Edge','Application','msedge.exe'),
 ]);
 candidates.push(path.join(root,'runtime','edge','msedge.exe'));
 result=choose(candidates,'known-location');
 if(result)return result;
 try{result=choose([JSON.parse(fs.readFileSync(path.join(root,'cache/browser-path.json'),'utf8')).path],'cached');if(result)return result;}catch{}
 let discovered=[];
 try{discovered=options.discover?options.discover():JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'edge-discovery.ps1')],{encoding:'utf8',windowsHide:true,timeout:12000,env}).replace(/^\uFEFF/,'').trim()||'[]');}catch{}
 if(!Array.isArray(discovered))discovered=[discovered];
 result=choose(discovered,'registered-or-running');
 if(result&&!options.exists)try{fs.mkdirSync(path.join(root,'cache'),{recursive:true});fs.writeFileSync(path.join(root,'cache/browser-path.json'),JSON.stringify(result));}catch{}
 return result;
}
function edgePath(){return findEdge()?.path;}
module.exports={findEdge,edgePath};
if(require.main===module){
 const result=findEdge();
 if(!result){process.stderr.write('未找到可用的 Microsoft Edge，请安装 Edge 或在 work/browser.json 中指定 edgePath。');process.exitCode=2;}
 else process.stdout.write(JSON.stringify(result));
}
