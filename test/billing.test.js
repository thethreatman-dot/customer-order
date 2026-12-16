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
