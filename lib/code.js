/* AUTO-GENERATED from the Apps Script Code.gs + a small compatibility layer (Postgres instead of Google Sheets). */
'use strict';
const plates=require('./plates');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();
const TZ = 'Asia/Kolkata';
const Utilities = {
  formatDate(d, tz, fmt) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz || TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(d)).map(x => [x.type, x.value]));
    return fmt.replace('yyyy', p.year).replace('yy', p.year.slice(2)).replace('MM', p.month).replace('dd', p.day);
  },
  getUuid: () => crypto.randomUUID(),
  base64Decode: (s) => Buffer.from(s, 'base64')
};
const Session = { getScriptTimeZone: () => TZ, getActiveUser: () => ({ getEmail: () => 'User' }) };
const store = () => als.getStore();
function getDb_() { return null; }
function ensureSheet_() {}
function ensureDatabaseReady_() {}
function withLock_(fn) { return fn(); }
function dateKey_(d) { try { return Utilities.formatDate(new Date(d), TZ, 'yyyy-MM-dd'); } catch (e) { return ''; } }
function sheetRows_(name) { return store().t[name].map(o => Object.assign({}, o)); }
function appendObject_(name, obj) {
  const row = {}; APP.SHEETS[name].forEach(k => { row[k] = obj[k] == null ? '' : String(obj[k]); });
  if(name==='InvoiceTaxes')store().taxes.set(row.OrderId,row);
  store().t[name].push(row); store().ops.push({ op: 'ins', name, row });
}
function updateByKey_(name, key, val, changes) {
  const row = store().t[name].find(r => r[key] === String(val));
  if (!row) throw new Error(name + ' record not found.');
  const ch = {};
  Object.keys(changes).forEach(k => { if (APP.SHEETS[name].includes(k)) { row[k] = changes[k] == null ? '' : String(changes[k]); ch[k] = row[k]; } });
  store().ops.push({ op: 'upd', name, key, val: String(val), ch });
}
function deleteByKey_(name, key, val) {
  const s = store(); s.t[name] = s.t[name].filter(r => r[key] !== String(val));
  s.ops.push({ op: 'del', name, key, val: String(val) });
}
function saveFile_(id,mime,name,bytes) {
  store().ops.push({op:'raw',sql:'insert into "Files"("id","mime","name","data") values($1,$2,$3,$4)',params:[id,mime,name,bytes]});
  return {FileId:id,FileName:name,MimeType:mime,Url:'/api/file?id='+encodeURIComponent(id)};
}

function uploadDocument(payload) {
  if(!payload?.base64||!payload.fileName) throw new Error('Choose a file.');
  requireOrder_(payload.orderId);
  const bytes=Utilities.base64Decode(payload.base64);
  const sig=bytes.subarray(0,12).toString('hex');
  const mime=sig.startsWith('ffd8ff')?'image/jpeg':sig.startsWith('89504e470d0a1a0a')?'image/png':
    /^52494646........57454250/.test(sig)?'image/webp':sig.startsWith('255044462d')?'application/pdf':'';
  if(!mime||mime!==payload.mimeType)throw new Error('Choose a JPEG, PNG, WebP or PDF.');
  if(mime.startsWith('image/')&&bytes.length>150000)throw new Error('Maximum image size is 150 KB.');
  if(bytes.length>3145728)throw new Error('PDF limit is 3 MB.');
  const name=clean_(payload.fileName),id=nextId_('DOC');
  const file=saveFile_(id,mime,name,bytes);
  let previous=null;
  if(payload.externalDocumentId){
    const old=requireRecord_('Documents','DocumentId',payload.externalDocumentId);
    if(old.OrderId!==payload.orderId||!old.Url.startsWith('https://')||old.FileId!==payload.externalFileId||old.MimeType!==mime)
      throw new Error('Document changed. Refresh first.');
    previous=old;
    updateByKey_('Documents','DocumentId',old.DocumentId,file);
  }else{
    appendObject_('Documents',{DocumentId:id,OrderId:payload.orderId,Category:clean_(payload.category)||'Other',...file,CreatedAt:isoNow_()});
  }
  audit_('Document',payload.orderId,payload.orderId,previous?'Replaced document':'Saved document',previous,requireRecord_('Documents','DocumentId',previous?.DocumentId||id));
  return getOrderDetail(payload.orderId);
}

async function archiveInvoice_(inv,refresh=false){
  if(inv.FileId&&!refresh)return;
  const r=getInvoicePrintData(inv.OrderId);
  const cfg=getInvoiceFieldConfig_(r.normal);
  const bytes=await require('./invoice')(r,(r.normal?NORMAL_FIELDS:INVOICE_FIELDS).filter(f=>cfg[f.key].show),async id=>{
    const result=await store().client.query('select data from "Files" where id = $1',[id]);
    if(!result.rows[0])throw new Error('Missing invoice asset. Check Settings.');
    return result.rows[0].data;
  });
  if(inv.FileId){
    const doc=recordsFor_('Documents','OrderId',inv.OrderId).find(d=>d.Category==='Invoice'&&d.FileId===inv.FileId);
    if(!doc)throw Error('Invoice PDF link is missing. Refresh the invoice before changing its plate.');
    store().ops.push({op:'raw',sql:'update "Files" set "data"=$1 where "id"=$2',params:[bytes,inv.FileId]});
    return;
  }
  const id=nextId_('DOC');
  const file=saveFile_(id,'application/pdf','Invoice-'+inv.InvoiceNumber.replace(/[^\w.-]/g,'_')+'.pdf',bytes);
  appendObject_('Documents',{DocumentId:id,OrderId:inv.OrderId,Category:'Invoice',...file,CreatedAt:isoNow_()});
  updateByKey_('Invoices','InvoiceId',inv.InvoiceId,{FileId:id,PdfUrl:file.Url});
}

async function archiveInvoices(){
  const pending=sheetRows_('Invoices').filter(i=>!i.FileId).slice(0,10);
  for(const i of pending)await archiveInvoice_(i);
  if(getSetting_('DriveClientId'))deleteByKey_('Settings','Key','DriveClientId');
  return pending.length;
}
/** Upgraded Customer Orders & Subsidy Invoice App — Google Apps Script Backend */

const APP = Object.freeze({
  ROOT_FOLDER_NAME: 'Customer Orders App',
  MAX_UPLOAD_BYTES: 10 * 1024 * 1024,
  SHEETS: {
    Settings: ['Key', 'Value'],
    Customers: ['CustomerId', 'Name', 'Reference', 'Mobile', 'PinCode', 'Address', 'CreatedAt', 'UpdatedAt', 'Edited', 'EditedAt'],
    Orders: [
      'OrderId', 'CustomerId', 'Machine', 'DateOfVisit', 'ExpectedDeliveryDate', 'Voucher',
      'TotalBill', 'Status', 'DeliveryDate', 'SerialNumber', 'PlateNumber', 'InvoiceNumber',
      'Remarks', 'DeliveryRemarks', 'CreatedAt', 'UpdatedAt', 'Edited', 'EditedAt', 'DeliveryEdited', 'DeliveryEditedAt'
    ],
    Payments: ['PaymentId', 'OrderId', 'PaymentType', 'PaymentDate', 'TotalAmount', 'Note', 'CreatedAt', 'UpdatedAt', 'Edited', 'EditedAt'],
    PaymentLines: ['PaymentLineId', 'PaymentId', 'Mode', 'Amount', 'UpiAccount', 'ChequeNumber', 'BankName'],
    Documents: ['DocumentId', 'OrderId', 'Category', 'FileId', 'FileName', 'MimeType', 'Url', 'CreatedAt'],
    NormalDetails: ['OrderId','Json'],
    Handovers: ['OrderId','Value'],
    InvoiceBuyers: ['OrderId','Name','Mobile','Address','PinCode','Machine'],
    InvoiceTaxes: ['OrderId','Base','CGST','SGST','HSN'],
    Invoices: ['InvoiceId', 'OrderId', 'CustomerId', 'CustomerName', 'InvoiceNumber', 'InvoiceDate', 'SerialNumber', 'PlateNumber', 'TotalBill', 'Source', 'Status', 'FileId', 'PdfUrl', 'SheetUrl', 'CreatedAt', 'UpdatedAt', 'Edited', 'EditedAt'],
    SerialNumbers: ['NumberId', 'SerialNumber', 'Status', 'OrderId', 'CustomerId', 'CustomerName', 'Source', 'CreatedAt', 'UpdatedAt'],
    PlateNumbers: ['NumberId', 'PlateNumber', 'Status', 'OrderId', 'CustomerId', 'CustomerName', 'Source', 'CreatedAt', 'UpdatedAt'],
    AuditLog: ['AuditId', 'EntityType', 'EntityId', 'OrderId', 'Action', 'BeforeJson', 'AfterJson', 'Actor', 'CreatedAt']
  }
});

/** Invoice fields: key, label, default value cell, default label cell (cleared when the field is hidden). */
const TEMPLATE_ALIASES = {
  "Invoice_number": "invoiceNumber",
  "Invoice_date": "invoiceDate",
  "Customer_name": "customerName",
  "Address": "address",
  "State_and_PIN": "stateAndPin",
  "Mobile_number": "mobile",
  "Serial_number": "serialNumber",
  "UCC": "plateNumber",
  "Item_number": "itemNumber",
  "Goods": "machine",
  "HSN_SAC": "hsn",
  "Quantity": "quantity",
  "Rate": "rate",
  "Amount": "amount",
  "Account_holder": "accountHolder",
  "Bank_and_branch": "bankAndBranch",
  "Account_number": "accountNumber",
  "IFSC": "ifsc",
  "Subtotal": "subtotal",
  "CGST_rate": "cgstRate",
  "CGST_amount": "cgstAmount",
  "SGST_rate": "sgstRate",
  "SGST_amount": "sgstAmount",
  "Total": "totalBill",
  "Amount_in_words": "amountInWords"
};
const INVOICE_FIELDS = [
  { key: 'invoiceNumber', label: 'Invoice No.',     cell: 'F4',  labelCell: 'E4'  },
  { key: 'invoiceDate',   label: 'Invoice Date',    cell: 'F5',  labelCell: 'E5'  },
  { key: 'customerId',    label: 'Customer ID',     cell: 'F6',  labelCell: 'E6'  },
  { key: 'customerName',  label: 'Customer Name',   cell: 'B8',  labelCell: 'A8'  },
  { key: 'address',       label: 'Address',         cell: 'B9',  labelCell: 'A9'  },
  { key: 'pinCode',       label: 'PIN Code',        cell: 'B10', labelCell: 'A10' },
  { key: 'mobile',        label: 'Mobile No.',      cell: 'B11', labelCell: 'A11' },
  { key: 'machine',       label: 'Machine',         cell: 'B14', labelCell: 'B13' },
  { key: 'plateNumber',   label: 'Plate No.',       cell: 'C14', labelCell: 'C13' },
  { key: 'serialNumber',  label: 'S/N No.',         cell: 'D14', labelCell: 'D13' },
  { key: 'stateAndPin', label: 'State and PIN' },
  { key: 'itemNumber', label: 'Item no.' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'hsn', label: 'HSN / SAC' },
  { key: 'rate', label: 'Unit rate' },
  { key: 'amount', label: 'Amount' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'cgstRate', label: 'CGST rate' },
  { key: 'cgstAmount', label: 'CGST amount' },
  { key: 'sgstRate', label: 'SGST rate' },
  { key: 'sgstAmount', label: 'SGST amount' },
  { key: 'accountHolder', label: 'Account holder' },
  { key: 'bankAndBranch', label: 'Bank and branch' },
  { key: 'accountNumber', label: 'Account no.' },
  { key: 'ifsc', label: 'IFSC' },
  { key: 'totalBill',     label: 'Total Bill',      cell: 'F14', labelCell: 'F13' },
  { key: 'totalPaid',     label: 'Total Paid',      cell: 'F16', labelCell: 'E16' },
  { key: 'balanceDue',    label: 'Balance Due',     cell: 'F17', labelCell: 'E17' },
  { key: 'amountInWords', label: 'Amount in Words', cell: 'B19', labelCell: 'A19' }
];

const NORMAL_FIELDS=INVOICE_FIELDS.filter(f=>!['serialNumber','plateNumber','customerId','totalPaid','balanceDue'].includes(f.key));
const GSTIN_FIELD={key:'customerGstin',label:'Customer GSTIN'};
NORMAL_FIELDS.splice(NORMAL_FIELDS.findIndex(f=>f.key==='address')+1,0,GSTIN_FIELD);
const {invoiceMobile,displaySerial,resolveItem,invoiceKey}=require('../public/billing');
function getInvoiceFieldConfig_(normal=false) {
  let saved = {}, old = {};
  try { saved = JSON.parse(getSetting_(normal?'NormalFieldConfig':'InvoiceFieldConfig') || '{}'); } catch (e) {}
  try { old = JSON.parse(getSetting_('InvoiceCellMap') || '{}'); } catch (e) {}
  const cfg = {};
  INVOICE_FIELDS.forEach(function(f) {
    const x = saved[f.key] || {};
    cfg[f.key] = {
      show: (!normal||NORMAL_FIELDS.includes(f)) && x.show!==false,
      required:x.show!==false&&(!normal||NORMAL_FIELDS.includes(f))&&(x.required??(normal||f.key!=='mobile'))===true,
      cell: clean_(x.cell || old[f.key] || f.cell || '').toUpperCase(),
      labelCell: clean_(x.labelCell === undefined ? f.labelCell : x.labelCell).toUpperCase()
    };
  });
  if(normal){
    const x=saved.customerGstin||{};
    cfg.customerGstin={show:x.show!==false,required:x.show!==false&&x.required===true};
  }
  return cfg;
}



