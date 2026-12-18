'use strict';
// Compute each line in paise. Round the taxable value first, then each tax independently.
function normalBill(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('Enter 1 to 100 items.');
  const items=rows.map((row,i)=>{
    const fail=key=>{throw Error('Check '+key+' on item '+(i+1)+'.');};
    const name=String(row.name||'').trim(),hsn=String(row.hsn||'').trim();
    if(!name||name.length>120)fail('description');
    if(hsn.length>20)fail('HSN');
    function decimal(k,max){
      if(!/^\d{1,10}(\.\d{1,2})?$/.test(String(row[k]))||+row[k]>max)fail(k);
      return Math.round(+row[k]*100);
    }
    const q=decimal('quantity',999999),r=decimal('rate',9999999999),c=decimal('cgst',100),s=decimal('sgst',100);
    if(!q||!r||q*r>1e14)fail('rate or quantity');
    const base=Math.round(q*r/100);
    if(!base)fail('taxable value');
    const tax=bps=>Number((BigInt(base)*BigInt(bps)+5000n)/10000n);
    const a=tax(c),b=tax(s);
    return {name,hsn,quantity:q/100,rate:r/100,cgst:c/100,sgst:s/100,baseAmount:base/100,cgstAmount:a/100,sgstAmount:b/100,totalBill:(base+a+b)/100};
  });
  const sum=k=>items.reduce((n,x)=>n+Math.round(x[k]*100),0)/100;
  const {cgst,sgst,hsn}=items[0];
  return {items,cgst,sgst,hsn,baseAmount:sum('baseAmount'),cgstAmount:sum('cgstAmount'),sgstAmount:sum('sgstAmount'),totalBill:sum('totalBill')};
}
if(typeof module!=='undefined')module.exports=normalBill;

function invoiceMobile(value){
  const digits=String(value??'').trim().replace(/[\s()-]/g,'');
  const match=/^(?:\+?91|0)?(\d{10})$/.exec(digits);
  return match?match[1]:'';
}
if(typeof module!=='undefined')module.exports.invoiceMobile=invoiceMobile;

// Compare and print numeric serials consistently, including legacy padded values.
function displaySerial(value){
  const raw=String(value??'').trim();
  if(!/^\d+$/.test(raw))return raw;
  const digits=raw.replace(/^0+(?=\d)/,'');
  return digits.length<6?'0'+digits:digits;
}
const itemFields={name:'machine',hsn:'hsn',quantity:'quantity',rate:'rate',cgst:'cgstRate',sgst:'sgstRate'};
function resolveItem(row,cfg,settings){
  const defaults=JSON.parse(settings.raw.NormalDefaults||'{}');
  const fallback={name:defaults.name||'Item',hsn:'',quantity:defaults.quantity||1,rate:defaults.rate||settings.defaultTotalBill,
    cgst:defaults.cgst??settings.cgst,sgst:defaults.sgst??settings.sgst};
  const item={...row};
  for(const [key,field] of Object.entries(itemFields)){
    const blank=!String(item[key]??'').trim();
    if(!cfg[field].show||(blank&&!cfg[field].required))item[key]=fallback[key];
    else if(blank)throw Error('Enter '+field+' for every item.');
  }
  return item;
}
if(typeof module!=='undefined')Object.assign(module.exports,{displaySerial,resolveItem});

function invoiceKey(n){
  return String(n??'').trim().toUpperCase().replace(/\s/g,'').replace(/(^|\D)0+(?=\d)/g,'$1');
}

function duplicateNumberMessage(index,kind,value,base=''){
  const raw=String(value??'').trim();
  if(!raw)return '';
  if(kind==='invoice'){
    return index.invoices.includes(invoiceKey(raw))?'Invoice number already issued. Enter a different number.':'';
  }
  if(!/^\d{1,6}$/.test(raw)||Number(raw)<1)return 'Enter digits from 1 to 999999.';
  return index.plates.includes(base+raw.padStart(6,'0'))?'Plate number already assigned. Enter a different number.':'';
}
if(typeof module!=='undefined')Object.assign(module.exports,{invoiceKey,duplicateNumberMessage});
