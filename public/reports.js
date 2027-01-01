'use strict';
const orderSearchFields=[
  ['mobile','Mobile number','mobile'],['sn','Serial number','serialNumber'],['reference','Reference','reference'],
  ['plate','Plate no. / UCC','plateNumber'],['invoice','Invoice number','invoiceNumber'],['id','Customer ID','customerId'],
  ['name','Customer name','customerName'],['address','Address / village','address'],['pin','PIN code','pinCode'],
  ['machine','Machine','machine'],['remarks','Remarks','remarks']
];
function searchText(value){
  return String(value??'').trim().toLowerCase().replace(/\s+/g,' ');
}
function matchesSearch(value,q,key){
  const text=searchText(value);
  if(!q)return true;
  if(key==='plateNumber'&&/^\d+$/.test(q)){
    // Suffix-only queries should not match the shared year or manufacturer code.
    return matchesSearch(text.split('/').pop(),q,'serialNumber');
  }
  if(text.includes(q))return true;
  if(key==='mobile'&&/^[+\d ()-]+$/.test(q)){
    const digits=q.replace(/\D/g,'');
    return !!digits&&text.replace(/\D/g,'').includes(digits);
  }
  if(key==='plateNumber'){
    const normalize=s=>s.replace(/\s*\/\s*/g,'/').replace(/(^|\/)0+(?=\d)/g,'$1');
    return q.includes('/')&&normalize(text).includes(normalize(q));
  }
  return (key==='serialNumber'||key==='invoiceNumber')&&/^\d+$/.test(q)&&/^\d+$/.test(text)&&
    text.replace(/^0+(?=\d)/,'')===q.replace(/^0+(?=\d)/,'');
}
function searchOrders(orders,query){
  const raw=searchText(query);
  const command=raw.match(/^\/([a-z]+)(?:[\s:,]+(.*))?$/);
  const field=command&&orderSearchFields.find(([id])=>id===command[1]);
  if(field)return orders.filter(o=>matchesSearch(o[field[2]],command[2]||'',field[2]));
  if(/^\/[a-z]*$/.test(raw)&&orderSearchFields.some(([id])=>('/'+id).startsWith(raw)))return orders.slice();
  if(!raw)return orders.slice();
  return orders.filter(o=>orderSearchFields.some(([,,key])=>matchesSearch(o[key],raw,key))||
    (raw.includes(' ')&&searchText(orderSearchFields.map(([,,key])=>o[key]).join(' ')).includes(raw)));
}
const plateSorts={asc:'Plate · low to high',desc:'Plate · high to low',newest:'Newest assigned',oldest:'Oldest assigned',name:'Customer · A–Z'};
const reportCollator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
function reportView(data,view,plateSort='asc',queries={}){
  const types=new Map(data.invoices.map(x=>[x.OrderId,x.CustomerId?'Added customer':x.Source==='Normal bill'?'Normal bill':'Subsidy bill']));
  const categories=['Added customer','Subsidy bill','Normal bill','Unlinked'];
  function select(rows){
    const tagged=rows.map(x=>({...x,type:x.CustomerId?'Added customer':types.get(x.OrderId)||'Unlinked'}));
    if(view==='Sort by type')return tagged.sort((a,b)=>categories.indexOf(a.type)-categories.indexOf(b.type));
    if(categories.includes(view))return tagged.filter(x=>x.type===view);
    return tagged;
  }
  function search(rows,tab,key){
    const q=searchText(queries[tab]);
    if(!q)return rows.slice();
    return rows.filter(x=>matchesSearch(x[key],q,tab==='plate'?'plateNumber':'invoiceNumber')||
      searchText(x.CustomerName).includes(q)||searchText(x.CustomerId).includes(q));
  }
  const plate=search(data.plateNumbers,'plate','PlateNumber');
  const inv=search(data.invoices,'inv','InvoiceNumber');
  const cmp=reportCollator.compare;
  inv.sort((a,b)=>cmp(b.InvoiceNumber,a.InvoiceNumber));
  plate.sort((a,b)=>{
    if(plateSort==='name')return cmp(a.CustomerName||'\uffff',b.CustomerName||'\uffff');
    if(plateSort==='newest'||plateSort==='oldest'){
      if(!a.CreatedAt||!b.CreatedAt)return Number(!a.CreatedAt)-Number(!b.CreatedAt);
      return (plateSort==='newest'?-1:1)*a.CreatedAt.localeCompare(b.CreatedAt);
    }
    const x=a.PlateNumber||'',y=b.PlateNumber||'';
    return (plateSort==='desc'?-1:1)*(cmp(x.split('/').pop(),y.split('/').pop())||cmp(x,y));
  });
  // Stable grouping preserves the chosen number order within each type.
  return {categories,plate:select(plate),serial:select(data.serialNumbers),inv:select(inv)};
}
function voucherOrders(orders,issued){
  return orders.filter(o=>o.voucher==='Yes'&&Boolean(o.invoiceIssued||o.invoiceNumber)===issued);
}
if(typeof module!=='undefined')module.exports={reportView,voucherOrders,searchOrders};


