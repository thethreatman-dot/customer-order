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
test('Orders invoice status includes all voucher Yes orders, even delivered and legacy invoices',()=>{
  const rows=[{voucher:'No'},{voucher:'No',invoiceIssued:true},{voucher:'Yes',invoiceNumber:'475'},
    {voucher:'Yes',invoiceIssued:true,status:'Delivered'},...Array(9).fill({voucher:'Yes',status:'Delivered'})];
  assert.deepEqual(voucherOrders(rows,true),rows.slice(2,4));
  assert.equal(voucherOrders(rows,false).length,9);
});

const {historyDetails}=require('../public/reports');
test('legacy payment details compare amounts without inventing missing values',()=>{
  const entry={Action:'Edited payment',EntityType:'Payment',EntityId:'p',
    BeforeJson:JSON.stringify({TotalAmount:'500',Note:'cash'}),
    AfterJson:JSON.stringify({lines:[{mode:'UPI',amount:900,upiAccount:'Shop'}],note:'',password:'private'})};
  const {rows}=historyDetails(entry);
  assert.equal(rows.find(r=>r.label==='Payment total').changed,true);
  assert.equal(rows.find(r=>r.label==='Payment breakdown').before,'Not recorded');
  assert.equal(rows.find(r=>r.label==='Payment note').after,'Empty');
  assert.ok(!JSON.stringify(rows).includes('private'));
  const earlier=[{...entry,AfterJson:JSON.stringify({lines:[{mode:'Cash',amount:500}]})}];
  assert.match(historyDetails(entry,earlier).rows.find(r=>r.label==='Payment breakdown').before,/Cash.*previous log/);
});
test('history preserves removals and displays short plates',()=>{
  const {rows}=historyDetails({Action:'Removed plate and S/N',BeforeJson:'{"PlateNumber":"GJ/08552/0193/2026/000123","SerialNumber":"123"}',AfterJson:'{"PlateNumber":"","SerialNumber":""}'});
  assert.deepEqual(rows.map(r=>r.before),['GJ/08552/0193/2026/0123','0123']);
  assert.ok(rows.every(r=>r.changed&&r.after==='Empty'));
  assert.deepEqual(historyDetails({BeforeJson:'invalid'}).rows,[]);
});
