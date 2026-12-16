'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {reportView,voucherOrders}=require('../public/reports');

test('registry filters follow the current customer link across all three tabs',()=>{
  const invoices=[{OrderId:'n',Source:'Normal bill'},{OrderId:'s',Source:'Invoice only'},{OrderId:'c',CustomerId:'C1'}];
  const data={invoices,serialNumbers:[{OrderId:'s'},{OrderId:'c'}],plateNumbers:[{OrderId:'s'},{OrderId:'c'}]};
  assert.deepEqual(reportView(data,'Sort by type').inv.map(x=>x.OrderId),['c','s','n']);
  assert.equal(reportView(data,'Normal bill').plate.length,0);
  for(const tab of ['serial','plate','inv'])assert.equal(reportView(data,'Subsidy bill')[tab].length,1);
  invoices[1].CustomerId='C2';
  for(const tab of ['serial','plate','inv']){
    assert.equal(reportView(data,'Added customer')[tab].length,2);
    assert.equal(reportView(data,'Subsidy bill')[tab].length,0);
  }
});
test('dashboard invoice status includes all voucher Yes orders, even delivered and legacy invoices',()=>{
  const rows=[{voucher:'No'},{voucher:'No',invoiceIssued:true},{voucher:'Yes',invoiceNumber:'475'},
    {voucher:'Yes',invoiceIssued:true,status:'Delivered'},...Array(9).fill({voucher:'Yes',status:'Delivered'})];
  assert.deepEqual(voucherOrders(rows,true),rows.slice(2,4));
  assert.equal(voucherOrders(rows,false).length,9);
});