// Legacy history contains a mix of database rows and lower-case form fields.
// Only expose customer-facing fields, never arbitrary payload keys or file data.
function historyDetails(entry,earlier=[]){
  const serial=typeof module==='undefined'?displaySerial:require('./billing').displaySerial;
  const labels={
    customerId:'Customer ID',name:'Customer name',mobile:'Mobile',address:'Address',pinCode:'PIN code',reference:'Reference',
    machine:'Machine',dateOfVisit:'Visit date',expectedDeliveryDate:'Expected delivery',voucher:'Voucher applied',
    totalBill:entry.EntityType==='Order'?'Before GST':'Invoice total',remarks:'Booking notes',status:'Status',
    deliveryDate:'Delivery date',deliveryRemarks:'Delivery notes',handover:'Invoice handed over',
    invoiceNumber:'Invoice no.',invoiceDate:'Invoice date',plateNumber:'Plate no.',serialNumber:'S/N',
    base:'Before GST',cgst:'CGST',sgst:'SGST',hsn:'HSN',source:'Source',
    paymentType:'Payment type',paymentDate:'Payment date',totalAmount:'Payment total',note:'Payment note',
    advanceDate:'Advance date',advanceNote:'Advance note',fileName:'File name',category:'Category',mimeType:'File type'
  };
  const read=(o,k)=>o?.[k]??o?.[k[0].toUpperCase()+k.slice(1)];
  const money=n=>'₹'+Number(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  function fields(json){
    const result=new Map();
    let data;
    try{data=JSON.parse(json);}catch{return result;}
    if(!data||typeof data!=='object')return result;
    const add=(name,value,key)=>{
      if(value==null||typeof value==='object')return;
      let text=String(value);
      if(key==='plateNumber')text=text.replace(/\d+$/,digits=>serial(digits));
      if(key==='serialNumber')text=serial(text);
      if(typeof value==='boolean')text=value?'Yes':'No';
      if(text&&['totalAmount','totalBill','base','amount'].includes(key)&&Number.isFinite(+text))text=money(text);
      if(text&&['sgst','cgst'].includes(key))text+='%';
      if(text&&/^\d{4}-\d\d-\d\d$/.test(text)&&/date/i.test(key))text=text.split('-').reverse().join('-');
      result.set(name,text||'Empty');
    };
    if(entry.EntityType==='Document')data.fileName??=data.name;
    else data.name??=read(data,'customerName');
    data.totalAmount??=read(data,'total');
    data.note??=data.paymentNote;
    if(data.payment)Object.assign(data,data.payment);
    if(entry.EntityType==='Order'&&/delivery/i.test(entry.Action)&&data.remarks!==undefined&&data.deliveryRemarks===undefined){
      data.deliveryRemarks=data.remarks;
      delete data.remarks;
    }
    for(const [k,label] of Object.entries(labels)){
      if(k==='name'&&entry.EntityType==='Document')continue;
      add(label,read(data,k),k);
    }
    const lines=data.lines||data.advanceLines;
    if(Array.isArray(lines)){
      const title=data.advanceLines?'Advance':'Payment';
      if(!result.has('Payment total')&&lines.every(l=>Number.isFinite(+read(l,'amount'))))
        add(title+' total',lines.reduce((n,l)=>n+Number(read(l,'amount')),0),'amount');
      add(title+' breakdown',lines.map(line=>{
        const parts=[read(line,'mode'),money(read(line,'amount'))];
        for(const [k,label] of [['upiAccount','UPI'],['chequeNumber','Cheque no.'],['bankName','Bank']]){
          if(read(line,k))parts.push(label+' '+read(line,k));
        }
        return parts.join(' · ');
      }).join('\n')||'No payment','lines');
    }
    return result;
  }
  const before=fields(entry.BeforeJson),after=fields(entry.AfterJson);
  // Keep prior log values distinct from the actual before snapshot.
  const prior=new Map();
  if(entry.Action==='Edited customer & booking details'||entry.Action==='Edited payment'){
    const last=earlier.find(a=>a.EntityType===entry.EntityType&&a.EntityId===entry.EntityId&&
      (entry.EntityType==='Payment'||['Created booking','Edited customer & booking details'].includes(a.Action)));
    if(last)for(const [label,value] of fields(last.AfterJson)){
      if(['Customer name','Mobile','Address','PIN code','Reference','Payment breakdown'].includes(label))prior.set(label,value);
    }
  }
  const deleted=/deleted|removed order/i.test(entry.Action)&&!entry.AfterJson;
  const created=!entry.BeforeJson&&/^(Created|Generated|Imported|Saved|Recorded)/i.test(entry.Action);
  const rows=Array.from(new Set([...before.keys(),...after.keys()]),label=>{
    const old=before.get(label),next=after.get(label);
    const previous=old===undefined?prior.get(label):undefined;
    return {label,before:old??(previous!==undefined?previous+' (previous log)':'Not recorded'),after:next??'Not recorded',
      changed:old!==undefined&&next!==undefined&&old!==next,
      missing:!created&&!deleted&&(old===undefined||next===undefined)};
  });
  return {rows,created,deleted};
}
if(typeof module!=='undefined')module.exports.historyDetails=historyDetails;

function incompleteFields(o){
  const missing=[];
  for(const [key,label] of [['dateOfVisit','Visit date'],['expectedDeliveryDate','Expected delivery'],['mobile','Mobile'],['address','Address']]){
    const value=String(o[key]??'').trim();
    const date=key==='expectedDeliveryDate'||key==='dateOfVisit';
    if(!value||/^(?:-|—|null|undefined|n\/a)$/i.test(value)||
      date&&(!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))missing.push(label);
  }
  return missing;
}
if(typeof module!=='undefined')module.exports.incompleteFields=incompleteFields;
