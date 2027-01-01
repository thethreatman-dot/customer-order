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

test('missing dates, mobile and address are always identified independently',()=>{
  const {incompleteFields}=require('../public/reports');
  const full={dateOfVisit:'2026-12-01',expectedDeliveryDate:'2026-12-15',mobile:'9999999999',address:'Idar'};
  assert.deepEqual(incompleteFields(full),[]);
  assert.deepEqual(incompleteFields({...full,dateOfVisit:'',expectedDeliveryDate:' '}),['Visit date','Expected delivery']);
  assert.deepEqual(incompleteFields({...full,mobile:'',address:'—'}),['Mobile','Address']);
});
test('extract digital and scanned subsidy numbers, dates and totals',()=>{
  const {extractInvoice}=require('../public/invoice-scan');
  for(const date of ['16 Dec 2026','16-12-26','2026/12/16']){
    const parsed=extractInvoice('Invoice date | '+date+'\nInvoice No. 470\nS/N : 0123\nUCC GJ / 08552/0193/2026/0123\nSub Total 149000\nTOTAL 1,56,450.00');
    assert.deepEqual(parsed,{invoiceNumber:'470',invoiceDate:'2026-12-16',serialNumber:'0123',plateNumber:'GJ/08552/0193/2026/0123',total:'156450.00'});
  }
});

test('manual entry ignores a late scan and accepts a different invoice total',async()=>{
  const el={},noop=()=>{},get=id=>el[id]??={value:'',focus:noop,setCustomValidity:noop,refreshNumber:noop};
  let finish;
  const form=get('pdf-import'),submit={};
  form.isConnected=true;
  form.querySelector=()=>submit;
  form.elements=new Proxy({},{get:(_,key)=>get(key)});
  get('pdf').files=[{size:12000}];
  const ctx={$:get,modal:{addEventListener:noop},AbortController,watchNumber:noop,
    icon:noop,header:noop,esc:noop,input:noop,actions:noop,invoiceRequired:noop,money:String,
    issued:()=>false,setModal:noop,readInvoicePDF:()=>new Promise(resolve=>{finish=resolve;})};
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../public/assignments.js'),'utf8'),ctx);
  ctx.invoiceUpload({voucher:'Yes',totalBill:150});
  const pending=get('pdf').onchange();
  get('skip-read').onclick();
  get('invoiceNumber').value='473';
  finish({invoiceNumber:'999',total:'150'});
  await pending;
  assert.equal(get('invoiceNumber').value,'473');
  assert.equal(get('read-fields').disabled,false);
  get('total').value='149';
  get('total').oninput();
  assert.equal(submit.disabled,false);
  assert.match(get('total-match').textContent,/Different total allowed/);
  get('total').value='150';
  get('total').oninput();
  assert.equal(submit.disabled,false);

  let captured,scanned;
  const camera=get('camera');
  camera.click=()=>{captured=true;};
  get('take-photo').onclick();
  assert.equal(captured,true);
  const photo={type:'image/jpeg',size:5000000,name:'camera.jpg'};
  camera.files=[photo];
  const pdf={type:'application/pdf',size:149000};
  ctx.invoicePhotoPDF=async file=>{assert.equal(file,photo);return pdf;};
  ctx.readInvoicePDF=async file=>{scanned=file;return {invoiceNumber:'480',total:'150'};};
  await camera.onchange();
  assert.equal(scanned,pdf);
  assert.equal(get('invoiceNumber').value,'480');
  assert.equal(get('reviewed').checked,false);
  assert.equal(submit.disabled,false);
  // The shared submit handler disables the button before calling the form handler.
  submit.disabled=true;
  let sent;
  ctx.FileReader=class{readAsDataURL(file){assert.equal(file,pdf);this.result='data:application/pdf;base64,YQ==';this.onload();}};
  ctx.FormData=class extends Map{constructor(){super([['total','149'],['invoiceNumber','480']]);}};
  ctx.run=async(name,p)=>{sent={name,p};};
  ctx.afterSave=ctx.toast=noop;
  await form.onsubmit({preventDefault:noop});
  assert.equal(sent?.name,'importInvoice');
  assert.equal(sent.p.total,'149');
  assert.equal(sent.p.base64,'YQ==');
  ctx.invoicePhotoPDF=async()=>{throw Error('Unreadable photo');};
  await camera.onchange();
  assert.equal(submit.disabled,true);
  assert.equal(get('read-status').textContent,'Unreadable photo');
});
