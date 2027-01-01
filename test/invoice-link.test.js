'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

const sqlite=process.getBuiltinModule?.('node:sqlite');
async function fixture(t){
// Each in-memory database needs a fresh schema initialization promise.
delete require.cache[require.resolve('../lib/code')];
const code=require('../lib/code');
const {DatabaseSync}=sqlite;
const database = new DatabaseSync(':memory:');

// Adapt the small set of Postgres queries emitted by this app to local SQLite.
function query(sql, values = []) {
  if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
  if (sql.startsWith('select json_build_object(')) {
    const tables = Array.from(sql.matchAll(/from "([A-Za-z]+)" x/g), match => match[1]);
    const data = {};
    for (const table of tables) {
      data[table] = database.prepare(`SELECT * FROM "${table}" ORDER BY "_n"`).all()
        .map(({ _n, ...row }) => row);
    }
    return { rows: [{ d: data }] };
  }
  if (sql.startsWith('create table if not exists') || /^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) {
    database.exec(sql.replaceAll('"_n" bigserial', '"_n" integer primary key autoincrement')
      .replaceAll('text primary key,', 'text unique not null,'));
    return { rows: [] };
  }
  const args = [];
  const statement = database.prepare(sql.replace(/\$([0-9]+)/g, (_, index) => {
    args.push(values[Number(index) - 1]);
    return '?';
  }).replaceAll('::int', ''));
  if (/^select /i.test(sql)) {
    const rows = statement.all(...args);
    for (const row of rows) if (row.data instanceof Uint8Array) row.data = Buffer.from(row.data);
    return { rows };
  }
  statement.run(...args);
  return { rows: [] };
}

const pool = { query, connect: async () => ({ query, release() {} }) };

t.after(()=>database.close());
const run=(name,...args)=>code.execute(pool,name,args);
await code.ensureSchema(pool);
const settings=await run('saveSettings',{AccountHolder:'Example',BankAndBranch:'Branch',AccountNumber:'123456',IFSC:'TEST000001',PlateMode:'custom',InvoiceMode:'custom'});
const buyer={customerName:'Original',machine:'Potato Digger SA-53',mobile:'9999999999',address:'Idar',pinCode:'383440',voucher:'Yes',dateOfVisit:'2026-12-15',expectedDeliveryDate:'2026-12-17',invoiceDate:'2026-12-16'};
return {settings,run,buyer,query};
}
test('subsidy link and unlink preserve the original invoice and booking', {skip:!sqlite}, async t=>{
const {settings,run,buyer}=await fixture(t);
const invoice=await run('issueStandalone',{...buyer,billType:'subsidy',invoiceNumber:'476',plateNumber:'345',serialNumber:'0345',cgst:settings.cgst,sgst:settings.sgst,totalBill:settings.defaultTotalBill,hsn:settings.hsn});
const {order:o}=await run('saveBooking',{...buyer,customerName:'Booking',advanceLines:[{mode:'Cash',amount:1000}]});
const {order:no}=await run('saveBooking',{...buyer,voucher:'No',mobile:'9999999998'});
const reg=()=>run('getRegistries');
const before=await reg();
const id=before.plateNumbers[0].NumberId;
await run('exportPlateBatch',[id]);
const detail=()=>run('getOrderDetail',o.orderId);
const original=await detail();
const payload=(x,b,action)=>({action,invoiceId:x.InvoiceId,from:x.OrderId,number:x.InvoiceNumber,fileId:x.FileId,
  updatedAt:x.UpdatedAt,orderId:b.orderId,name:b.customerName,customerId:b.customerId,orderUpdatedAt:b.updatedAt});
const change=p=>run('changeInvoiceLink',p);
const inv=before.invoices[0];
await assert.rejects(change(payload(inv,no,'link')),/Voucher/);
const link=payload(inv,o,'link');
await change(link);
await assert.rejects(change(link),/changed/);
const linked=await detail();
assert.equal(linked.invoice.FileId,invoice.fileId);
assert.equal(linked.documents[0].FileId,invoice.fileId);
assert.equal(linked.order.invoiceNumber,'476');
assert.equal(linked.order.serialNumber,'0345');
assert.equal(linked.order.totalPaid,1000);
assert.equal((await reg()).plateNumbers[0].CustomerId,o.customerId);
const unlink=payload(linked.invoice,linked.order,'unlink');
await change(unlink);
await assert.rejects(change(unlink),/changed/);
const unlinked=await detail();
assert.equal(unlinked.invoice,null);
assert.equal(unlinked.order.plateNumber,'');
assert.deepEqual(unlinked.payments,original.payments);
assert.deepEqual(unlinked.documents,original.documents);
const after=await reg();
assert.equal(after.plateNumbers[0].NumberId,id);
assert.ok(after.exportedPlateNumbers.includes(id));
assert.equal(after.serialNumbers[0].CustomerId,'');
const standalone=await run('getInvoicePrintData',after.invoices[0].OrderId);
assert.equal(standalone.fileId,invoice.fileId);
assert.equal(standalone.standalone.Name,buyer.customerName);
await change(payload(after.invoices[0],unlinked.order,'link'));
assert.equal((await detail()).invoice.InvoiceId,inv.InvoiceId);
const {historyDetails}=require('../public/reports');
const orderId=o.orderId;
await run('saveBooking',{...buyer,orderId,customerName:'Changed name',mobile:'7777777777'});
await run('updatePayment',{paymentId:original.payments.find(p=>p.PaymentType==='Advance').PaymentId,lines:[{mode:'Cheque',amount:2000,chequeNumber:'00123',bankName:'Example'}]});
await run('saveDelivery',{orderId,deliveryDate:'2026-12-16',handover:true,deliveryRemarks:'First'});
await run('saveDelivery',{orderId,deliveryDate:'2026-12-17',handover:false,deliveryRemarks:'Updated'});
await run('changePlate',{numberId:id,invoiceId:inv.InvoiceId,customerId:o.customerId,action:'change',digits:'987'});
const profile=await detail();
assert.match(profile.order.plateNumber,/\/0987$/);
assert.equal(profile.order.serialNumber,'0987');
assert.equal(profile.invoice.FileId,invoice.fileId);
const logs=await run('getOrderAudit',orderId);
const field=(action,label)=>historyDetails(logs.find(a=>a.Action.startsWith(action))).rows.find(r=>r.label===label);
assert.match(field('Changed plate','Plate no.').before,/\/0345$/);
assert.match(field('Changed plate','Plate no.').after,/\/0987$/);
assert.equal(field('Changed plate','S/N').after,'0987');
assert.equal(field('Edited customer','Mobile').before,buyer.mobile);
assert.equal(field('Edited customer','Mobile').after,'7777777777');
assert.match(field('Edited payment','Payment breakdown').before,/Cash/);
assert.match(field('Edited payment','Payment breakdown').after,/Cheque no. 00123/);
assert.equal(field('Edited delivery','Invoice handed over').before,'Yes');
assert.equal(field('Edited delivery','Invoice handed over').after,'No');
assert.equal(field('Edited delivery','Delivery notes').before,'First');
assert.equal(field('Unlinked','Customer ID').after,'Empty');
assert.equal(field('Linked','Customer ID').after,o.customerId);
});

