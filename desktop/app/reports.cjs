'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const FOLDER='附带文件';
function reportDirectory(videoOrDirectory,isVideo=true){return path.join(isVideo?path.dirname(videoOrDirectory):videoOrDirectory,FOLDER);}
async function saveReport(videoFile,report){const directory=reportDirectory(videoFile);await fs.mkdir(directory,{recursive:true});for(let n=0;n<1000;n++){const destination=path.join(directory,path.basename(videoFile)+(n?'_'+n:'')+'.json');try{await fs.writeFile(destination,JSON.stringify(report,null,2),{flag:'wx'});return destination;}catch(e){if(e.code!=='EEXIST')throw e;}}throw Error('无法建立说明文件');}
module.exports={reportDirectory,saveReport};
