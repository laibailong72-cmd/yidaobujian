'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(root,'../dist');fs.mkdirSync(out,{recursive:true});
const roots=['README.md','LICENSE','package.json','package-lock.json','.gitignore','SKILL.md','install.cmd','start.cmd','desktop/app','desktop/yidaobujian.ps1','desktop/yidaobujian.vbs','browser-extension','scripts','tests','skills','docs'];
const stage=fs.mkdtempSync(path.join(out,'source-'));const target=path.join(stage,'yidaobujian');fs.mkdirSync(target);for(const f of roots){const from=path.join(root,f);if(!fs.existsSync(from))throw Error('Missing '+f);fs.cpSync(from,path.join(target,f),{recursive:true});}
function archive(from,to){execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Add-Type -AssemblyName System.IO.Compression.FileSystem; if([IO.File]::Exists($env:YDBJ_ZIP_TARGET)){[IO.File]::Delete($env:YDBJ_ZIP_TARGET)}; [IO.Compression.ZipFile]::CreateFromDirectory($env:YDBJ_ZIP_SOURCE,$env:YDBJ_ZIP_TARGET,[IO.Compression.CompressionLevel]::Optimal,$true)'],{windowsHide:true,stdio:'inherit',env:{...process.env,YDBJ_ZIP_SOURCE:from,YDBJ_ZIP_TARGET:to}});}
archive(path.join(root,'browser-extension'),path.join(root,'一刀不剪-浏览器插件.zip'));
archive(path.join(root,'skills/yidaobujian'),path.join(root,'一刀不剪-Agent技能.zip'));
archive(target,path.join(out,'一刀不剪-Windows-源码安装版.zip'));
fs.copyFileSync(path.join(out,'一刀不剪-Windows-源码安装版.zip'),path.join(root,'一刀不剪-Windows-源码安装版.zip'));
console.log(JSON.stringify({sourceZip:path.join(out,'一刀不剪-Windows-源码安装版.zip'),pluginZip:path.join(root,'一刀不剪-浏览器插件.zip'),skillZip:path.join(root,'一刀不剪-Agent技能.zip')}));