test('manual reservations survive unlink, reassignment, delivery and invoicing', {skip:!sqlite},async t=>{
  const {run,buyer}=await fixture(t);
  const a=(await run('saveBooking',buyer)).order;
  const b=(await run('saveBooking',{...buyer,customerName:'Second'})).order;
  const order=async o=>(await run('getOrderDetail',o.orderId)).order;
  await run('assignPlate',{...a,plateNumber:'321'});
  const current=await order(a);
  assert.equal(current.serialNumber,'0321');
  assert.equal(current.invoiceIssued,false);
  await run('unlinkPlate',current);
  assert.equal((await order(a)).plateNumber,'');
  const free=(await run('getBootstrap')).freePlates[0];
  assert.deepEqual(await run('exportPlateBatch',[free.NumberId]),[]);
  await assert.rejects(run('assignPlate',{...b,plateNumber:'0321'}),/already/);
  await run('assignPlate',{...b,from:free.OrderId,numberId:free.NumberId});
  assert.equal((await run('getBootstrap')).freePlates.length,0);
  await run('saveDelivery',{orderId:b.orderId,handover:false,deliveryDate:'2026-12-18'});
  assert.equal((await order(b)).plateNumber,current.plateNumber);
  const d=await run('generateInvoice',b.orderId,{invoiceNumber:'480',invoiceDate:buyer.invoiceDate});
  assert.equal(d.order.serialNumber,'0321');
  assert.equal((await run('getRegistries')).plateNumbers[0].NumberId,free.NumberId);
  await assert.rejects(run('unlinkPlate',d.order),/invoice/);
});
test('scanned total stays separate from booking and PDF is preserved through edits and relinking', {skip:!sqlite},async t=>{
  const {run,buyer,query}=await fixture(t);
  const doc=await require('pdf-lib').PDFDocument.create();doc.addPage();
  const base64=Buffer.from(await doc.save()).toString('base64');
  const a=(await run('saveBooking',buyer)).order;
  await run('assignPlate',{...a,plateNumber:'123'});
  const current=(await run('getOrderDetail',a.orderId)).order;
  const p={...current,invoiceNumber:'99',invoiceDate:buyer.invoiceDate,total:152250,base64};
  await assert.rejects(run('importInvoice',{...p,total:0}),/total/);
  await assert.rejects(run('importInvoice',{...p,plateNumber:'555'}),/assigned/);
  assert.equal((await run('getRegistries')).invoices.length,0);
  const d=await run('importInvoice',p);
  assert.equal(d.order.totalBill,current.totalBill);
  assert.equal(d.order.invoiceNumber,'99');
  assert.equal(+d.invoice.TotalBill,152250);
  assert.notEqual(d.order.totalBill,152250);
  const changed=await run('changeBookingAmount',{...d.order,previousTotal:d.order.totalBill,baseAmount:'140000',total:'147000'});
  assert.equal(changed.order.totalBill,147000);
  assert.equal(+changed.invoice.TotalBill,152250);
  assert.equal(d.documents[0].FileId,d.invoice.FileId);
  assert.equal(query('select data from "Files" where id=$1',[d.invoice.FileId]).rows[0].data.toString('base64'),base64);
  const b=(await run('saveBooking',{...buyer,customerName:'Second'})).order;
  await assert.rejects(run('importInvoice',{...p,...b,invoiceNumber:'099'}),/unique/);
  await assert.rejects(run('changePlate',{numberId:(await run('getRegistries')).plateNumbers[0].NumberId,action:'delete'}),/original/);
  const change=(x,b,action)=>run('changeInvoiceLink',{action,invoiceId:x.InvoiceId,from:x.OrderId,number:x.InvoiceNumber,fileId:x.FileId,
    updatedAt:x.UpdatedAt,orderId:b.orderId,name:b.customerName,customerId:b.customerId,orderUpdatedAt:b.updatedAt});
  await change(changed.invoice,changed.order,'unlink');
  await change((await run('getRegistries')).invoices[0],b,'link');
  const next=await run('getOrderDetail',b.orderId);
  assert.equal(next.order.totalBill,b.totalBill);
  assert.equal(+next.invoice.TotalBill,152250);
  assert.equal(next.invoice.FileId,d.invoice.FileId);
});

