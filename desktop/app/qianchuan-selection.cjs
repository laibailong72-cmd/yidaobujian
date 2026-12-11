'use strict';
function resolve(accounts,preferred='',fresh=[]){
 const known=new Set(accounts.map(a=>a.id)),current=[...new Set(fresh)].filter(id=>known.has(id));
 if(current.length===1&&!current.includes(preferred))return {id:current[0],reason:'本次登录识别到的账户'};
 if(known.has(preferred))return {id:preferred,reason:'上次选择'};
 if(current.length===1)return {id:current[0],reason:'本次登录识别到的账户'};
 if(accounts.length===1)return {id:accounts[0].id,reason:'唯一账户'};
 return {id:'',reason:accounts.length?'多个账户，请选择一次':'尚未读取账户'};
}
function rowsToAccounts(rows){const found=new Map();for(const row of rows){const m=/ID[：:]\s*(\d{12,22})/.exec(row);if(!m)continue;const name=row.slice(0,m.index).trim().split('\n').filter(Boolean).pop()?.trim();if(name&&name.length<160)found.set(m[1],{id:m[1],name,seen:new Date().toISOString()});}return [...found.values()];}
module.exports={resolve,rowsToAccounts};
