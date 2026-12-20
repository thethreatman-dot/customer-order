'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const code=require('../lib/code');
const sqlite=process.getBuiltinModule?.('node:sqlite');
test('subsidy link and unlink preserve the original invoice and booking', {skip:!sqlite}, async t=>{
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
});
