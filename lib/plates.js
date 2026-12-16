'use strict';
const {displaySerial}=require('../public/billing');

// Always compare by the complete, normalized UCC, including the year.
function prefix(value){
  const s=String(value).trim().replace(/\/+$/,'').toUpperCase();
  const m=/^([A-Z]{2})\/(\d{1,5})\/(\d{1,4})$/.exec(s);
  if(!m)throw new Error('Use a plate prefix like GJ/8552/193.');
  return m[1]+'/'+m[2].padStart(5,'0')+'/'+m[3].padStart(4,'0');
}
function number(value){
  const s=String(value??'').trim();
  if(!/^\d{1,6}$/.test(s)||Number(s)<1)throw new Error('Enter a plate number from 1 to 999999.');
  return Number(s);
}
function series(prefixValue,year){
  if(!/^\d{4}$/.test(String(year)))throw new Error('Enter a four-digit plate year.');
  return prefix(prefixValue)+'/'+year+'/';
}
function canonical(value,base){
  const s=String(value??'').trim();
  const parts=s.split('/');
  if(parts.length===1)return base+String(number(s)).padStart(6,'0');
  if(parts.length!==5)throw new Error('Enter the last digits or a complete plate number.');
  return series(parts.slice(0,3).join('/'),parts[3])+String(number(parts[4])).padStart(6,'0');
}
function existing(value,base){
  if(!value)return '';
  try{return canonical(value,base);}catch{return String(value).trim().toUpperCase();}
}
function short(value){
  const parts=value.split('/');
  if(parts.length!==5||!/^\d{6}$/.test(parts[4]))return value;
  return [parts[0],parts[1],parts[2],parts[3],displaySerial(parts[4])].join('/');
}
function parseList(input,base){
  const seen=new Set();
  for(const entry of String(input??'').split(/[\s,;]+/).filter(Boolean)){
    const key=canonical(entry,base);
    if(!key.startsWith(base))throw new Error('List entry '+entry+' has a different prefix or year.');
    seen.add(key);
  }
  return [...seen];
}
function next(config,used){
  if(config.mode==='custom')return '';
  if(config.mode==='list')return config.list.find(k=>!used.has(k))||'';
  for(let n=config.start;n<=999999;n++){
    const key=canonical(n,config.base);
    if(!used.has(key))return key;
  }
  return '';
}
function allocate(config,used,input){
  const key=canonical(input,config.base);
  if(!key.startsWith(config.base))throw new Error('Plate series changed. Reopen the form.');
  if(used.has(key))throw new Error('This plate number is already assigned. Choose another number or reopen the form.');
  if(config.mode!=='custom'){
    const expected=next(config,used);
    if(!expected)throw new Error('No available plates. Check Plate numbers in Settings.');
    if(expected!==key)throw new Error('The next plate changed. Reopen the form to use '+short(expected)+'.');
  }
  return key;
}
module.exports={prefix,number,series,canonical,existing,short,parseList,next,allocate};