/** Run once from Apps Script editor to initialize all tabs, template sheet & default settings. */
function setupDatabase() {
  const db = getDb_();
  Object.keys(APP.SHEETS).forEach(name => ensureSheet_(db, name, APP.SHEETS[name]));
  seedSetting_('BusinessName', 'Patel Agro Implements');
  seedSetting_('BusinessSubtitle', 'Agricultural Machinery Sales & Service');
  seedSetting_('BusinessAddress', 'Gujarat, India');
  seedSetting_('BusinessPhone', '');
  seedSetting_('BusinessGstin', '');
  seedSetting_('DefaultTotalBill', '149000');
  seedSetting_('LockTotalBill', 'Yes');
  seedSetting_('InvoicePrefix', '');
  seedSetting_('InvoiceStartNumber', '470');
  seedSetting_('PlatePrefix', 'GJ/8552/193');
  seedSetting_('PlateYear', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy'));
  seedSetting_('PlateDigits', '3');
  seedSetting_('UPIAccounts', 'Manoj Sharma\nPrimary Business UPI');
  seedSetting_('Machines', 'Potato Digger SA-53\nPotato Planter\nRotavator');
  seedSetting_('InvoiceTemplateSpreadsheetId', '');
  seedSetting_('InvoiceTemplateSheetName', 'InvoiceTemplate');
  seedSetting_('InvoiceCellMap', JSON.stringify({
    invoiceNumber: 'F4',
    invoiceDate: 'F5',
    customerId: 'F6',
    customerName: 'B8',
    address: 'B9',
    pinCode: 'B10',
    mobile: 'B11',
    machine: 'B14',
    plateNumber: 'C14',
    serialNumber: 'D14',
    totalBill: 'F14',
    totalPaid: 'F16',
    balanceDue: 'F17',
    amountInWords: 'B19'
  }));
  return { ok: true, message: 'Database sheets and InvoiceTemplate are ready.' };
}



function getBootstrap() {
  ensureDatabaseReady_();
  const orders = listOrders_();
  const today = dateKey_(new Date());
  const nextPlate = suggestPlateNumber();
  return {
    numberIndex:getNumberIndex(),
    summary: {
      totalOrders: orders.length,
      pending: orders.filter(x => x.status !== 'Delivered').length,
      delivered: orders.filter(x => x.status === 'Delivered').length,
      dueToday: orders.filter(x => x.expectedDeliveryDate === today && x.status !== 'Delivered').length,
      totalCollected: round2_(orders.reduce((n, x) => n + x.totalPaid, 0)),
      outstanding: round2_(orders.reduce((n, x) => n + Math.max(0, x.balanceDue), 0))
    },
    orders,
    nextCustomerId: nextCustomerId_(),
    freePlates:sheetRows_('PlateNumbers').filter(x=>x.OrderId.startsWith('FREE-')&&x.Status==='Assigned').map(x=>({...x,PlateNumber:displayPlate_(x.PlateNumber)})),
    suggestions: {
      plateNumber: nextPlate,
      serialNumber: suggestSerialNumber('', nextPlate),
      invoiceNumber: suggestInvoiceNumber('')
    },
    settings: getSettingsPayload_()
  };
}

function getSettingsPayload_() {
  let cellMap = {};
  try { cellMap = JSON.parse(getSetting_('InvoiceCellMap') || '{}'); } catch (e) {}
  return {
    businessName: getSetting_('BusinessName'),
    businessSubtitle: getSetting_('BusinessSubtitle'),
    businessAddress: getSetting_('BusinessAddress'),
    businessPhone: getSetting_('BusinessPhone'),
    businessGstin: getSetting_('BusinessGstin'),
    defaultTotalBill: money_(getSetting_('DefaultTotalBill') || 149000),
    lockTotalBill: (getSetting_('LockTotalBill') || 'Yes') === 'Yes',
    machines: settingList_('Machines'),
    upiAccounts: settingList_('UPIAccounts'),
    invoicePrefix: getSetting_('InvoicePrefix'),
    invoiceStartNumber: Number(getSetting_('InvoiceStartNumber') || 470),
    plateOptions:plateOptions_(),
    requiredCustomerFields:requiredFields_(),
    platePrefix:plates.prefix(getSetting_('PlatePrefix')||'GJ/8552/193'),
    plateYear: getSetting_('PlateYear') || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy'),
    plateDigits: 4,
    invoiceTemplateSpreadsheetId: getSetting_('InvoiceTemplateSpreadsheetId'),
    invoiceTemplateSheetName: getSetting_('InvoiceTemplateSheetName') || 'InvoiceTemplate',
    invoiceCellMap: cellMap,
    invoiceFields: INVOICE_FIELDS,
    normalFields: NORMAL_FIELDS,
    normalConfig: getInvoiceFieldConfig_(true),
    templateAliases: TEMPLATE_ALIASES,
    cgst: Number(getSetting_('CGST')||2.5),
    sgst: Number(getSetting_('SGST')||2.5),
    hsn: getSetting_('HSN')||'N/A',
    invoiceFieldConfig: getInvoiceFieldConfig_(),
    raw: sheetRows_('Settings').reduce((m, r) => { m[r.Key] = r.Value; return m; }, {})
  };
}

function importOrders(rows) {
  if(!Array.isArray(rows)||!rows.length||rows.length>100) throw new Error('Import 1–100 orders at a time.');
  const settings=getSettingsPayload_();
  const seen=new Set(listOrders_().map(o=>JSON.stringify([o.mobile,o.machine,o.dateOfVisit,o.expectedDeliveryDate])));
  rows.forEach((row,i)=>{
    try {
      const p={};
      for(const k of ['customerName','machine','mobile','pinCode','address','dateOfVisit','expectedDeliveryDate','voucher','reference','remarks','totalBill']) p[k]=clean_(row[k]);
      if(!/^\d{10}$/.test(p.mobile)||!/^\d{6}$/.test(p.pinCode)) throw new Error('Check mobile and PIN.');
      if(p.voucher && !/^(Yes|No)$/.test(p.voucher)) throw new Error('Voucher must be Yes or No.');
      if(p.totalBill && (!/^\d{1,10}(\.\d{1,2})?$/.test(p.totalBill) || (settings.lockTotalBill && +p.totalBill!==settings.defaultTotalBill))) throw new Error('Check total bill and bill lock.');
      const key=JSON.stringify([p.mobile,p.machine,p.dateOfVisit,p.expectedDeliveryDate]);
      if(seen.has(key)) throw new Error('Duplicate booking for this mobile, machine and dates.');
      seen.add(key);
      saveBooking(p);
    } catch(e) {throw new Error('CSV row '+(i+2)+' · '+e.message);}
  });
  return rows.length;
}

async function saveSettings(payload, assets={}) {
  for(const key of ['InvoiceFieldConfig','NormalFieldConfig']){
    if(!(key in payload))continue;
    const fields=JSON.parse(payload[key]);
    for(const setting of Object.values(fields))if(setting.show===false)setting.required=false;
    payload[key]=JSON.stringify(fields);
  }
  if('InvoiceMode' in payload&&!['increment','custom'].includes(payload.InvoiceMode))throw Error('Invalid invoice numbering mode.');
  if('InvoiceStartNumber' in payload&&!/^[1-9]\d{0,11}$/.test(payload.InvoiceStartNumber))throw Error('Enter a positive invoice starting number.');
  if('NormalDefaults' in payload){
    const defaults=JSON.parse(payload.NormalDefaults);
    require('../public/billing')([{...defaults,name:defaults.name||'Item',rate:defaults.rate||1}]);
  }
  for(const key of ['NormalTemplatePDF','NormalDefaultPDF']){
    if(!assets[key])continue;
    if(key==='NormalDefaultPDF'&&getSetting_(key))throw new Error('Default template already installed.');
    const {PDFDocument,PDFTextField}=require('pdf-lib');
    const doc=await PDFDocument.load(Buffer.from(assets[key],'base64'));
    const allowed=new Set(['businessName','businessAddress','logo',...NORMAL_FIELDS.map(f=>f.key)]);
    const fields=doc.getForm().getFields();
    if(!fields.length || fields.some(f=>!(f instanceof PDFTextField)||!allowed.has(TEMPLATE_ALIASES[f.getName()]||f.getName())))
      throw new Error('Use the normal bill template without UCC or serial number fields.');
  }
  if(Object.hasOwn(payload,'RequiredCustomerFields')){
    const fields=JSON.parse(payload.RequiredCustomerFields);
    if(!Array.isArray(fields)||fields.some(x=>!customerKeys.includes(x)))throw new Error('Invalid required fields.');
    payload.RequiredCustomerFields=JSON.stringify([...new Set(fields)]);
  }
  if(Object.hasOwn(payload,'PlateMode')&&!['increment','list','custom'].includes(payload.PlateMode))throw new Error('Select one allocation mode.');
  if(Object.hasOwn(payload,'PlatePrefix'))payload.PlatePrefix=plates.prefix(payload.PlatePrefix);
  if(Object.hasOwn(payload,'PlateYear')&&!/^\d{4}$/.test(payload.PlateYear))throw new Error('Enter a four-digit plate year.');
  if(Object.hasOwn(payload,'PlateStart'))payload.PlateStart=String(plates.number(payload.PlateStart));
  if(Object.hasOwn(payload,'PlateList')){
    const base=plates.series(payload.PlatePrefix||getSetting_('PlatePrefix')||'GJ/8552/193',payload.PlateYear||getSetting_('PlateYear')||dateKey_(new Date()).slice(0,4));
    payload.PlateList=plates.parseList(payload.PlateList,base).map(x=>Number(x.slice(-6))).join('\n');
  }
  for(const k of ['CGST','SGST']){
    if(Object.hasOwn(payload,k) && (!/^\d{1,3}(\.\d{1,2})?$/.test(clean_(payload[k])) || Number(payload[k])>100))
      throw new Error(k+' must be 0–100 with up to two decimal places.');
  }
  if(Object.hasOwn(payload,'DefaultTotalBill') && !/^\d{1,10}(\.\d{1,2})?$/.test(clean_(payload.DefaultTotalBill))) throw new Error('Check the base amount.');
  if(clean_(payload.HSN).length>20) throw new Error('HSN / SAC is too long.');
  for(const [key,mime,signature,max] of [...['TemplatePDF','NormalTemplatePDF','NormalDefaultPDF'].map(k=>[k,'application/pdf','255044462d',2097152]),['LogoPNG','image/png','89504e470d0a1a0a',150000]]) {
    if(!Object.hasOwn(assets,key)) continue;
    const prev=getSetting_(key);
    if(prev.startsWith('ASSET_')) store().ops.push({op:'raw',sql:'delete from "Files" where "id"=$1',params:[prev]});
    let id='';
    if(assets[key]){
      const bytes=Buffer.from(assets[key],'base64');
      if(bytes.length>max || !bytes.subarray(0,signature.length/2).equals(Buffer.from(signature,'hex'))) throw new Error('Invalid or oversized '+key);
      id='ASSET_'+crypto.randomUUID();
      store().ops.push({op:'raw',sql:'insert into "Files"("id","mime","name","data") values($1,$2,$3,$4)',params:[id,mime,key+(key==='LogoPNG'?'.png':'.pdf'),bytes]});
    }
    setSetting_(key,id);
  }
  return withLock_(function() {
    Object.keys(payload || {}).filter(k=>['InvoiceMode','HeaderName','NormalDefaults','BusinessName','BusinessAddress','CGST','SGST','HSN','AccountHolder','BankAndBranch','AccountNumber','IFSC','DefaultTotalBill','LockTotalBill','InvoiceStartNumber','PlatePrefix','PlateYear','PlateMode','PlateStart','PlateList','RequiredCustomerFields','Machines','UPIAccounts','InvoiceFieldConfig','NormalFieldConfig','StrictDelivery'].includes(k)).forEach(k => setSetting_(k, clean_(payload[k])));
    return getSettingsPayload_();
  });
}

function paymentSlots(order,rows){
  for(const [type,date] of [['Advance',order.DateOfVisit],['Delivery payment',order.DeliveryDate]]){
    if(type==='Delivery payment'&&order.Status!=='Delivered')continue;
    if(!rows.some(p=>p.PaymentType===type))rows.push({OrderId:order.OrderId,PaymentId:'empty-'+order.OrderId+'-'+type.split(' ')[0],PaymentType:type,TotalAmount:'0',PaymentDate:date,placeholder:true,lines:[]});
  }
  return rows;
}
function getOrderDetail(orderId, withAudit) {
  const order = requireOrder_(orderId);
  const customer = requireCustomer_(order.CustomerId);
  const payments = recordsFor_('Payments', 'OrderId', orderId)
    .sort((a, b) => String(b.PaymentDate).localeCompare(String(a.PaymentDate)));
  const linesByPayment = groupBy_(sheetRows_('PaymentLines'), 'PaymentId');
  payments.forEach(p => { p.lines = linesByPayment[p.PaymentId] || []; });
  const documents = recordsFor_('Documents', 'OrderId', orderId)
    .sort((a, b) => String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
  const invoice = recordsFor_('Invoices', 'OrderId', orderId)[0] || null;
  const totals = totalsForOrder_(orderId, payments, order);
  return {
    order: serializeOrder_(order, customer, totals, documents.length, invoice),
    customer,
    payments:paymentSlots(order,payments),
    handover:recordsFor_('Handovers','OrderId',orderId)[0]?.Value==='Yes',
    documents,
    invoice,
    audit: withAudit ? getOrderAudit(orderId) : null,   // History is loaded on demand (AuditLog is the biggest tab)
    totals
  };
}

// Snapshot the saved fields, including values omitted or overridden by the form.
function bookingSnapshot(id){
  const order=requireOrder_(id);
  return {...order,...requireCustomer_(order.CustomerId)};
}
function paymentSnapshot(id){
  return {...requireRecord_('Payments','PaymentId',id),lines:recordsFor_('PaymentLines','PaymentId',id)};
}
function deliverySnapshot(order){
  const id=order.OrderId;
  const payment=recordsFor_('Payments','OrderId',id).find(p=>p.PaymentType==='Delivery payment');
  return {...order,handover:recordsFor_('Handovers','OrderId',id)[0]?.Value||'No',
    payment:payment?paymentSnapshot(payment.PaymentId):{TotalAmount:0,PaymentDate:'',Note:'',lines:[]}};
}
function invoiceSnapshot(inv){
  const tax=store().taxes.get(inv.OrderId);
  return {...inv,...(tax&&{Base:tax.Base,CGST:tax.CGST,SGST:tax.SGST,HSN:tax.HSN})};
}
function getOrderAudit(orderId) {
  const order = requireOrder_(orderId);
  return sheetRows_('AuditLog')
    .filter(x => x.OrderId === orderId || x.EntityId === orderId || x.EntityId === order.CustomerId)
    .sort((a, b) => String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
}

function saveBooking(payload) { return saveBooking_(payload,null); }

function saveBooking_(payload,invoice) {
  validateBooking_(payload);
  return withLock_(function() {
    const now = isoNow_();
    const isUpdate = Boolean(payload.orderId);
    const lockBill = (getSetting_('LockTotalBill') || 'Yes') === 'Yes';
    const defaultBill = money_(getSetting_('DefaultTotalBill') || 149000);
    let orderId = clean_(payload.orderId);
    if (isUpdate) {
      const before = requireOrder_(orderId);
      const linked=clean_(before.InvoiceNumber)||recordsFor_('Invoices','OrderId',orderId).length;
      if(linked&&before.Voucher==='Yes'&&clean_(payload.voucher)!=='Yes'){
        throw Error('This customer has a linked invoice. Delete the invoice before changing Voucher Applied to No.');
      }
      const customer = requireCustomer_(before.CustomerId);
      updateByKey_('Customers', 'CustomerId', customer.CustomerId, {
        Name: clean_(payload.customerName),
        Reference: clean_(payload.reference),
        Mobile: clean_(payload.mobile),
        PinCode: clean_(payload.pinCode),
        Address: clean_(payload.address),
        UpdatedAt: now,
        Edited: 'Yes',
        EditedAt: now
      });
      const billVal = (before.InvoiceNumber || lockBill || payload.totalBill === '' || payload.totalBill == null) ? before.TotalBill : money_(payload.totalBill);
      updateByKey_('Orders', 'OrderId', orderId, {
        Machine: clean_(payload.machine),
        DateOfVisit: clean_(payload.dateOfVisit),
        ExpectedDeliveryDate: clean_(payload.expectedDeliveryDate),
        Voucher: clean_(payload.voucher) === 'Yes' ? 'Yes' : 'No',
        TotalBill: billVal,
        Remarks: clean_(payload.remarks),
        UpdatedAt: now,
        Edited: 'Yes',
        EditedAt: now
      });
      audit_('Order', orderId, orderId, 'Edited customer & booking details', {...before,...customer}, bookingSnapshot(orderId));
    } else {
      const custId = clean_(payload.customerId) || nextCustomerId_();
      if (sheetRows_('Customers').some(c => clean_(c.CustomerId).toUpperCase() === custId.toUpperCase())) {
        throw new Error('Customer ID "' + custId + '" already exists.');
      }
      const billVal = invoice ? store().taxes.get(invoice.OrderId).Base : lockBill ? defaultBill : (payload.totalBill !== '' && payload.totalBill != null ? money_(payload.totalBill) : defaultBill);
      appendObject_('Customers', {
        CustomerId: custId,
        Name: clean_(payload.customerName),
        Reference: clean_(payload.reference),
        Mobile: clean_(payload.mobile),
        PinCode: clean_(payload.pinCode),
        Address: clean_(payload.address),
        CreatedAt: now, UpdatedAt: now, Edited: 'No', EditedAt: ''
      });
      orderId = invoice?.OrderId || nextId_('ORD');
      if(invoice){
        for(const name of ['Invoices','PlateNumbers','SerialNumbers']){
          if(recordsFor_(name,'OrderId',orderId).length)updateByKey_(name,'OrderId',orderId,{CustomerId:custId,CustomerName:payload.customerName});
        }
        updateByKey_('InvoiceBuyers','OrderId',orderId,{OrderId:invoice.InvoiceId});
      }
      appendObject_('Orders', {
        OrderId: orderId,
        CustomerId: custId,
        Machine: clean_(payload.machine),
        DateOfVisit: clean_(payload.dateOfVisit),
        ExpectedDeliveryDate: clean_(payload.expectedDeliveryDate),
        Voucher: clean_(payload.voucher) === 'Yes' ? 'Yes' : 'No',
        TotalBill: billVal,
        Status: 'Booked',
        DeliveryDate: '', SerialNumber: invoice?.SerialNumber||'', PlateNumber: invoice?.PlateNumber||'', InvoiceNumber: invoice?.InvoiceNumber||'',
        Remarks: clean_(payload.remarks), DeliveryRemarks: '',
        CreatedAt: now, UpdatedAt: now, Edited: 'No', EditedAt: '', DeliveryEdited: 'No', DeliveryEditedAt: ''
      });
      audit_('Order', orderId, orderId, 'Created booking', null, bookingSnapshot(orderId));

      const advLines = (payload.advanceLines || []).filter(x => money_(x.amount) > 0);
      if (advLines.length || payload.advanceNote || (payload.advanceDate && payload.advanceDate!==payload.dateOfVisit)) {
        savePaymentUnlocked_({
          orderId,
          paymentType: 'Advance',
          paymentDate: clean_(payload.advanceDate) || dateKey_(new Date()),
          note: clean_(payload.advanceNote)
        }, advLines);
      }
    }
    return getOrderDetail(orderId);
  });
}

function savePayment(payload) {
  if (!payload || !payload.orderId) throw new Error('Order ID is required.');
  const lines = (payload.lines || []).filter(x => money_(x.amount) > 0);
  const order=requireOrder_(payload.orderId);
  const type=clean_(payload.paymentType);
  if(['Advance','Delivery payment'].includes(type)){
    if(type==='Delivery payment'&&order.Status!=='Delivered')throw Error('Record delivery first.');
    if(recordsFor_('Payments','OrderId',order.OrderId).some(x=>x.PaymentType===type))throw Error('Payment already exists. Refresh before editing.');
  }else if(!lines.length)throw Error('Enter at least one payment amount.');
  return withLock_(function() {
    return savePaymentUnlocked_(payload, lines);
  });
}

function updatePayment(payload) {
  if (!payload || !payload.paymentId) throw new Error('Payment ID is required.');
  return withLock_(function() {
    const before = paymentSnapshot(payload.paymentId);
    const lines = (payload.lines || []).filter(x => money_(x.amount) > 0);
    if(!lines.length&&!['Advance','Delivery payment'].includes(before.PaymentType)) throw new Error('Enter at least one payment amount.');
    lines.forEach(validatePaymentLine_);
    const now = isoNow_();
    updateByKey_('Payments', 'PaymentId', payload.paymentId, {
      PaymentType: before.PaymentType,
      PaymentDate: clean_(payload.paymentDate) || before.PaymentDate,
      TotalAmount: round2_(lines.reduce((s, l) => s + money_(l.amount), 0)),
      Note: clean_(payload.note),
      UpdatedAt: now,
      Edited: 'Yes',
      EditedAt: now
    });
    deleteByKey_('PaymentLines', 'PaymentId', payload.paymentId);
    lines.forEach(line => appendObject_('PaymentLines', {
      PaymentLineId: nextId_('PLN'),
      PaymentId: payload.paymentId,
      Mode: clean_(line.mode),
      Amount: money_(line.amount),
      UpiAccount: clean_(line.upiAccount),
      ChequeNumber: clean_(line.chequeNumber),
      BankName: clean_(line.bankName)
    }));
    audit_('Payment', payload.paymentId, before.OrderId, 'Edited payment', before, paymentSnapshot(payload.paymentId));
    return getOrderDetail(before.OrderId);
  });
}

function saveDelivery(payload) {
  if (!payload || !payload.orderId) throw new Error('Order ID is required.');
  return withLock_(function() {
    const before = requireOrder_(payload.orderId);
    const customer = requireCustomer_(before.CustomerId);
    const previousDelivery=deliverySnapshot(before);
    const voucher=payload.handover===true;
    if(voucher&&before.Voucher!=='Yes'&&!before.InvoiceNumber)throw Error('Change Voucher Applied to Yes before handing over a subsidy invoice.');
    deleteByKey_('Handovers','OrderId',before.OrderId);
    appendObject_('Handovers',{OrderId:before.OrderId,Value:voucher?'Yes':'No'});
    const isEdit = before.Status === 'Delivered' || Boolean(payload.isEdit);
    const issued = recordsFor_('Invoices', 'OrderId', before.OrderId)[0];
    const cfg=getInvoiceFieldConfig_();
    if(voucher&&!issued&&!before.InvoiceNumber){
      validateLinked(before,customer,cfg);
      payload=invoiceInput(payload,false,cfg);
    }
    const invNo = clean_(issued?.InvoiceNumber || before.InvoiceNumber || (voucher?payload.invoiceNumber:''));
    const locked=!!(issued||before.InvoiceNumber);
    if(!locked&&!voucher&&(invNo||clean_(payload.plateNumber)||clean_(payload.serialNumber)))
      throw new Error('Change Voucher Applied to Yes in Edit Booking before issuing an invoice.');
    const plate=locked?clean_(issued?.PlateNumber||before.PlateNumber):before.PlateNumber||(voucher?invoicePlate(cfg,payload.plateNumber):'');
    const serial=locked?clean_(issued?.SerialNumber||before.SerialNumber):before.SerialNumber||(voucher?invoiceSerial(cfg,payload.serialNumber,plate):'');
    if(!locked&&before.PlateNumber&&voucher)checkReservedPlate(before,payload);
    if(locked){
      const changed=(value,saved)=>clean_(value)&&clean_(value)!==saved;
      if(changed(payload.invoiceNumber,invNo)||changed(plateKey_(payload.plateNumber),plateKey_(plate))||changed(displaySerial(payload.serialNumber),displaySerial(serial)))
        throw new Error('Invoice already issued. Refresh to use the assigned numbers.');
    }

    if (voucher && !locked && ((cfg.plateNumber.required&&!plate)||(cfg.serialNumber.required&&!serial)||!invNo)) {
      throw new Error('Invoice handover requires Plate No., S/N No., and Bill / Invoice No.');
    }
    syncPlateNumber_(plate, before.OrderId, customer.CustomerId, customer.Name, 'Delivery');
    syncSerialNumber_(serial, before.OrderId, customer.CustomerId, customer.Name, 'Delivery');
    ensureUniqueInvoiceNumber_(invNo, before.OrderId);

    const now = isoNow_();
    updateByKey_('Orders', 'OrderId', before.OrderId, {
      Status: 'Delivered',
      DeliveryDate: clean_(payload.deliveryDate) || dateKey_(new Date()),
      PlateNumber: plate,
      SerialNumber: serial,
      InvoiceNumber: invNo,
      DeliveryRemarks: clean_(payload.deliveryRemarks || payload.remarks),
      UpdatedAt: now,
      DeliveryEdited: isEdit ? 'Yes' : before.DeliveryEdited,
      DeliveryEditedAt: isEdit ? now : before.DeliveryEditedAt
    });

    if (invNo && !issued) {
      const date = clean_(before.InvoiceNumber && before.DeliveryDate) || clean_(payload.deliveryDate) || dateKey_(new Date());
      recordInvoice_(before.OrderId, customer, invNo, date, plate, serial, before.TotalBill, 'Delivery');
    }
    if(payload.payment){
      const p=payload.payment;
      const old=recordsFor_('Payments','OrderId',before.OrderId).find(x=>x.PaymentType==='Delivery payment');
      if((old?.PaymentId||'')!==(p.paymentId||'')||old?.UpdatedAt!==p.updatedAt)throw Error('Delivery payment changed. Reopen delivery.');
      const paymentDate=clean_(payload.paymentDate)||clean_(payload.deliveryDate)||dateKey_(new Date());
      const data={orderId:before.OrderId,paymentType:'Delivery payment',paymentDate,note:payload.paymentNote||'',lines:p.lines};
      if(old){
        if(p.changed||paymentDate!==old.PaymentDate||data.note!==old.Note)updatePayment({...data,paymentId:old.PaymentId});
      }else if(p.lines.length||data.note||paymentDate!==payload.deliveryDate)savePayment(data);
    }
    audit_('Order', before.OrderId, before.OrderId, isEdit ? 'Edited delivery details' : 'Recorded delivery', previousDelivery, deliverySnapshot(requireOrder_(before.OrderId)));
    return getOrderDetail(before.OrderId);
  });
}

function archiveOrder(orderId) {
  return withLock_(function() {
    const before = requireOrder_(orderId);
    const now = isoNow_();
    updateByKey_('Orders', 'OrderId', orderId, { Status: 'Archived', UpdatedAt: now, Edited: 'Yes', EditedAt: now });
    releaseOrderNumbers_(orderId);
    audit_('Order', orderId, orderId, 'Archived / deleted order', before, null);
    return { ok: true };
  });
}

// The order list hides archived bookings. Include them when reviewing a deletion.
function getCustomerRecords() {
  const customers = sheetRows_('Customers');
  const orders = sheetRows_('Orders');
  const byCustomer = new Map(customers.map(c => [c.CustomerId, { customer: c, orders: [], payments: [], documents: [], invoices: [] }]));
  const byOrder = new Map();
  for (const order of orders) {
    const record = byCustomer.get(order.CustomerId);
    if (!record) continue;
    record.orders.push(order);
    byOrder.set(order.OrderId, record);
  }
  for (const table of ['Payments', 'Documents', 'Invoices']) {
    for (const row of sheetRows_(table)) byOrder.get(row.OrderId)?.[table.toLowerCase()].push(row);
  }
  return Array.from(byCustomer.values(), record => {
    const {customer, orders, payments, documents, invoices} = record;
    const billed = new Set(invoices.map(i => i.OrderId));
    for (const order of orders) if (clean_(order.InvoiceNumber)) billed.add(order.OrderId);
    return {
      customerId: customer.CustomerId, customerName: customer.Name,
      orderIds: orders.map(o => o.OrderId), archived: orders.filter(o => o.Status === 'Archived').length,
      payments: payments.length, documents: documents.length, invoices: billed.size,
      revision: crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex')
    };
  });
}

function deleteCustomer(customerId, revision) {
  return withLock_(function() {
    requireCustomer_(customerId);
    // Check while the write lock is held. A deleted customer's ID may be reused.
    const current = getCustomerRecords().find(c => c.customerId === customerId);
    if (!revision || current.revision !== revision) throw new Error('Records changed. Refresh and review this customer again.');
    const orders = recordsFor_('Orders', 'CustomerId', customerId);
    orders.forEach(order => {
      const orderId = order.OrderId;
      const payments = recordsFor_('Payments', 'OrderId', orderId);
      payments.forEach(payment => deleteByKey_('PaymentLines', 'PaymentId', payment.PaymentId));
      payments.forEach(payment => deleteByKey_('Payments', 'PaymentId', payment.PaymentId));
      const docs = recordsFor_('Documents', 'OrderId', orderId);
      docs.forEach(doc => {
        store().ops.push({ op: 'raw', sql: 'delete from \"Files\" where \"id\"=$1', params: [doc.FileId] });
        deleteByKey_('Documents', 'DocumentId', doc.DocumentId);
      });
      recordsFor_('Invoices', 'OrderId', orderId).forEach(x => {
        deleteByKey_('InvoiceBuyers','OrderId',x.InvoiceId);
        deleteByKey_('Invoices','InvoiceId',x.InvoiceId);
      });
      deleteByKey_('Handovers','OrderId',orderId);
      deleteByKey_('InvoiceTaxes','OrderId',orderId);
      releaseOrderNumbers_(orderId);
      deleteByKey_('Orders', 'OrderId', orderId);
    });
    sheetRows_('AuditLog').filter(x => x.EntityId === customerId || orders.some(o => x.OrderId === o.OrderId || x.EntityId === o.OrderId)).forEach(x => deleteByKey_('AuditLog', 'AuditId', x.AuditId));
    deleteByKey_('Customers', 'CustomerId', customerId);
    if (!sheetRows_('Customers').length && !sheetRows_('InvoiceBuyers').length && !sheetRows_('PlateNumbers').length) {
      for (const key of ['SerialExportedNumbers', 'PlateExportedNumbers']) {
        if (getSetting_(key)) setSetting_(key, '[]');
      }
    }
    return { ok: true, deletedOrders: orders.length };
  });
}


const customerKeys=['customerName','mobile','pinCode','address','reference','dateOfVisit','expectedDeliveryDate'];
function requiredFields_(){
  const raw=getSetting_('RequiredCustomerFields');
  return raw?JSON.parse(raw):customerKeys.slice(0,4);
}
function plateBase_(){
  return plates.series(getSetting_('PlatePrefix')||'GJ/8552/193',getSetting_('PlateYear')||dateKey_(new Date()).slice(0,4));
}
function plateConfig_(){
  const base=plateBase_();
  const mode=getSetting_('PlateMode')||'increment';
  if(!['increment','list','custom'].includes(mode))throw new Error('Select one plate allocation mode.');
  const start=plates.number(getSetting_('PlateStart')||1);
  const list=plates.parseList(getSetting_('PlateList'),base);
  if(mode==='list'&&!list.length)throw new Error('Enter at least one plate number in the list.');
  return {base,mode,start,list};
}
function plateKey_(value){
  if(!value)return '';
  return plates.existing(value,store().base??=plateBase_());
}
function displayPlate_(value){
  return plates.short(plateKey_(value));
}
function usedPlates_(base){
  const used=new Set();
  for(const name of ['PlateNumbers','Orders','Invoices']){
    for(const row of store().t[name]){
      if(row.PlateNumber && (name!=='PlateNumbers'||row.Status==='Assigned'))
        used.add(plates.existing(row.PlateNumber,base));
    }
  }
  return used;
}
function plateOptions_(){
  const config=plateConfig_(),used=usedPlates_(config.base);
  return {mode:config.mode,base:config.base,start:config.start,list:config.list.map(x=>Number(x.slice(-6))),
    taken:[...used].filter(x=>x.startsWith(config.base)).map(x=>Number(x.slice(-6)))};
}
function suggestPlateNumber(orderId){
  if(orderId){
    const ord=requireOrder_(orderId);
    if(ord.PlateNumber)return displayPlate_(ord.PlateNumber);
  }
  const config=plateConfig_();
  return plates.short(plates.next(config,usedPlates_(config.base)));
}
function allocatePlate_(value){
  const config=plateConfig_();
  return plates.allocate(config,usedPlates_(config.base),value);
}
function deriveSerialFromPlate_(plate){
  const n=clean_(plate).split('/').pop();
  return /^\d+$/.test(n)?displaySerial(n):'';
}

function suggestSerialNumber(orderId, plateNumber) {
  if (orderId) {
    const ord = requireOrder_(orderId);
    if (clean_(ord.SerialNumber)) return displaySerial(ord.SerialNumber);
  }
  const used = {};
  sheetRows_('SerialNumbers').filter(x => x.Status === 'Assigned').forEach(x => {
    used[displaySerial(x.SerialNumber).toUpperCase()] = true;
  });
  if (plateNumber) {
    const d = deriveSerialFromPlate_(plateNumber);
    if (d && !used[d.toUpperCase()]) return d;
  }
  let n = 1;
  while (used[displaySerial(n)]) n++;
  return displaySerial(n);
}

function invoiceKeys(){
  const used=new Set();
  for(const table of ['Invoices','Orders']){
    for(const row of store().t[table]){
      if(table==='Orders'&&row.Status==='Archived')continue;
      const key=invoiceKey(row.InvoiceNumber);
      if(key)used.add(key);
    }
  }
  return used;
}
function getNumberIndex(){
  return {invoices:[...invoiceKeys()],plates:[...usedPlates_(plateBase_())]};
}
function deleteInvoice(id,expected,number,customerId){
  const o=recordsFor_('Orders','OrderId',id)[0],inv=recordsFor_('Invoices','OrderId',id)[0];
  if(!o&&(!inv||inv.CustomerId))throw Error('Invoice record missing. Refresh first.');
  if(customerId!==undefined&&(o?.CustomerId||'')!==customerId)throw Error('This invoice link changed. Refresh first.');
  if(!number||number!==(inv?.InvoiceNumber||o?.InvoiceNumber)||(inv?.InvoiceId||'')!==expected)throw Error('Invoice changed. Refresh first.');
  const deleted=inv?invoiceSnapshot(inv):o;
  if(inv?.FileId){
    for(const doc of recordsFor_('Documents','OrderId',id)){
      if(doc.FileId===inv.FileId&&doc.Category==='Invoice'){
        deleteByKey_('Documents','DocumentId',doc.DocumentId);
        store().ops.push({op:'raw',sql:'delete from "Files" where "id"=$1',params:[doc.FileId]});
      }
    }
  }
  if(inv){
    deleteByKey_('InvoiceBuyers','OrderId',inv.InvoiceId);
    deleteByKey_('Invoices','InvoiceId',inv.InvoiceId);
  }
  deleteByKey_('InvoiceTaxes','OrderId',id);
  store().taxes.delete(id);
  deleteByKey_('Handovers','OrderId',id);
  // Plate and S/N have their own lifecycle. Retain their IDs and XLS history.
  const owner=o?{OrderId:id,CustomerId:o.CustomerId,CustomerName:requireCustomer_(o.CustomerId).Name}:
    {OrderId:nextId_('FREE'),CustomerId:'',CustomerName:''};
  const retained={};
  for(const [table,key,normalize,sync] of [
    ['PlateNumbers','PlateNumber',plateKey_,syncPlateNumber_],
    ['SerialNumbers','SerialNumber',displaySerial,syncSerialNumber_]
  ]){
    const rows=recordsFor_(table,'OrderId',id);
    const row=rows[0];
    const values=[o?.[key],inv?.[key],row?.[key]].filter(Boolean);
    if(rows.length>1||(row&&row.Status!=='Assigned')||new Set(values.map(v=>normalize(v))).size>1)
      throw Error('Number records disagree. Invoice left unchanged. Check Reports first.');
    if(!values.length)continue;
    retained[key]=values[0];
    if(row)updateByKey_(table,'NumberId',row.NumberId,{...owner,Source:'Manual plate',UpdatedAt:isoNow_()});
    else sync(values[0],owner.OrderId,owner.CustomerId,owner.CustomerName,'Manual plate');
  }
  if(o)updateByKey_('Orders','OrderId',id,{InvoiceNumber:'',...retained,UpdatedAt:isoNow_()});
  else{
    deleteByKey_('InvoiceBuyers','OrderId',id);
    deleteByKey_('NormalDetails','OrderId',id);
  }
  audit_('Invoice',expected||id,id,'Deleted invoice '+number,deleted,null);
  return true;
}
function suggestInvoiceNumber(orderId,forceAuto=false) {
  if (orderId) {
    const ord = requireOrder_(orderId);
    if (clean_(ord.InvoiceNumber)) return clean_(ord.InvoiceNumber);
  }
  if(!forceAuto&&getSetting_('InvoiceMode')==='custom')return '';
  const prefix = getSetting_('InvoicePrefix');
  const startNum = Math.max(1, Number(getSetting_('InvoiceStartNumber') || 470));
  const used=invoiceKeys();
  let n = startNum;
  while (true) {
    const cand = prefix ? prefix + n : String(n);
    if (!used.has(invoiceKey(cand))) return cand;
    n++;
  }
}

// An invoice-only buyer is not a booking. Keep the same immutable ID when linking later.
function invoiceOnlyDetail_(buyer){
  const id=buyer.OrderId;
  const inv=requireRecord_('Invoices','OrderId',id);
  const snap=store().taxes.get(id);
  const details=recordsFor_('NormalDetails','OrderId',id)[0];
  const tax=details?JSON.parse(details.Json):currentTax_(snap.Base,snap);
  return {
    customer:{...buyer,CustomerId:''},
    order:{...tax,orderId:id,machine:buyer.Machine},
    totals:{totalPaid:0,balanceDue:tax.totalBill},invoice:inv
  };
}

function validateParty(cfg,p){
  for(const [k,label] of [['customerName','name'],['address','address'],['mobile','mobile number'],['pinCode','PIN code'],['machine','machine']]){
    if(cfg[k].required&&!clean_(p[k]))throw Error('Missing '+label+'. Fill in the details before issuing this invoice.');
  }
  if(cfg.mobile.show&&clean_(p.mobile)&&!invoiceMobile(p.mobile))throw Error('Enter a 10-digit mobile number.');
  if(cfg.pinCode.show&&clean_(p.pinCode)&&!/^\d{6}$/.test(clean_(p.pinCode)))throw Error('Check the PIN code.');
}
function validateBank(cfg,bank){
  for(const k of ['accountHolder','accountNumber','bankAndBranch','ifsc']){
    const value=bank?bank[k]:getSetting_(k==='ifsc'?'IFSC':k[0].toUpperCase()+k.slice(1));
    if(cfg[k].required&&!clean_(value))throw Error('Enter '+INVOICE_FIELDS.find(f=>f.key===k).label+' in bank details or uncheck the field in invoice settings.');
  }
}
function validateLinked(o,c,cfg){
  if(cfg.mobile.required&&!invoiceMobile(c.Mobile))throw Error('Edit Booking and enter a 10-digit mobile number before issuing the invoice.');
  validateParty(cfg,{customerName:c.Name,mobile:invoiceMobile(c.Mobile),pinCode:cfg.pinCode.required||/^\d{6}$/.test(c.PinCode)?c.PinCode:'',address:c.Address,machine:o.Machine||o.machine});
  validateBank(cfg);
}
function checkReservedPlate(o,p){
  if((p.plateNumber&&plateKey_(p.plateNumber)!==plateKey_(o.PlateNumber))||
     (p.serialNumber&&displaySerial(p.serialNumber)!==displaySerial(o.SerialNumber)))
    throw Error('Assigned plate or S/N differs. Check the customer profile first.');
}
function invoicePlate(cfg,value){
  if(!cfg.plateNumber.show||(!cfg.plateNumber.required&&!clean_(value)))return '';
  return allocatePlate_(value);
}
function invoiceSerial(cfg,value,plate){
  if(!cfg.serialNumber.show)return '';
  return displaySerial(value)||(cfg.serialNumber.required?suggestSerialNumber('',plate):'');
}
function invoiceInput(p,normal,cfg){
  const out={...p};
  for(const k of ['customerName','mobile','address','pinCode','machine','serialNumber','plateNumber'])if(!cfg[k].show)out[k]='';
  if(out.mobile&&invoiceMobile(out.mobile))out.mobile=invoiceMobile(out.mobile);
  if(!cfg.invoiceDate.show||(!cfg.invoiceDate.required&&!clean_(out.invoiceDate)))out.invoiceDate=dateKey_(new Date());
  if(!cfg.invoiceNumber.show||(!cfg.invoiceNumber.required&&!clean_(out.invoiceNumber)))out.invoiceNumber=suggestInvoiceNumber('',true);
  if(normal){
    const settings=getSettingsPayload_();
    out.items=(p.items||[]).map(row=>resolveItem(row,cfg,settings));
  }else if(!cfg.rate.show||(!cfg.rate.required&&!clean_(out.totalBill)))out.totalBill=getSettingsPayload_().defaultTotalBill;
  return out;
}
async function issueStandalone(p){
  const normal=p?.billType==='normal';
  const cfg=getInvoiceFieldConfig_(normal);
  p=invoiceInput(p,normal,cfg);
  const calc=normal?require('../public/billing')(p.items):null;
  if(normal){
    calc.groupTaxes=p.groupTaxes===true;
    if(!calc.groupTaxes&&calc.items.some(x=>x.cgst!==calc.cgst||x.sgst!==calc.sgst))
      throw Error('Select Different taxes? to use multiple GST rates.');
    const bank={};
    for(const k of ['accountHolder','accountNumber','bankAndBranch','ifsc'])bank[k]=clean_(p[k]??getSetting_(k==='ifsc'?'IFSC':k[0].toUpperCase()+k.slice(1)));
    validateBank(cfg,bank);
    calc.bank=bank;
    calc.customerGstin=cfg.customerGstin.show?clean_(p.customerGstin).toUpperCase():'';
    if(cfg.customerGstin.required&&!calc.customerGstin)throw Error('Enter Customer GSTIN.');
    if(calc.customerGstin&&!/^[A-Z0-9]{15}$/.test(calc.customerGstin))throw Error('Customer GSTIN must be 15 letters and digits.');
    p={...p,totalBill:calc.baseAmount,machine:calc.items.length===1?calc.items[0].name:calc.items.length+' items - see attached details'};
  }
  // The direct subsidy toggle establishes eligibility. Linked bookings use their stored voucher.
  if(!normal&&p.billType!=='subsidy'&&p.voucher!=='Yes')throw Error('Select a subsidy or normal invoice.');
  if(normal&&(p.plateNumber||p.serialNumber))throw new Error('Normal bills cannot include a plate or serial number.');
  validateParty(cfg,p);
  if(!normal)validateBank(cfg);
  if(!clean_(p.invoiceNumber)||!clean_(p.invoiceDate))throw Error('Enter the invoice number and date.');
  if(!normal&&cfg.serialNumber.required&&!clean_(p.serialNumber))throw Error('Enter serial number.');
  if(dateKey_(p.invoiceDate)!==p.invoiceDate)throw new Error('Invalid invoice date.');
  const settings=getSettingsPayload_();
  if(!normal&&(!/^\d{1,10}(\.\d{1,2})?$/.test(clean_(p.totalBill))||Number(p.totalBill)<=0))throw new Error('Enter the amount before GST.');
  const base=money_(p.totalBill);
  if(!normal&&((settings.lockTotalBill&&base!==settings.defaultTotalBill)||Number(p.cgst)!==settings.cgst||Number(p.sgst)!==settings.sgst||p.hsn!==settings.hsn))
    throw new Error('Billing settings changed. Reopen the invoice form.');
  const buyer={OrderId:nextId_('INVONLY'),Name:clean_(p.customerName),Mobile:clean_(p.mobile),PinCode:clean_(p.pinCode),Address:clean_(p.address),Machine:clean_(p.machine)};
  const same=listOrders_().find(o=>o.mobile===buyer.Mobile&&o.customerName.toLowerCase()===buyer.Name.toLowerCase()&&o.machine===buyer.Machine);
  if(!normal&&buyer.Name&&buyer.Mobile&&same)throw new Error('Matching booking '+same.customerId+'. Use Select from existing.');
  const number=clean_(p.invoiceNumber),serial=displaySerial(p.serialNumber),id=buyer.OrderId;

  const plate=normal?'':invoicePlate(cfg,p.plateNumber);
  ensureUniqueInvoiceNumber_(number,id);
  appendObject_('InvoiceBuyers',buyer);
  if(calc)appendObject_('NormalDetails',{OrderId:id,Json:JSON.stringify(calc)});
  if(!normal){
    syncPlateNumber_(plate,id,'',buyer.Name,'Invoice only');
    syncSerialNumber_(serial,id,'',buyer.Name,'Invoice only');
  }
  recordInvoice_(id,{CustomerId:'',Name:buyer.Name},number,p.invoiceDate,plate,serial,base,normal?'Normal bill':'Invoice only',calc);
  await archiveInvoice_(requireRecord_('Invoices','OrderId',id));
  return getInvoicePrintData(id);
}

// Only the invoice-owned rows move. Keep the original standalone buyer under
// the immutable invoice ID while linked, even if the booking is later edited.
function changeInvoiceLink(p){
  const inv=requireRecord_('Invoices','InvoiceId',p.invoiceId);
  const from=inv.OrderId,link=p.action==='link';
  const previousInvoice=invoiceSnapshot(inv);
  const rows=(name,id)=>recordsFor_(name,'OrderId',id);
  if(inv.Source==='Normal bill'||rows('NormalDetails',from).length)throw Error('Normal bills cannot be linked.');
  if(!['link','unlink'].includes(p.action)||p.from!==from||inv.InvoiceNumber!==p.number||
     inv.FileId!==p.fileId||inv.UpdatedAt!==p.updatedAt||rows('Invoices',from).length!==1)
    throw Error('Invoice changed. Refresh Reports.');
  const order=requireOrder_(p.orderId),customer=requireCustomer_(order.CustomerId);
  if(order.Status==='Archived'||customer.CustomerId!==p.customerId||customer.Name!==p.name||
     order.UpdatedAt!==p.orderUpdatedAt)throw Error('Booking changed. Refresh first.');
  const to=link?order.OrderId:nextId_('INVONLY');
  const snap=store().taxes.get(from);
  const doc=rows('Documents',from).find(x=>x.FileId===inv.FileId&&x.Category==='Invoice');
  if(!snap||!inv.FileId||!doc)throw Error('Missing original tax details or PDF. Invoice left unchanged.');
  if(link){
    if(inv.CustomerId||rows('Orders',from).length||!rows('InvoiceBuyers',from).length)
      throw Error('Invoice already linked or unavailable.');
    if(order.Voucher!=='Yes')throw Error('Change Voucher Applied to Yes first.');
    if(inv.Source==='Uploaded PDF'){
      // Uploaded totals belong to the PDF. Snapshot the destination booking's own pricing.
      const tax=orderTax_(order);
      Object.assign(snap,{Base:tax.baseAmount,CGST:tax.cgst,SGST:tax.sgst,HSN:tax.hsn});
      updateByKey_('InvoiceTaxes','OrderId',from,{Base:snap.Base,CGST:snap.CGST,SGST:snap.SGST,HSN:snap.HSN});
    }
    if(order.InvoiceNumber||order.PlateNumber||order.SerialNumber||
       ['Invoices','PlateNumbers','SerialNumbers','InvoiceTaxes'].some(t=>rows(t,to).length))
      throw Error('Booking already has an invoice, plate or serial number.');
    updateByKey_('InvoiceBuyers','OrderId',from,{OrderId:inv.InvoiceId});
  }else{
    if(from!==order.OrderId||inv.CustomerId!==order.CustomerId||order.InvoiceNumber!==inv.InvoiceNumber||
       plateKey_(order.PlateNumber)!==plateKey_(inv.PlateNumber)||displaySerial(order.SerialNumber)!==displaySerial(inv.SerialNumber))
      throw Error('Invoice link or numbers changed. Refresh first.');
    const saved=rows('InvoiceBuyers',inv.InvoiceId)[0];
    if(saved)updateByKey_('InvoiceBuyers','OrderId',inv.InvoiceId,{OrderId:to});
    else appendObject_('InvoiceBuyers',{...customer,OrderId:to,Name:inv.CustomerName||customer.Name,Machine:order.Machine});
    deleteByKey_('Handovers','OrderId',from);
  }
  const buyer=rows('InvoiceBuyers',link?inv.InvoiceId:to)[0];
  const now=isoNow_();
  const owner={OrderId:to,CustomerId:link?customer.CustomerId:'',CustomerName:link?customer.Name:buyer.Name,UpdatedAt:now};
  for(const [table,key,normalize] of [['PlateNumbers','PlateNumber',plateKey_],['SerialNumbers','SerialNumber',displaySerial]]){
    const assigned=rows(table,from);
    if(assigned.length>1||normalize(assigned[0]?.[key])!==normalize(inv[key])||
       (assigned.length&&assigned[0].Status!=='Assigned'))throw Error('Check the plate and serial records before changing the link.');
    if(assigned.length)updateByKey_(table,'NumberId',assigned[0].NumberId,owner);
  }
  updateByKey_('Documents','DocumentId',doc.DocumentId,{OrderId:to});
  updateByKey_('InvoiceTaxes','OrderId',from,{OrderId:to});
  store().taxes.delete(from);
  store().taxes.set(to,snap);
  updateByKey_('Invoices','InvoiceId',inv.InvoiceId,owner);
  updateByKey_('Orders','OrderId',order.OrderId,{InvoiceNumber:link?inv.InvoiceNumber:'',
    PlateNumber:link?inv.PlateNumber:'',SerialNumber:link?inv.SerialNumber:'',UpdatedAt:now});
  audit_('Invoice',inv.InvoiceId,order.OrderId,(link?'Linked':'Unlinked')+' invoice '+inv.InvoiceNumber,previousInvoice,invoiceSnapshot(requireRecord_('Invoices','InvoiceId',inv.InvoiceId)));
  return true;
}

function attachInvoiceCustomer(id,p){
  const buyer=requireRecord_('InvoiceBuyers','OrderId',id);
  const inv=requireRecord_('Invoices','OrderId',id);
  if(inv.Source==='Uploaded PDF')throw Error('Use Link customer in Reports for an uploaded PDF.');
  if(inv.Source==='Normal bill')throw new Error('Normal bills cannot be linked to a customer.');
  if(inv.CustomerId||!inv.FileId||store().t.Orders.some(o=>o.OrderId===id))throw new Error('Already linked or unavailable.');
  return saveBooking_({
    customerName:buyer.Name||p.customerName,mobile:buyer.Mobile||p.mobile,pinCode:buyer.PinCode||p.pinCode,address:buyer.Address||p.address,machine:buyer.Machine||p.machine,
    dateOfVisit:p.dateOfVisit,expectedDeliveryDate:p.expectedDeliveryDate,voucher:'Yes',
    reference:clean_(p.reference),remarks:clean_(p.remarks)
  },inv);
}

function generateInvoice(orderId, options) {
  return withLock_(function() {
    const detail = getOrderDetail(orderId);
    const o = detail.order;
    const c = detail.customer;
    if (o.invoiceIssued) throw new Error('Invoice already issued. Use View Invoice to print it.');
    if(o.voucher!=='Yes')throw new Error('Change Voucher Applied to Yes in Edit Booking before issuing an invoice.');
    const cfg=getInvoiceFieldConfig_();
    validateLinked(o,c,cfg);
    options=invoiceInput(options||{},false,cfg);
    const invoiceNumber = clean_(options && options.invoiceNumber) || o.invoiceNumber || suggestInvoiceNumber(orderId);
    const invoiceDate = clean_(options && options.invoiceDate) || o.deliveryDate || dateKey_(new Date());
    const booking=requireOrder_(orderId);
    if(booking.PlateNumber)checkReservedPlate(booking,options);
    const plateNumber=booking.PlateNumber||invoicePlate(cfg,options.plateNumber);
    const serialNumber=booking.SerialNumber||invoiceSerial(cfg,options.serialNumber,plateNumber);
    const source = o.status === 'Delivered' ? 'Delivery' : 'Pre-Delivery Manual';

    ensureUniqueInvoiceNumber_(invoiceNumber, orderId);
    if (plateNumber) syncPlateNumber_(plateNumber, orderId, c.CustomerId, c.Name, source);
    if (serialNumber) syncSerialNumber_(serialNumber, orderId, c.CustomerId, c.Name, source);

    const now = isoNow_();
    updateByKey_('Orders', 'OrderId', orderId, {
      InvoiceNumber: invoiceNumber,
      PlateNumber: plateNumber || o.plateNumber,
      SerialNumber: serialNumber || o.serialNumber,
      UpdatedAt: now
    });

    recordInvoice_(orderId, c, invoiceNumber, invoiceDate, plateNumber, serialNumber, o.baseAmount, source);
    return getOrderDetail(orderId);
  });
}

function recordInvoice_(orderId, customer, number, date, plate, serial, bill, source, customTax) {
  if(!number||number.length>32||/[\x00-\x1f]/.test(number))throw Error('Enter a valid invoice number (max 32 characters).');
  const tax=customTax||currentTax_(bill);
  appendObject_('InvoiceTaxes', {OrderId:orderId,Base:tax.baseAmount,CGST:tax.cgst,SGST:tax.sgst,HSN:tax.hsn});
  const now = isoNow_();
  const invoice = {
    InvoiceId: nextId_('INV'), OrderId: orderId, CustomerId: customer.CustomerId, CustomerName: customer.Name,
    InvoiceNumber: number, InvoiceDate: date, SerialNumber: serial, PlateNumber: plate,
    TotalBill: tax.totalBill, Source: source, Status: 'Generated', CreatedAt: now, UpdatedAt: now, Edited: 'No'
  };
  appendObject_('Invoices', invoice);
  audit_('Invoice', orderId, orderId, source==='Uploaded PDF'?'Imported invoice PDF':'Generated invoice', null, invoiceSnapshot(invoice));
}

// All changes run under the same transaction lock as invoicing and delivery.
function checkedBooking(p){
  const o=requireOrder_(p.orderId);
  if(o.Status==='Archived'||o.CustomerId!==p.customerId||o.UpdatedAt!==p.updatedAt)
    throw Error('Booking changed. Reopen the form.');
  if(o.InvoiceNumber||recordsFor_('Invoices','OrderId',o.OrderId).length)
    throw Error('This booking already has an invoice. Manage the invoice first.');
  return o;
}
function platePair(id){
  const plate=recordsFor_('PlateNumbers','OrderId',id);
  const serial=recordsFor_('SerialNumbers','OrderId',id);
  if(plate.length!==1||serial.length>1||plate[0].Status!=='Assigned'||(serial.length&&serial[0].Status!=='Assigned'))
    throw Error('Plate or serial record changed. Refresh first.');
  return [plate[0],...serial];
}
function movePlatePair(pair,to){
  for(const [i,row] of pair.entries())updateByKey_(i?'SerialNumbers':'PlateNumbers','NumberId',row.NumberId,
    {...to,UpdatedAt:isoNow_(),Source:'Manual plate'});
}
function assignPlate(p){
  const o=p.orderId?checkedBooking(p):null;
  const id=o?.OrderId||nextId_('FREE');
  const owner={OrderId:id,CustomerId:o?.CustomerId||'',CustomerName:o?requireCustomer_(o.CustomerId).Name:''};
  if(o&&(o.PlateNumber||o.SerialNumber||['PlateNumbers','SerialNumbers'].some(t=>recordsFor_(t,'OrderId',id).length)))
    throw Error('This customer already has a plate or S/N.');
  let plate,serial;
  if(p.numberId){
    const existing=requireRecord_('PlateNumbers','NumberId',p.numberId);
    if(!o||existing.CustomerId||!existing.OrderId.startsWith('FREE-')||existing.OrderId!==p.from)
      throw Error('Plate no longer available. Refresh Reports.');
    const pair=platePair(existing.OrderId);
    plate=existing.PlateNumber;
    serial=pair[1]?.SerialNumber||'';
    movePlatePair(pair,owner);
  }else{
    plate=allocatePlate_(p.plateNumber);
    serial=deriveSerialFromPlate_(plate);
    syncPlateNumber_(plate,id,owner.CustomerId,owner.CustomerName,'Manual plate');
    syncSerialNumber_(serial,id,owner.CustomerId,owner.CustomerName,'Manual plate');
  }
  const fields={PlateNumber:plate,SerialNumber:serial};
  if(o)updateByKey_('Orders','OrderId',id,{...fields,UpdatedAt:isoNow_()});
  audit_('Plate',id,id,'Assigned plate and S/N',{PlateNumber:'',SerialNumber:''},fields);
  return true;
}
function unlinkPlate(p){
  const o=checkedBooking(p);
  const pair=platePair(o.OrderId);
  if(!o.PlateNumber||plateKey_(o.PlateNumber)!==plateKey_(p.plateNumber)||
    plateKey_(pair[0].PlateNumber)!==plateKey_(o.PlateNumber)||displaySerial(pair[1]?.SerialNumber)!==displaySerial(o.SerialNumber))
    throw Error('Plate assignment changed. Refresh first.');
  movePlatePair(pair,{OrderId:nextId_('FREE'),CustomerId:'',CustomerName:''});
  const fields={PlateNumber:'',SerialNumber:''};
  updateByKey_('Orders','OrderId',o.OrderId,{...fields,UpdatedAt:isoNow_()});
  audit_('Plate',pair[0].NumberId,o.OrderId,'Unlinked plate and S/N',{PlateNumber:o.PlateNumber,SerialNumber:o.SerialNumber},fields);
  return true;
}
function changeBookingAmount(p){
  const o=requireOrder_(p.orderId),id=o.OrderId;
  const inv=recordsFor_('Invoices','OrderId',id)[0];
  if(o.CustomerId!==p.customerId||o.Status==='Archived'||o.UpdatedAt!==p.updatedAt)
    throw Error('Booking changed. Refresh and try again.');
  if((o.InvoiceNumber||inv)&&inv?.Source!=='Uploaded PDF')
    throw Error('Issued invoices have a fixed amount.');
  if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(clean_(p.baseAmount))||Number(p.baseAmount)<=0)
    throw Error('Enter a positive amount before GST.');
  const before=orderTax_(o),snap=store().taxes.get(id);
  if(inv&&!snap)throw Error('Missing tax details. Booking unchanged.');
  const next=currentTax_(Number(p.baseAmount),snap);
  if(before.totalBill!==Number(p.previousTotal)||next.totalBill!==Number(p.total))
    throw Error('Amount or taxes changed. Refresh before saving.');
  if(next.baseAmount===before.baseAmount)throw Error('Enter a different amount.');
  if(inv)updateByKey_('InvoiceTaxes','OrderId',id,{Base:next.baseAmount});
  updateByKey_('Orders','OrderId',id,{TotalBill:next.baseAmount,Edited:'Yes',UpdatedAt:isoNow_()});
  const summary=t=>({TotalBill:t.baseAmount,TotalWithGST:t.totalBill});
  audit_('Order',id,id,'Changed booking amount',summary(before),summary(next));
  return getOrderDetail(id);
}

async function importInvoice(p){
  const o=checkedBooking(p),id=o.OrderId,c=requireCustomer_(o.CustomerId);
  if(o.Voucher!=='Yes')throw Error('Set Voucher Applied to Yes before linking a subsidy invoice.');
  const tax=orderTax_(o);
  if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(clean_(p.total))||Number(p.total)<=0)
    throw Error('Enter the total printed on the invoice including GST.');
  const number=clean_(p.invoiceNumber),date=clean_(p.invoiceDate);
  if(!number||number.length>32||invoiceKeys().has(invoiceKey(number)))throw Error('Enter a unique invoice number.');
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||dateKey_(date)!==date)throw Error('Check the invoice date.');
  const plate=clean_(p.plateNumber)?plates.canonical(p.plateNumber,plateBase_()):'';
  const serial=displaySerial(p.serialNumber);
  if(o.PlateNumber&&plateKey_(o.PlateNumber)!==plate||o.SerialNumber&&displaySerial(o.SerialNumber)!==serial)
    throw Error('The PDF details must match the assigned plate and S/N.');
  if(!o.PlateNumber&&plate&&usedPlates_(plateBase_()).has(plate))throw Error('Plate already reserved. Link the unlinked plate first or check the number.');
  const cfg=getInvoiceFieldConfig_();
  if((cfg.plateNumber.required&&!plate)||(cfg.serialNumber.required&&!serial)||serial.length>48)
    throw Error('Check the required plate and serial numbers.');
  const bytes=Buffer.from(p.base64||'','base64');
  if(bytes.length>3145728||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Choose a PDF up to 3 MB.');
  const pdf=await require('pdf-lib').PDFDocument.load(bytes,{updateMetadata:false});
  if(!pdf.getPageCount())throw Error('Empty PDF.');
  if(plate)syncPlateNumber_(plate,id,c.CustomerId,c.Name,'Uploaded PDF');
  if(serial)syncSerialNumber_(serial,id,c.CustomerId,c.Name,'Uploaded PDF');
  updateByKey_('Orders','OrderId',id,{PlateNumber:plate,SerialNumber:serial,InvoiceNumber:number,UpdatedAt:isoNow_()});
  recordInvoice_(id,c,number,date,plate,serial,o.TotalBill,'Uploaded PDF',{...tax,totalBill:Number(p.total)});
  const inv=requireRecord_('Invoices','OrderId',id),fileId=nextId_('DOC');
  const file=saveFile_(fileId,'application/pdf','Invoice-'+number.replace(/[^\w.-]/g,'_')+'.pdf',bytes);
  appendObject_('Documents',{DocumentId:fileId,OrderId:id,Category:'Invoice',...file,CreatedAt:isoNow_()});
  updateByKey_('Invoices','InvoiceId',inv.InvoiceId,{FileId:fileId,PdfUrl:file.Url});
  return getOrderDetail(id);
}

// The reported assignment ID changes on replacement, preventing stale edits.
async function changePlate(p){
  const old=requireRecord_('PlateNumbers','NumberId',p.numberId);
  const id=old.OrderId,order=recordsFor_('Orders','OrderId',id)[0];
  const inv=recordsFor_('Invoices','OrderId',id)[0];
  if(inv?.Source==='Uploaded PDF')throw Error('The original uploaded PDF cannot be rewritten. Unlink the invoice first.');
  if(old.Status!=='Assigned'||(!order&&!inv&&!id.startsWith('FREE-'))||inv?.Source==='Normal bill'||
     (inv?.InvoiceId||'')!==p.invoiceId||(order?.CustomerId||'')!==p.customerId||
     [order,inv].some(x=>x&&plateKey_(x.PlateNumber)!==plateKey_(old.PlateNumber)))
    throw Error('The plate or invoice has changed. Refresh Reports.');
  let plate='',serial='';
  if(p.action==='change'){
    const config=plateConfig_();
    const base=plates.canonical(old.PlateNumber,config.base).slice(0,-6);
    plate=plates.canonical(String(plates.number(p.digits)),base);
    if(plate===plateKey_(old.PlateNumber))throw Error('Enter a different plate number.');
    if(usedPlates_(base).has(plate))throw Error('This plate number is already assigned.');
    if(config.mode==='list'&&!config.list.includes(plate))throw Error('Choose a free plate from your configured list.');
    serial=deriveSerialFromPlate_(plate);
    if(['Orders','Invoices'].some(name=>store().t[name].some(x=>x.OrderId!==id&&displaySerial(x.SerialNumber)===serial)))
      throw Error('The corresponding serial number is already assigned.');
  }else if(p.action!=='delete')throw Error('Choose Change or Delete.');
  const customerId=order?.CustomerId||'',customerName=order?requireCustomer_(customerId).Name:inv?.CustomerName||'';
  syncPlateNumber_(plate,id,customerId,customerName,old.Source);
  syncSerialNumber_(serial,id,customerId,customerName,old.Source);
  const now=isoNow_(),changes={PlateNumber:plate,SerialNumber:serial,UpdatedAt:now};
  if(order)updateByKey_('Orders','OrderId',id,changes);
  if(inv){
    updateByKey_('Invoices','InvoiceId',inv.InvoiceId,{...changes,Edited:'Yes',EditedAt:now});
    await archiveInvoice_(inv,true);
  }
  audit_('Plate',p.numberId,id,plate?'Changed plate and S/N':'Removed plate and S/N',
    {InvoiceNumber:inv?.InvoiceNumber,PlateNumber:old.PlateNumber,SerialNumber:inv?.SerialNumber||order?.SerialNumber},
    {InvoiceNumber:inv?.InvoiceNumber,...changes});
  return true;
}

function getRegistries() {
  const invoices = sheetRows_('Invoices');
  const buyers=indexBy_(sheetRows_('InvoiceBuyers'),'OrderId');
  for(const inv of invoices){
    const buyer=buyers[inv.OrderId];
    if(buyer&&!inv.CustomerId&&inv.Source!=='Normal bill'){
      inv.buyerMobile=buyer.Mobile;
      inv.buyerMachine=buyer.Machine;
    }
  }
  const recorded = new Set(invoices.map(i => i.OrderId));
  // Older voucher deliveries stored the invoice number only on the order.
  for (const o of listOrders_()) {
    if (o.invoiceNumber && !recorded.has(o.orderId)) invoices.push({
      OrderId: o.orderId, InvoiceNumber: o.invoiceNumber, CustomerName: o.customerName,
      CustomerId: o.customerId, Source: 'Delivery', InvoiceDate: o.deliveryDate
    });
  }
  return {
    numberIndex:getNumberIndex(),
    serialNumbers: sheetRows_('SerialNumbers').map(x=>({...x,SerialNumber:displaySerial(x.SerialNumber)})),
    exportedPlateNumbers: Array.from(exportedPlates_()),
    plateNumbers: sheetRows_('PlateNumbers').map(x=>({...x,PlateNumber:displayPlate_(x.PlateNumber)})),
    invoices,
    nextSuggestions: {
      plateNumber: suggestPlateNumber(''),
      serialNumber: suggestSerialNumber('', suggestPlateNumber('')),
      invoiceNumber: suggestInvoiceNumber('')
    }
  };
}

function exportedPlates_() {
  try {
    const ids = JSON.parse(getSetting_('PlateExportedNumbers') || '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

function exportPlateBatch(ids) {
  return withLock_(function() {
    const requested = new Set(Array.isArray(ids) ? ids : []);
    const exported = exportedPlates_();
    const pending = sheetRows_('PlateNumbers').filter(row =>
      !row.OrderId.startsWith('FREE-') && row.Status === 'Assigned' && requested.has(row.NumberId) && !exported.has(row.NumberId)
    );
    if (!pending.length) return [];
    for (const row of pending) exported.add(row.NumberId);
    setSetting_('PlateExportedNumbers', JSON.stringify(Array.from(exported)));
    return pending.map(row => [plates.canonical(row.PlateNumber,plateBase_()),row.CustomerId,row.CustomerId?requireCustomer_(row.CustomerId).Name:row.CustomerName]);
  });
}

function getPaymentLogs() {
  const orders = indexBy_(sheetRows_('Orders'), 'OrderId');
  const customers = indexBy_(sheetRows_('Customers'), 'CustomerId');
  const linesByPay = groupBy_(sheetRows_('PaymentLines'), 'PaymentId');
  const grouped=groupBy_(sheetRows_('Payments'),'OrderId');
  return Object.values(orders).flatMap(o=>paymentSlots(o,grouped[o.OrderId]||[])).map(p => {
    const o = orders[p.OrderId] || {};
    const c = customers[o.CustomerId] || {};
    return Object.assign({}, p, {
      customerId: c.CustomerId || '',
      customerName: c.Name || 'Unknown',
      machine: o.Machine || '',
      lines: linesByPay[p.PaymentId] || []
    });
  }).filter(x => (orders[x.OrderId] || {}).Status !== 'Archived')
    .sort((a, b) => String(b.PaymentDate).localeCompare(String(a.PaymentDate)));
}

/* ---------- Helpers & Uniqueness Locks ---------- */

function syncPlateNumber_(plate, orderId, customerId, customerName, source) {
  const val = clean_(plate);
  const current = recordsFor_('PlateNumbers', 'OrderId', orderId)[0];
  if (val && current && plateKey_(current.PlateNumber) === plateKey_(val) && current.Status === 'Assigned') {
    updateByKey_('PlateNumbers', 'NumberId', current.NumberId, { CustomerName: customerName, Source: source, UpdatedAt: isoNow_() });
    return;
  }
  deleteByKey_('PlateNumbers', 'OrderId', orderId);
  if (!val) return;
  const dup = sheetRows_('PlateNumbers').find(x => plateKey_(x.PlateNumber) === plateKey_(val) && x.OrderId !== orderId && x.Status === 'Assigned');
  if (dup) throw new Error('Plate number "' + val + '" is already assigned to ' + dup.CustomerName + ' (' + dup.CustomerId + ').');
  const now = isoNow_();
  appendObject_('PlateNumbers', {
    NumberId: nextId_('PLT'), PlateNumber: val, Status: 'Assigned',
    OrderId: orderId, CustomerId: customerId, CustomerName: customerName, Source: source, CreatedAt: now, UpdatedAt: now
  });
}

function syncSerialNumber_(serial, orderId, customerId, customerName, source) {
  const val = displaySerial(serial);
  // Preserve the export ID when a delivery keeps its original serial.
  const current = recordsFor_('SerialNumbers', 'OrderId', orderId)[0];
  if (val && displaySerial(current?.SerialNumber) === val && current.Status === 'Assigned') return;
  deleteByKey_('SerialNumbers', 'OrderId', orderId);
  if (!val) return;
  const dup = sheetRows_('SerialNumbers').find(x => displaySerial(x.SerialNumber).toUpperCase() === val.toUpperCase() && x.OrderId !== orderId && x.Status === 'Assigned');
  if (dup) throw new Error('Serial number "' + val + '" is already assigned to ' + dup.CustomerName + ' (' + dup.CustomerId + ').');
  const now = isoNow_();
  appendObject_('SerialNumbers', {
    NumberId: nextId_('SER'), SerialNumber: val, Status: 'Assigned',
    OrderId: orderId, CustomerId: customerId, CustomerName: customerName, Source: source, CreatedAt: now, UpdatedAt: now
  });
}

function ensureUniqueInvoiceNumber_(invoiceNo, orderId) {
  const val = clean_(invoiceNo);
  if (!val) return;
  if(!recordsFor_('Invoices','OrderId',orderId).length&&getSetting_('InvoiceMode')!=='custom'&&val!==(recordsFor_('Orders','OrderId',orderId)[0]?.InvoiceNumber||suggestInvoiceNumber()))
    throw Error('Invoice number changed. Reopen the form for the next number.');
  const dupInv = sheetRows_('Invoices').find(x => invoiceKey(x.InvoiceNumber) === invoiceKey(val) && x.OrderId !== orderId);
  if (dupInv) throw new Error('Invoice number "' + val + '" is already used by ' + dupInv.CustomerName + '.');
  const dupOrd = sheetRows_('Orders').find(x => x.Status !== 'Archived' && invoiceKey(x.InvoiceNumber) === invoiceKey(val) && x.OrderId !== orderId);
  if (dupOrd) throw new Error('Invoice number "' + val + '" is already assigned to another order.');
}

function releaseOrderNumbers_(orderId) {
  deleteByKey_('PlateNumbers', 'OrderId', orderId);
  deleteByKey_('SerialNumbers', 'OrderId', orderId);
}

function listOrders_() {
  const customers = indexBy_(sheetRows_('Customers'), 'CustomerId');
  const invoices = indexBy_(sheetRows_('Invoices'), 'OrderId');
  const docCounts = {};
  sheetRows_('Documents').forEach(d => { docCounts[d.OrderId] = (docCounts[d.OrderId] || 0) + 1; });
  const payByOrder = groupBy_(sheetRows_('Payments'), 'OrderId');
  return sheetRows_('Orders').filter(x => x.Status !== 'Archived').map(order => {
    const customer = customers[order.CustomerId] || {};
    const totals = totalsForOrder_(order.OrderId, payByOrder[order.OrderId] || [], order);
    return serializeOrder_(order, customer, totals, docCounts[order.OrderId] || 0, invoices[order.OrderId]);
  }).sort((a, b) => {
    if(!!a.expectedDeliveryDate!==!!b.expectedDeliveryDate)return a.expectedDeliveryDate?-1:1;
    if ((a.status === 'Delivered') !== (b.status === 'Delivered')) return a.status === 'Delivered' ? 1 : -1;
    return String(a.expectedDeliveryDate || '9999').localeCompare(String(b.expectedDeliveryDate || '9999'));
  });
}

// Keep Orders.TotalBill as the pre-tax amount. Issued invoices retain their original terms.
function currentTax_(base, snapshot) {
  const baseAmount=money_(base), paise=Math.round(baseAmount*100);
  const cgst=Number(snapshot?.CGST ?? (getSetting_('CGST')||2.5));
  const sgst=Number(snapshot?.SGST ?? (getSetting_('SGST')||2.5));
  const component=rate=>Number((BigInt(paise)*BigInt(Math.round(rate*100))+5000n)/10000n);
  const c=component(cgst),s=component(sgst);
  return {baseAmount,cgst,sgst,cgstAmount:c/100,sgstAmount:s/100,totalBill:(paise+c+s)/100,hsn:snapshot?.HSN || getSetting_('HSN') || 'N/A'};
}
function orderTax_(o) {
  if(!o.InvoiceNumber)return currentTax_(o.TotalBill);
  const snap=store().taxes.get(o.OrderId);
  if(snap)return currentTax_(snap.Base,snap);
  // Older invoices have no tax snapshot. Never increase an issued balance.
  const original=recordsFor_('Invoices','OrderId',o.OrderId)[0];
  return {...currentTax_(original?.TotalBill||o.TotalBill,{CGST:0,SGST:0,HSN:'N/A'}),legacy:true};
}
function totalsForOrder_(orderId, paymentsIn, orderIn) {
  const payments = paymentsIn || recordsFor_('Payments', 'OrderId', orderId);
  const advanceInitial = payments.filter(x => x.PaymentType === 'Advance').reduce((n, x) => n + money_(x.TotalAmount), 0);
  const deliveryPayment = payments.filter(x => x.PaymentType === 'Delivery payment').reduce((n, x) => n + money_(x.TotalAmount), 0);
  const otherPayments = payments.filter(x => x.PaymentType !== 'Advance' && x.PaymentType !== 'Delivery payment').reduce((n, x) => n + money_(x.TotalAmount), 0);
  const totalAdvance = round2_(advanceInitial + otherPayments);
  const totalPaid = round2_(totalAdvance + deliveryPayment);
  const tax=orderTax_(orderIn || requireOrder_(orderId));
  const bill=tax.totalBill;
  return { ...tax, advanceInitial: round2_(advanceInitial), otherPayments: round2_(otherPayments), totalAdvance, deliveryPayment: round2_(deliveryPayment), totalPaid, balanceDue: round2_(bill - totalPaid) };
}

function nextCustomerId_() {
  const yy = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yy');
  const prefix = 'C' + yy;
  let maxSeq = 0;
  sheetRows_('Customers').forEach(c => {
    const id = clean_(c.CustomerId).toUpperCase();
    if (id.indexOf(prefix) === 0) {
      const n = Number(id.slice(prefix.length));
      if (Number.isFinite(n)) maxSeq = Math.max(maxSeq, n);
    }
  });
  return prefix + String(maxSeq + 1).padStart(3, '0');
}

function validateBooking_(p) {
  if (!p) throw new Error('Booking details are required.');
  const visit=clean_(p.dateOfVisit),delivery=clean_(p.expectedDeliveryDate);
  for(const v of [visit,delivery]) if(v&&(!/^\d{4}-\d\d-\d\d$/.test(v)||dateKey_(v)!==v)) throw Error('Use valid dates in YYYY-MM-DD format.');
  if(visit&&delivery&&getSetting_('StrictDelivery')==='Yes' && delivery<=visit) throw Error('Expected delivery must be after the visit date.');
  const required=requiredFields_();
  if(store().rpc==='importOrders')required.push(...customerKeys.slice(0,4));
  ['machine',...required].forEach(k => {
    if (!clean_(p[k])) throw new Error('Please fill in ' + k + '.');
  });
}

function validatePaymentLine_(line) {
  const mode = clean_(line.mode);
  if (!['Cash', 'UPI', 'Cheque'].includes(mode)) throw new Error('Choose Cash, UPI, or Cheque.');
  if (mode === 'UPI' && !clean_(line.upiAccount)) throw new Error('Select receiving UPI account.');
  if (mode === 'Cheque' && !clean_(line.chequeNumber)) throw new Error('Cheque number is required.');
}

function savePaymentUnlocked_(payload, lines) {
  requireOrder_(payload.orderId);
  lines.forEach(validatePaymentLine_);
  const total = round2_(lines.reduce((s, l) => s + money_(l.amount), 0));
  const now = isoNow_();
  const paymentId = nextId_('PAY');
  appendObject_('Payments', {
    PaymentId: paymentId, OrderId: payload.orderId, PaymentType: clean_(payload.paymentType) || 'Other payment',
    PaymentDate: clean_(payload.paymentDate) || dateKey_(new Date()), TotalAmount: total, Note: clean_(payload.note),
    CreatedAt: now, UpdatedAt: now, Edited: 'No', EditedAt: ''
  });
  lines.forEach(line => appendObject_('PaymentLines', {
    PaymentLineId: nextId_('PLN'), PaymentId: paymentId, Mode: clean_(line.mode), Amount: money_(line.amount),
    UpiAccount: clean_(line.upiAccount), ChequeNumber: clean_(line.chequeNumber), BankName: clean_(line.bankName)
  }));
  audit_('Payment', paymentId, payload.orderId, 'Recorded ' + (clean_(payload.paymentType) || 'payment'), null, paymentSnapshot(paymentId));
  return getOrderDetail(payload.orderId);
}

function invoiceHtml_(detail, invoiceNumber, invoiceDate, plateNumber, serialNumber) {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rupees = v => '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const d = detail.order, c = detail.customer, t = detail.totals;
  return '<!doctype html><html><head><style>body{font-family:Arial,sans-serif;color:#111827;margin:36px}h1{color:#15803d;margin:0}.top{display:flex;justify-content:space-between;border-bottom:2px solid #15803d;padding-bottom:14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:20px 0}.card{background:#f8fafc;border:1px solid #e2e8f0;padding:12px;border-radius:8px}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #cbd5e1;padding:9px;text-align:left}th{background:#f0fdf4}.right{text-align:right}</style></head><body>' +
    '<div class="top"><div><h1>' + esc(getSetting_('BusinessName')) + '</h1><div>' + esc(getSetting_('BusinessAddress')) + '</div></div>' +
    '<div class="right"><b>Invoice No: ' + esc(invoiceNumber) + '</b><br>Date: ' + esc(invoiceDate) + '<br>Customer ID: ' + esc(c.CustomerId) + '</div></div>' +
    '<div class="grid"><div class="card"><b>Bill To</b><br><b>' + esc(c.Name) + '</b><br>' + esc(c.Address) + (c.PinCode ? ' - ' + esc(c.PinCode) : '') + '<br>Mobile: ' + esc(c.Mobile) + '</div>' +
    '<div class="card"><b>Machine & Subsidy Details</b><br>' + esc(d.machine) + '<br>Plate No.: <b>' + esc(plateNumber || '—') + '</b><br>S/N No.: <b>' + esc(serialNumber || '—') + '</b></div></div>' +
    '<table><thead><tr><th>Description</th><th>Plate No.</th><th>S/N No.</th><th class="right">Amount</th></tr></thead><tbody>' +
    '<tr><td>' + esc(d.machine) + '</td><td>' + esc(plateNumber || '—') + '</td><td>' + esc(serialNumber || '—') + '</td><td class="right">' + rupees(d.totalBill) + '</td></tr>' +
    '<tr><td colspan="3" class="right">Total Paid</td><td class="right">' + rupees(t.totalPaid) + '</td></tr>' +
    '<tr><td colspan="3" class="right"><b>Balance Due</b></td><td class="right"><b>' + rupees(t.balanceDue) + '</b></td></tr></tbody></table></body></html>';
}

function recordsFor_(name, key, val) { return sheetRows_(name).filter(x => x[key] === val); }
function requireRecord_(name, key, val) { const item = sheetRows_(name).find(x => x[key] === val); if (!item) throw new Error(name + ' record not found.'); return item; }
function requireOrder_(id) { return requireRecord_('Orders', 'OrderId', id); }
function requireCustomer_(id) { return requireRecord_('Customers', 'CustomerId', id); }
function nextId_(p) { return p + '-' + Utilities.getUuid().split('-')[0].toUpperCase(); }
function audit_(type, eid, oid, act, before, after) { appendObject_('AuditLog', { AuditId: nextId_('AUD'), EntityType: type, EntityId: eid, OrderId: oid || '', Action: act, BeforeJson: before ? JSON.stringify(before) : '', AfterJson: after ? JSON.stringify(after) : '', Actor: Session.getActiveUser().getEmail() || 'User', CreatedAt: isoNow_() }); }
function getSetting_(k) { const s = sheetRows_('Settings').find(x => x.Key === k); return s ? String(s.Value || '') : ''; }
function setSetting_(k, v) { const s = sheetRows_('Settings').find(x => x.Key === k); if (s) updateByKey_('Settings', 'Key', k, { Value: v }); else appendObject_('Settings', { Key: k, Value: v }); }
function seedSetting_(k, v) { if (!getSetting_(k)) appendObject_('Settings', { Key: k, Value: v }); }
function settingList_(k) { return getSetting_(k).split(/\r?\n|,/).map(clean_).filter(Boolean); }
function indexBy_(a, k) { return a.reduce((m, x) => { m[x[k]] = x; return m; }, {}); }
function groupBy_(a, k) { return a.reduce((m, x) => { (m[x[k]] = m[x[k]] || []).push(x); return m; }, {}); }
function clean_(v) { return String(v == null ? '' : v).trim(); }
function money_(v) { const n = Number(String(v == null ? 0 : v).replace(/[^0-9.-]/g, '')); return Number.isFinite(n) ? round2_(n) : 0; }
function round2_(v) { return Math.round((Number(v) + Number.EPSILON) * 100) / 100; }
function isoNow_() { return new Date().toISOString(); }
function serializeOrder_(x, c, t, docCount, invoice) {
  return {
    updatedAt:x.UpdatedAt, createdAt:x.CreatedAt, orderId: x.OrderId, customerId: x.CustomerId, customerName: c.Name || x.CustomerId, mobile: c.Mobile || '',
    reference: c.Reference || '', pinCode: c.PinCode || '', address: c.Address || '',
    machine: x.Machine, dateOfVisit: x.DateOfVisit, expectedDeliveryDate: x.ExpectedDeliveryDate,
    voucher: x.Voucher, totalBill:t.totalBill, baseAmount:t.baseAmount, cgst:t.cgst, sgst:t.sgst,
    cgstAmount:t.cgstAmount, sgstAmount:t.sgstAmount, hsn:t.hsn, legacy:!!t.legacy, status:x.Status,
    deliveryDate: x.DeliveryDate, serialNumber: displaySerial(invoice?.SerialNumber || x.SerialNumber), plateNumber: displayPlate_(invoice?.PlateNumber || x.PlateNumber),
    invoiceNumber: invoice?.InvoiceNumber || x.InvoiceNumber,
    invoiceIssued: Boolean(invoice || clean_(x.InvoiceNumber)), remarks: x.Remarks, deliveryRemarks: x.DeliveryRemarks,
    edited: x.Edited === 'Yes' || c.Edited === 'Yes' || x.DeliveryEdited === 'Yes',
    deliveryEdited: x.DeliveryEdited === 'Yes',
    documentCount: docCount || 0,
    advanceInitial: t.advanceInitial, otherPayments: t.otherPayments, totalAdvance: t.totalAdvance,
    deliveryPayment: t.deliveryPayment, totalPaid: t.totalPaid, balanceDue: t.balanceDue
  };
}

const INVOICE_STATIC = {
  E4: 'Invoice No:', E5: 'Date:', E6: 'Customer ID:', A8: 'Customer Name:', A9: 'Address:', A10: 'PIN Code:', A11: 'Mobile No.:',
  B13: 'Machine', C13: 'Plate No.', D13: 'S/N No.', E13: 'Qty', F13: 'Amount (INR)', E14: '1',
  E16: 'Total Paid:', E17: 'Balance Due:', A19: 'Amount in Words:', B22: 'Customer Signature', F22: 'Authorized Signatory'
};
function rupeesInWords(value) {
  const units='Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
  const tens='Zero Ten Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');
  function words(n) {
    if(n<20) return units[n];
    if(n<100) return tens[Math.floor(n/10)]+(n%10?' '+units[n%10]:'');
    for(const [size,unit] of [[1e7,'Crore'],[1e5,'Lakh'],[1000,'Thousand'],[100,'Hundred']]) {
      if(n>=size) return words(Math.floor(n/size))+' '+unit+(n%size?' '+words(n%size):'');
    }
  }
  const paise=Math.round(Math.abs(value)*100);
  if(!Number.isSafeInteger(paise)) return '';
  return (value<0?'Minus ':'')+'Rupees '+words(Math.floor(paise/100))+(paise%100?' and '+words(paise%100)+' Paise':'')+' Only';
}

function getInvoicePrintData(orderId) {
  const buyer=recordsFor_('InvoiceBuyers','OrderId',orderId)[0];
  const d=buyer?invoiceOnlyDetail_(buyer):getOrderDetail(orderId);
  const inv=d.invoice||{};
  const original=!buyer&&inv.InvoiceId&&recordsFor_('InvoiceBuyers','OrderId',inv.InvoiceId)[0];
  const o=original?{...d.order,machine:original.Machine}:d.order,c=original?{...d.customer,...original}:d.customer,t=d.totals;
  const fmt = n => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const values = {
    invoiceNumber: inv.InvoiceNumber || o.invoiceNumber, invoiceDate: inv.InvoiceDate || o.deliveryDate || dateKey_(new Date()),
    customerId: c.CustomerId, customerName: c.Name, address: c.Address, pinCode: c.PinCode, mobile: c.Mobile,
    machine: o.machine, plateNumber: displayPlate_(inv.PlateNumber || o.plateNumber), serialNumber: displaySerial(inv.SerialNumber || o.serialNumber),
    totalBill: fmt(o.totalBill), totalPaid: fmt(t.totalPaid), balanceDue: fmt(t.balanceDue),
    itemNumber:'1', quantity:'1', hsn:o.hsn, rate:fmt(o.baseAmount), amount:fmt(o.baseAmount), subtotal:fmt(o.baseAmount),
    cgstRate:'CGST ('+o.cgst.toFixed(2)+'%)', sgstRate:'SGST ('+o.sgst.toFixed(2)+'%)',
    cgstAmount:fmt(o.cgstAmount), sgstAmount:fmt(o.sgstAmount),
    accountHolder:getSetting_('AccountHolder'), bankAndBranch:getSetting_('BankAndBranch'),
    accountNumber:getSetting_('AccountNumber'), ifsc:getSetting_('IFSC'),
    stateAndPin:[require('./pin-states.json')[String(c.PinCode).slice(0,3)],c.PinCode].filter(Boolean).join(' '),
    amountInWords: rupeesInWords(o.totalBill)
  };
  if(o.items){
    Object.assign(values,o.bank);
    if(o.items.length===1){
      values.quantity=String(o.items[0].quantity);
      values.rate=fmt(o.items[0].rate);
    }else Object.assign(values,{itemNumber:'',quantity:'',hsn:'',rate:'',cgstRate:'CGST',sgstRate:'SGST'});
  }
  const cells = {};
  const put = (a, text, flags) => { cells[a] = Object.assign({ t: String(text == null ? '' : text) }, flags || {}); };
  Object.keys(INVOICE_STATIC).forEach(a => put(a, INVOICE_STATIC[a], { b: true }));
  ['B13','C13','D13','E13','F13'].forEach(a => { cells[a].h = true; cells[a].bd = true; });
  put('B2', getSetting_('BusinessName') || 'Business Name', { b: true, big: true });
  put('B3', getSetting_('BusinessSubtitle')); put('B4', getSetting_('BusinessAddress'));
  const phone = getSetting_('BusinessPhone'), gst = getSetting_('BusinessGstin');
  if (phone || gst) put('B5', [phone && 'Phone: ' + phone, gst && 'GSTIN: ' + gst].filter(Boolean).join('   '));
  const normal=inv.Source==='Normal bill';
  const cfg = getInvoiceFieldConfig_(normal);
  if(normal)values.customerGstin=cfg.customerGstin.show?o.customerGstin||'':'';
  if(!normal){
    values.mobile=invoiceMobile(values.mobile);
    if(!/^\d{6}$/.test(values.pinCode)){values.pinCode='';values.stateAndPin='';}
  }
  INVOICE_FIELDS.forEach(f => {
    const x = cfg[f.key]; if (!x || !x.cell) return;
    if (x.show) put(x.cell, values[f.key]); else { delete cells[x.cell]; if (x.labelCell) delete cells[x.labelCell]; }
  });
  for(const f of INVOICE_FIELDS) if(!cfg[f.key].show) values[f.key]='';
  if(!cfg.pinCode.show)values.stateAndPin='';
  values.businessName=getSetting_('BusinessName');
  values.businessAddress=getSetting_('BusinessAddress');
  return { normal, groupTaxes:o.groupTaxes, items:o.items, standalone:buyer&&!normal&&inv.Source!=='Uploaded PDF'?{...buyer,invoiceDate:inv.InvoiceDate,totalBill:o.totalBill}:null, aliases:TEMPLATE_ALIASES, fileId:inv.FileId, values, logo:getSetting_('LogoPNG'), template:normal?(getSetting_('NormalTemplatePDF')||getSetting_('NormalDefaultPDF')):getSetting_('TemplatePDF'), invoiceNumber: values.invoiceNumber, cells, widths: [130, 220, 180, 100, 110, 130], rows: 24 };
}

async function getBackup(){
  const grouped=groupBy_(sheetRows_('Orders'),'CustomerId'), payments=groupBy_(sheetRows_('Payments'),'OrderId'), lines=groupBy_(sheetRows_('PaymentLines'),'PaymentId');
  const records=sheetRows_('Customers').map(c=>({c,orders:(grouped[c.CustomerId]||[]).map(o=>{
    const rows=payments[o.OrderId]||[];
    return {o:{...o,PlateNumber:displayPlate_(o.PlateNumber),SerialNumber:displaySerial(o.SerialNumber)},totals:totalsForOrder_(o.OrderId,rows,o),handover:recordsFor_('Handovers','OrderId',o.OrderId)[0]?.Value,
      payments:rows.map(p=>({...p,lines:lines[p.PaymentId]||[]}))};
  })}));
  return (await require('./invoice')({records,title:getSetting_('HeaderName')||getSetting_('BusinessName'),date:dateKey_(new Date())})).toString('base64');
}
const RPC = { changeBookingAmount, assignPlate, unlinkPlate, importInvoice, changeInvoiceLink, getNumberIndex, changePlate, getBackup, deleteInvoice, issueStandalone, attachInvoiceCustomer, archiveInvoices, importOrders, deleteCustomer, exportPlateBatch, generateInvoice, getBootstrap, getCustomerRecords, getInvoicePrintData, getOrderAudit, getOrderDetail, getPaymentLogs, getRegistries, saveBooking, saveDelivery, savePayment, saveSettings, suggestInvoiceNumber, suggestPlateNumber, updatePayment, uploadDocument };
const TABLES = Object.keys(APP.SHEETS);
const DDL = TABLES.map(t => 'create table if not exists "' + t + '" (' + APP.SHEETS[t].map((c, i) => '"' + c + '" text' + (i === 0 ? ' primary key' : '')).join(', ') + ', "_n" bigserial);').join('\n')
  + '\ncreate table if not exists "Files" ("id" text primary key, "mime" text, "name" text, "data" bytea);';
const sel = t => `(select coalesce(json_agg(to_jsonb(x) - '_n' order by x."_n"), '[]'::json) from "${t}" x)`;

async function execute(pool, name, args) {
  const fn = Object.hasOwn(RPC,name) ? RPC[name] : (name === 'setupDatabase' ? setupDatabase : null);
  if (!fn) throw new Error('Unknown function: ' + name);
  const write = !/^(get|suggest)/.test(name);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (write) await client.query('SELECT pg_advisory_xact_lock(7426)');
    const load = name==='getNumberIndex'?['Settings','Invoices','Orders','PlateNumbers']:TABLES.filter(t => t !== 'AuditLog' || name === 'getOrderAudit' || name === 'deleteCustomer');
    const r = await client.query('select json_build_object(' + load.map(t => `'${t}', ${sel(t)}`).join(',') + ') as d');
    const t = r.rows[0].d; TABLES.forEach(n => { if (!t[n]) t[n] = []; });
    const st = { t, ops: [], client, rpc:name, taxes:new Map(t.InvoiceTaxes.map(row=>[row.OrderId,row])) };
    const result = await als.run(st, async () => {
      const value=await fn(...(args||[]));
      if(name==='generateInvoice'||name==='saveDelivery'){
        if(value.invoice && !value.invoice.FileId){
          await archiveInvoice_(value.invoice);
          return getOrderDetail(value.order.orderId);
        }
      }
      return value;
    });
    for (const o of st.ops) {
      if (o.op === 'ins') { const ks = Object.keys(o.row); await client.query(`insert into "${o.name}"(${ks.map(k => '"' + k + '"').join(',')}) values(${ks.map((_, i) => '$' + (i + 1)).join(',')})`, ks.map(k => o.row[k])); }
      else if (o.op === 'upd') { const ks = Object.keys(o.ch); if (ks.length) await client.query(`update "${o.name}" set ${ks.map((k, i) => '"' + k + '"=$' + (i + 1)).join(',')} where "${o.key}"=$${ks.length + 1}`, [...ks.map(k => o.ch[k]), o.val]); }
      else if (o.op === 'del') await client.query(`delete from "${o.name}" where "${o.key}"=$1`, [o.val]);
      else if (o.op === 'raw') await client.query(o.sql, o.params);
    }
    await client.query('COMMIT');
    return result;
  } catch (e) { try { await client.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { client.release(); }
}

let readyP = null;
function ensureSchema(pool) {
  if (!readyP) readyP = (async () => {
    const c = await pool.connect();
    try { await c.query(DDL); const n = await c.query('select count(*)::int as n from "Settings"'); if (!n.rows[0].n) { c.release(); await execute(pool, 'setupDatabase', []); return; } } finally { try { c.release(); } catch (e) {} }
  })().catch(e => { readyP = null; throw e; });
  return readyP;
}
module.exports = { execute, ensureSchema };
