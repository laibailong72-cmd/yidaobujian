'use strict';
const fs=require('node:fs');
// Link a completed private staging file, then let the caller remove its staging name.
// Both operations refuse to overwrite an existing output.
function publish(source,target){try{fs.linkSync(source,target);}catch(e){if(e.code==='EEXIST')throw e;fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);}}
module.exports={publish};