test('price override affects only the selected booking and preserves payments and issued invoices',{skip:!sqlite},async t=>{
  const {run,buyer}=await fixture(t);
  const a=(await run('saveBooking',{...buyer,advanceLines:[{mode:'Cash',amount:1000}]})).order;
  const b=(await run('saveBooking',{...buyer,customerName:'Other'})).order;
  const p={...a,previousTotal:a.totalBill,baseAmount:145000,total:152250};
  await assert.rejects(run('changeBookingAmount',{...p,total:100}),/changed/);
  await assert.rejects(run('changeBookingAmount',{...p,baseAmount:-1}),/positive/);
  const saved=await run('changeBookingAmount',p);
  assert.equal(saved.order.balanceDue,151250);
  assert.equal(saved.order.totalPaid,1000);
  assert.equal((await run('getOrderDetail',b.orderId)).order.totalBill,b.totalBill);
  await assert.rejects(run('changeBookingAmount',p),/changed/);
  const issued=await run('generateInvoice',a.orderId,{invoiceNumber:'890',invoiceDate:buyer.invoiceDate,plateNumber:'222',serialNumber:'222'});
  assert.equal(+issued.invoice.TotalBill,152250);
  await assert.rejects(run('changeBookingAmount',{...p,...issued.order}),/fixed/);
});

