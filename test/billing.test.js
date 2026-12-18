const test=require('node:test');
const assert=require('node:assert/strict');
const normalBill=require('../public/billing');
const item={name:'Machine',quantity:'2',rate:'100',cgst:'2.5',sgst:'2.5'};
test('mixed rates use each item tax, ignoring client totals',()=>{
  const b=normalBill([item,{...item,name:'Service',cgst:9,sgst:9,totalBill:0}]);
  assert.deepEqual([b.baseAmount,b.cgstAmount,b.sgstAmount,b.totalBill],[400,23,23,446]);
  assert.deepEqual(b.items.map(x=>x.totalBill),[210,236]);
});
test('quantity and GST round to paise per line',()=>{
  const b=normalBill([{...item,rate:'0.10',quantity:'1.95',sgst:'0'}]);
  assert.deepEqual([b.baseAmount,b.cgstAmount,b.sgstAmount,b.totalBill],[0.2,0.01,0,0.21]);
});
test('invalid items cannot be issued',()=>{
  assert.throws(()=>normalBill([]));
  for(const bad of [{name:' '},{rate:-1},{quantity:0},{cgst:101},{sgst:'5.123'}]){
    assert.throws(()=>normalBill([item,{...item,...bad}]));
  }
});
test('group non-adjacent items by the exact tax pair and preserve rounded amounts',()=>{
  const {taxGroups}=require('../lib/grouped');
  const b=normalBill([item,{...item,cgst:9,sgst:9},{...item,rate:150},{...item,cgst:5,sgst:0}]);
  const groups=taxGroups(b.items);
  assert.deepEqual(groups.map(g=>g.items.length),[2,1,1]);
  assert.deepEqual(groups.map(g=>g.baseAmount),[500,200,200]);
  assert.deepEqual(groups.map(g=>g.totalBill),[525,236,210]);
  assert.equal(groups.reduce((sum,g)=>sum+g.totalBill,0),b.totalBill);
});
test('invoice mobile accepts Indian formatting and never invents missing digits',()=>{
  const {invoiceMobile}=require('../public/billing');
  for(const input of ['9876543210','+91 98765-43210','09876543210','91 9876543210']){
    assert.equal(invoiceMobile(input),'9876543210');
  }
  for(const input of ['123456789','',null,'9876543210 ext 2']){
    assert.equal(invoiceMobile(input),'');
  }
});
test('normal item requirements distinguish optional, required and hidden fields',()=>{
  const {resolveItem}=normalBill;
  const cfg=Object.fromEntries(['machine','hsn','quantity','rate','cgstRate','sgstRate'].map(key=>[key,{show:true,required:false}]));
  const settings={raw:{NormalDefaults:JSON.stringify({quantity:2,rate:100,cgst:5,sgst:5})}};
  assert.equal(normalBill([resolveItem({},cfg,settings)]).totalBill,220);
  cfg.hsn.required=true;
  assert.throws(()=>resolveItem({},cfg,settings),/hsn/);
  cfg.hsn.show=false;
  assert.equal(resolveItem({hsn:'ABC'},cfg,settings).hsn,'');
  assert.equal(resolveItem({cgst:'0'},cfg,settings).cgst,'0');
});
test('normal invoice tables grow and reserve room for totals and footer',()=>{
  const {tableLayout}=require('../lib/grouped');
  const heights=[1,2,3,4,5,6].map(n=>tableLayout([n],199)[0]);
  assert.equal(heights[0],148);
  heights.forEach((h,i)=>{
    assert.ok(h+10<=199);
    if(i)assert.ok(h>heights[i-1]);
  });
  const pair=tableLayout([2,1],182);
  assert.ok(pair[0]>=90&&pair[1]>=68&&pair[0]+pair[1]+20<=182);
});
test('inline checks match invoice aliases and padded plates within the same series',()=>{
  const {invoiceKey,duplicateNumberMessage:check}=require('../public/billing');
  const base='GJ/08552/0193/2026/';
  const index={invoices:['470','A-12'].map(invoiceKey),plates:[base+'000123']};
  for(const n of ['470','0470','a-012',' A-0012 '])assert.match(check(index,'invoice',n),/already issued/);
  for(const n of ['123','0123','000123'])assert.match(check(index,'plate',n,base),/already assigned/);
  assert.equal(check(index,'plate','123',base.replace('2026','2025')),'');
  assert.equal(check(index,'invoice','4700'),'');
  assert.equal(check(index,'plate','124',base),'');
  assert.equal(check(index,'invoice',''),'');
});
