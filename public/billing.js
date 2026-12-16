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