for(const source of ['preassigned','during issue','uploaded PDF']){
  test('deleting invoice keeps customer numbers and export history · '+source,{skip:!sqlite},async t=>{
    const {run,buyer}=await fixture(t);
    const {order:o}=await run('saveBooking',{...buyer,advanceLines:[{mode:'Cash',amount:1000}]});
    const get=()=>run('getOrderDetail',o.orderId);
    const options={invoiceNumber:'490',invoiceDate:buyer.invoiceDate,plateNumber:'123',serialNumber:'0123'};
    if(source==='preassigned')await run('assignPlate',{...o,plateNumber:'123'});
    if(source==='uploaded PDF'){
      const doc=await require('pdf-lib').PDFDocument.create();doc.addPage();
      await run('importInvoice',{...o,...options,total:152250,base64:Buffer.from(await doc.save()).toString('base64')});
    }else await run('generateInvoice',o.orderId,options);
    const before=await get(),registry=await run('getRegistries');
    const plateId=registry.plateNumbers[0].NumberId;
    await run('exportPlateBatch',[plateId]);
    await run('deleteInvoice',o.orderId,before.invoice.InvoiceId,'490',o.customerId);
    const after=await get(),saved=await run('getRegistries');
    assert.equal(after.invoice,null);
    assert.equal(after.documents.length,0);
    assert.equal(after.order.totalPaid,1000);
    assert.equal(after.order.plateNumber,before.order.plateNumber);
    assert.equal(after.order.serialNumber,'0123');
    assert.equal(saved.plateNumbers[0].NumberId,plateId);
    assert.equal(saved.serialNumbers[0].NumberId,registry.serialNumbers[0].NumberId);
    assert.deepEqual(await run('exportPlateBatch',[plateId]),[]);
    const other=(await run('saveBooking',{...buyer,customerName:'Other'})).order;
    await assert.rejects(run('assignPlate',{...other,plateNumber:'123'}),/already/);
    const replacement=await run('generateInvoice',o.orderId,{invoiceNumber:'490',invoiceDate:buyer.invoiceDate});
    assert.equal(replacement.order.plateNumber,before.order.plateNumber);
    assert.equal(replacement.order.serialNumber,'0123');
    await run('deleteInvoice',o.orderId,replacement.invoice.InvoiceId,'490',o.customerId);
    await run('changePlate',{numberId:plateId,action:'delete',customerId:o.customerId,invoiceId:''});
    assert.equal((await get()).order.plateNumber,'');
    assert.equal((await get()).order.serialNumber,'');
  });
}
test('deleted standalone subsidy bill leaves a reserved, linkable plate and serial',{skip:!sqlite},async t=>{
  const {run,settings,buyer}=await fixture(t);
  await run('issueStandalone',{...buyer,billType:'subsidy',invoiceNumber:'480',plateNumber:'345',serialNumber:'0345',cgst:settings.cgst,sgst:settings.sgst,totalBill:settings.defaultTotalBill,hsn:settings.hsn});
  const before=await run('getRegistries'),x=before.invoices[0];
  await run('deleteInvoice',x.OrderId,x.InvoiceId,x.InvoiceNumber,'');
  const next=await run('getRegistries'),free=(await run('getBootstrap')).freePlates[0];
  assert.equal(next.invoices.length,0);
  assert.equal(free.NumberId,before.plateNumbers[0].NumberId);
  assert.equal(free.CustomerName,'');
  assert.equal(next.serialNumbers[0].OrderId,free.OrderId);
  const {order}=await run('saveBooking',buyer);
  await assert.rejects(run('assignPlate',{...order,plateNumber:'345'}),/already/);
  await run('assignPlate',{...order,numberId:free.NumberId,from:free.OrderId});
  assert.equal((await run('getOrderDetail',order.orderId)).order.serialNumber,'0345');
});
