'use strict';
const scripts=new Map();
function loadScript(src){
  if(!scripts.has(src)) scripts.set(src,new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=src;
    script.onload=resolve;
    script.onerror=()=>{scripts.delete(src);reject(new Error('Unable to load '+src));};
    document.head.append(script);
  }));
  return scripts.get(src);
}

function confirmAction(name,password=false,message=""){
  const titles={changeBookingAmount:'Save booking amount',assignPlate:'Assign plate',unlinkPlate:'Unlink plate',importInvoice:'Link uploaded invoice',linkInvoice:'Link invoice',unlinkInvoice:'Unlink invoice',unlockBooking:"Edit customer details",deleteInvoice:"Delete invoice",changePlate:"Update plate and S/N",getBackup:"Download all customers",issueStandalone:'Issue invoice',attachInvoiceCustomer:'Create customer',saveBooking:'Save booking',savePayment:'Add payment',updatePayment:'Edit payment',generateInvoice:'Issue invoice',saveDelivery:'Save delivery',saveSettings:'Save settings',importOrders:'Import orders',uploadDocument:'Upload document',exportPlateBatch:'Export plate numbers'};
  return new Promise((resolve,reject)=>{
    const d=document.createElement('dialog');
    d.setAttribute('aria-label','Confirm action');
    d.innerHTML=`<header class="modal-head"><h2>${titles[name]||'Confirm changes'}</h2></header>
      <form method="dialog"><div class="modal-body">${message?`<p>${esc(message)}</p>`:''}${password?'<label>App password<input type="password" required autocomplete="off" autofocus></label>':message?'':'Proceed with this action?'}</div>
      <footer class="form-actions"><button type="button" class="btn btn-secondary">Cancel</button><button value="ok" class="btn btn-primary">Confirm</button></footer></form>`;
    document.body.append(d);
    d.querySelector('button').onclick=()=>d.close();
    d.onclose=()=>{
      const field=d.querySelector('input');
      if(d.returnValue==='ok') resolve(field?.value);
      else reject(new Error('Action cancelled'));
      if(field)field.value='';
      d.remove();
    };
    d.showModal();
  });
}

function paymentDetails(id){
  const p=state.selected.payments.find(x=>x.PaymentId===id);
  setModal(header('Payment details',state.selected.order.customerName)+`
    <div class="modal-body stack">
      <div class="live-bar">${esc(p.PaymentType)}<strong>${money(p.TotalAmount)}</strong></div>
      <p>${esc(dateText(p.PaymentDate))} ${editedBadge(p.Edited==='Yes')}</p>
      ${p.lines.map(l=>`<div class="row"><span>${esc(l.Mode)}<small>${esc([l.UpiAccount,l.BankName,l.ChequeNumber].filter(Boolean).join(' · '))}</small></span><b>${money(l.Amount)}</b></div>`).join('')}
      <p>${esc(p.Note||'No note')}</p>
    </div><footer class="form-actions"><button class="btn btn-secondary" onclick="closeModal()">Close</button>
      <button class="btn btn-primary" onclick="openEditPayment('${esc(id)}')">${icon('edit')}Edit payment</button></footer>`);
}

function download(data,name,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type}));
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),120000);
}
function saveBatch(rows){
  function workbook(n){
    const book=XLSX.utils.book_new();
    const sheet=XLSX.utils.aoa_to_sheet([['Serial No','Customer ID','Customer Name'],...rows].map(r=>r.slice(0,n)));
    sheet['!cols']=[32,18,40].slice(0,n).map(wch=>({wch}));
    XLSX.utils.book_append_sheet(book,sheet,'Plate Numbers');
    return new Uint8Array(XLSX.write(book,{bookType:'xls',type:'array'}));
  }
  const files={'plates.xls':workbook(1),'plates-customers.xls':workbook(3)};
  const zip=fflate.zipSync(files);
  download(zip,'plates-'+today()+'.zip','application/zip');
  setModal(header('Plate numbers',rows.length+' newly exported')+`<div class="modal-body stack">
    <p>Both XLS files are in the ZIP. If the download was blocked, save the files below before closing.</p>
    ${Object.keys(files).map(name=>`<button class="btn btn-secondary">${icon('download')}${name}</button>`).join('')}</div>`);
  modal.querySelectorAll('.modal-body button').forEach(b=>b.onclick=()=>{
    const name=b.lastChild.textContent;
    download(files[name],name,'application/vnd.ms-excel');
  });
}

function plusDays(date,n){
  const d=new Date(date+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
function dateRange(period,now,from,to){
  const dow=(new Date(now+'T00:00:00Z').getUTCDay()+6)%7;
  const monday=plusDays(now,-dow);
  const shift=n=>{
    const d=new Date(now+'T00:00:00Z'),day=d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth()+n);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    return plusDays(d.toISOString().slice(0,10),Math.min(day,last)-1);
  };
  switch(period){
    case 'Any date':return ['',''];
    case 'Today':return [now,now];
    case 'Overdue':return ['',plusDays(now,-1)];
    case 'This week':return [monday,plusDays(monday,6)];
    case 'Next week':return [plusDays(monday,7),plusDays(monday,13)];
    case 'This month':return [now.slice(0,8)+'01',plusDays(shift(1).slice(0,8)+'01',-1)];
    case 'Next 1 month':return [now,shift(1)];
    case 'Last 1 month':return [shift(-1),now];
    case 'Custom range':return [from,to];
    default:{
      const days=parseInt(period.split(' ')[1],10);
      return period.startsWith('Last')?[plusDays(now,1-days),now]:[now,plusDays(now,days)];
    }
  }
}
function filterPanel(pay=false){
  const saved=(pay?state.paymentCriteria:state.criteria)||{};
  const opts=(label,name,values)=>`<label>${label}<select name="${name}">${values.map(v=>`<option ${v===saved[name]?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
  const dates=['Any date','Today','This week','Next week','Next 7 days','Next 10 days','Next 15 days','Next 1 month','This month','Last 7 days','Last 15 days','Last 1 month','Custom range'];
  return `<details class="card criteria" ${innerWidth>=950||saved.due&&saved.due!=='Any date'||saved.invoice&&saved.invoice!=='all'?'open':''}><summary>Filters &amp; sorting</summary>
    <form id="criteria" class="stack" onchange="${pay?'filterPayments':'filterOrders'}()" onsubmit="return false">
      ${opts(pay?'Payment date':'Expected delivery','due',pay?dates:[...dates,'Overdue'])}
      <div class="stack" id="custom-range" hidden>
        <label>From<input name="from" type="date" value="${esc(saved.from)}"></label>
        <label>Through<input name="to" type="date" value="${esc(saved.to)}"></label>
      </div>
      <small id="range-note" aria-live="polite"></small>
      ${pay?opts('Payment mode','mode',['All modes','Cash','UPI','Cheque'])+opts('Sort by','sort',['Latest first','Oldest first','Highest amount','Lowest amount']):
        opts('Balance due','balance',['Any balance','Above ₹50,000','Unpaid balance','Fully paid'])+
        opts('Voucher','voucher',['All vouchers','Yes','No'])+
        `<label>Invoice status<select name="invoice">
          <option value="all">All invoices</option>
          <option value="issued" ${saved.invoice==='issued'?'selected':''}>Issued</option>
          <option value="unissued" ${saved.invoice==='unissued'?'selected':''}>Not issued</option>
        </select></label>`+
        opts('Status','status',['All orders','Booked','Delivered'])+
        opts('Machine','machine',['All machines',...new Set(state.data.orders.map(o=>o.machine))])+
        opts('Sort by','sort',['Default','Delivery date','Latest delivery','Visit date','Latest visit','Highest balance','Lowest balance','Newest first'])}
      <button type="button" class="link" onclick="${pay?'state.paymentCriteria={};renderPaymentLogsView()':"state.search='';state.criteria={};renderOrders()"}">Clear all</button>
    </form></details>`;
}
function dateTest(f){
  const [start,end]=dateRange(f.due,today(),f.from,f.to);
  const custom=f.due==='Custom range';
  $('custom-range').hidden=!custom;
  const error=custom&&(!start||!end)?'Choose both dates':start&&end&&start>end?'From must be on or before Through':'';
  $('range-note').textContent=error||[start,end].filter(Boolean).map(dateText).join(' – ');
  $('range-note').hidden=f.due==='Any date';
  return d=>!error && (!d||f.due==='Any date'||((!start||d>=start)&&(!end||d<=end)));
}
function byDate(key,dir=1){
  return (a,b)=>a[key]&&b[key]?dir*a[key].localeCompare(b[key]):Number(!a[key])-Number(!b[key]);
}
function applyFilters(items){
  const form=$('criteria'),{invoice,voucher}=form.elements;
  const previous=state.criteria?.invoice||'all';
  if(previous!==invoice.value){
    voucher.value=invoice.value==='all'?'All vouchers':'Yes';
  }else if(voucher.value!=='Yes')invoice.value='all';
  const f=state.criteria=Object.fromEntries(new FormData(form));
  const dateMatches=dateTest(f);
  const candidates=items.filter(o=>{
    if(f.status!=='All orders' && f.status!==o.status) return false;
    if(f.machine!=='All machines' && f.machine!==o.machine) return false;
    if(f.balance==='Above ₹50,000' && o.balanceDue<=50000 || f.balance==='Unpaid balance' && o.balanceDue<=0 || f.balance==='Fully paid' && o.balanceDue>0) return false;
    if(f.due==='Overdue' && o.status==='Delivered') return false;
    if(f.status!=='Delivered' && o.status==='Delivered' && /^(Next|Today)/.test(f.due)) return false;
    return dateMatches(o.expectedDeliveryDate);
  });
  const issued=voucherOrders(candidates,true),unissued=voucherOrders(candidates,false);
  invoice.options[1].textContent='Issued ('+issued.length+')';
  invoice.options[2].textContent='Not issued ('+unissued.length+')';
  const matches=f.invoice==='issued'?issued:f.invoice==='unissued'?unissued:
    candidates.filter(o=>f.voucher==='All vouchers'||f.voucher===o.voucher);
  const sort={'Delivery date':byDate('expectedDeliveryDate'),'Latest delivery':byDate('expectedDeliveryDate',-1),'Visit date':byDate('dateOfVisit'),'Latest visit':byDate('dateOfVisit',-1),'Highest balance':(a,b)=>b.balanceDue-a.balanceDue,'Lowest balance':(a,b)=>a.balanceDue-b.balanceDue,'Newest first':(a,b)=>b.createdAt.localeCompare(a.createdAt)};
  if(sort[f.sort]) matches.sort(sort[f.sort]);
  if(f.due!=='Any date'&&!['Visit date','Latest visit'].includes(f.sort)){
    matches.sort((a,b)=>Number(!a.expectedDeliveryDate)-Number(!b.expectedDeliveryDate));
  }
  items.splice(0,items.length,...matches);
  $('match-count').textContent=items.length+' of '+state.data.orders.length+' orders';
  const undated=matches.filter(o=>!o.expectedDeliveryDate).length;
  if(f.due!=='Any date'&&undated)$('match-count').textContent=(matches.length-undated)+' matching · '+undated+' without a delivery date shown last';
}
function filterPayments(){
  const f=state.paymentCriteria=Object.fromEntries(new FormData($('criteria')));
  const dateMatches=dateTest(f);
  const logs=state.payLogs.filter(p=>dateMatches(p.PaymentDate)&&(f.mode==='All modes'||p.lines.some(l=>l.Mode===f.mode)));
  logs.sort({'Latest first':byDate('PaymentDate',-1),'Oldest first':byDate('PaymentDate'),'Highest amount':(a,b)=>b.TotalAmount-a.TotalAmount,'Lowest amount':(a,b)=>a.TotalAmount-b.TotalAmount}[f.sort]);
  if(f.due!=='Any date')logs.sort((a,b)=>Number(!a.PaymentDate)-Number(!b.PaymentDate));
  $('payment-count').textContent=logs.length+' entries · '+money(logs.reduce((n,p)=>n+Number(p.TotalAmount),0));
  $('filtered-payments').innerHTML=paymentRows(logs)||'<div class="empty">No matching payments.</div>';
}
const localityKey=s=>s.toLowerCase().replace(/[\s().,-]/g,'').replace(/kamp[oa]$/,'kampa').replace('aravalli','arvalli').replace('ahmadabad','ahmedabad');
let lastDirectory;
async function loadDirectory(code){
  if(lastDirectory?.code===code) return lastDirectory.data;
  const response=await fetch('/places/'+code+'.gz');
  if(!response.ok) throw new Error('Directory unavailable');
  let bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes[0]===31 && bytes[1]===139){
    await loadScript('/vendor/fflate.js');
    bytes=fflate.gunzipSync(bytes);
  }
  const data=JSON.parse(new TextDecoder().decode(bytes));
  lastDirectory={code,data};
  return data;
}
let placeIndex,activePlaces;
async function statePlaces(code,index){
  if(activePlaces?.code===code)return activePlaces.promise;
  const promise=buildPlaces(code,index);
  activePlaces={code,promise};
  try{return await promise;}catch(e){if(activePlaces?.promise===promise)activePlaces=null;throw e;}
}
async function buildPlaces(code,[states,prefix]){
  const parts=[...new Set(Object.keys(prefix).filter(p=>prefix[p]===code).map(p=>p.slice(0,2)))];
  const [data,...files]=await Promise.all([loadDirectory(code),...parts.map(p=>fetch('/pins/'+p+'.json').then(r=>r.json()).catch(()=>({})))]);
  const rows=[],areas=new Map(),postal=new Map(),pairs=[];
  for(const [d,area] of Object.entries(data))for(const t of Object.keys(area))pairs.push({d,t,dk:localityKey(d),tk:localityKey(t)});
  function add(d,t,name,pin='',parent=false,alias=''){
    const key=localityKey(name);
    const id=d+'|'+t+'|'+key;
    if(!areas.has(d))areas.set(d,new Set());
    areas.get(d).add(t);
    const codes=postal.get(id)||new Set();
    if(codes.has(pin)||(!pin&&codes.size))return;
    codes.add(pin);postal.set(id,codes);
    rows.push({d,t,name,pin,parent,key,search:key+' '+localityKey(t)+' '+localityKey(d)+' '+localityKey(alias)});
  }
  for(const file of files)for(const [pin,offices] of Object.entries(file)){
    if(prefix[pin.slice(0,3)]!==code)continue;
    for(const [d,t,n] of offices){
      const tk=localityKey(t),dk=localityKey(d);
      const matches=pairs.filter(p=>p.tk===tk);
      const pair=matches.find(p=>p.dk===dk)||(matches.length===1?matches[0]:pairs.find(p=>p.dk===dk&&p.tk===tk+dk));
      add(pair?.d||d,pair?.t||t||'Other',n,pin,false,d);
    }
  }
  for(const [d,area] of Object.entries(data))for(const [t,names] of Object.entries(area))for(const name of names){
    const parent=name.split(' · ')[1];
    const pins=parent&&postal.get(d+'|'+t+'|'+localityKey(parent));
    if(pins?.size===1&&[...pins][0])add(d,t,name,[...pins][0],true);
    else add(d,t,name);
  }
  return {areas,rows};
}
async function places(root,pin,address){
  root.innerHTML=`<details class="place-box"><summary>Browse by district, taluka &amp; village</summary>
    <div class="stack"><label>State<select class="state"></select></label>
    <div class="pair"><label>District<select class="district"></select></label>
    <label>Taluka<select class="taluka"></select></label></div>
    <label>Village / Kampa<select class="village"></select></label></div></details>`;
  const [stateBox,district,taluka,village]=root.querySelectorAll('select');
  const results=document.createElement('div');
  results.className='place-list';
  results.setAttribute('aria-live','polite');
  address.closest('label').after(results);
  address.autocomplete='off';
  const [states,prefix]=await (placeIndex??=fetch('/places/index.json').then(r=>r.json()).catch(e=>{placeIndex=null;throw e;}));
  if(!root.isConnected)return;
  for(const [id,name] of Object.entries(states).sort((a,b)=>a[1].localeCompare(b[1])))stateBox.add(new Option(name,id));
  let rows=[],areas=new Map(),subset=[],timer,request=0;
  function options(box,values,all){
    box.replaceChildren(new Option(all,''));
    [...values].sort().forEach(v=>box.add(new Option(v,v)));
    box.disabled=!values.size;
  }
  function select(r){
    if(!r)return;
    clearTimeout(timer);
    address.value=[...new Set([...r.name.split(' · '),r.t,r.d])].join(', ');
    if(r.pin)pin.value=r.pin;
    else if(pin.value===pin.dataset.auto)pin.value='';
    pin.dataset.auto=r.pin;
    results.replaceChildren();
    if(!r.pin||r.parent){
      const info=document.createElement('small');
      info.textContent=r.parent?'PIN from parent village. Please verify.':'PIN unavailable for this place. Enter or verify it manually.';
      results.append(info);
    }
  }
  function villages(){
    const hasPin=/^\d{6}$/.test(pin.value);
    const local=hasPin?rows.filter(r=>r.pin===pin.value):[];
    subset=taluka.value?rows.filter(r=>r.d===district.value&&r.t===taluka.value):local.filter(r=>!district.value||district.value===r.d);
    subset.sort((a,b)=>a.name.localeCompare(b.name));
    village.replaceChildren(new Option(subset.length?'Choose a village ('+subset.length+')':'Choose a taluka first',''));
    subset.forEach((r,i)=>village.add(new Option(r.name+(r.pin?' · '+r.pin:''),String(i))));
    village.disabled=!subset.length;
  }
  function districts(){
    options(taluka,areas.get(district.value)||new Set(),'All talukas');
    villages();
  }
  function search(){
    results.replaceChildren();
    const q=address.value.trim().toLowerCase();
    const terms=q.split(/[\s,]+/).filter(Boolean).map(localityKey);
    if(q.length<2||!terms.length)return;
    const available=rows.filter(r=>(!district.value||district.value===r.d)&&(!taluka.value||taluka.value===r.t));
    const matches=available.filter(r=>terms.every(w=>r.search.includes(w)));
    const score=r=>(r.key===terms[0]?12:r.key.startsWith(terms[0])?8:r.key.includes(terms[0])?4:0)+(r.pin?1:0)+(r.pin&&r.pin===pin.value?2:0);
    matches.sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name));
    for(const r of matches.slice(0,25)){
      const b=document.createElement('button');
      b.type='button';
      b.innerHTML=`<span>${esc(r.name)}<small>${esc(r.t+' · '+r.d)}</small></span><small class="positive">${esc(r.pin||'Manual PIN')}${r.parent?' *':''}</small>`;
      b.onclick=()=>select(r);
      results.append(b);
    }
  }
  async function changeState(){
    const id=++request;
    rows=[];areas=new Map();
    options(district,new Set(),'Loading…');districts();results.replaceChildren();
    const data=await statePlaces(stateBox.value,[states,prefix]);
    if(id!==request||!root.isConnected)return;
    ({rows,areas}=data);
    options(district,new Set(areas.keys()),'All districts');districts();
    if(document.activeElement===address)search();
  }
  function unavailable(){results.textContent='Directory unavailable. Enter your address manually.';}
  stateBox.onchange=()=>changeState().catch(unavailable);
  district.onchange=()=>{districts();search();};
  taluka.onchange=()=>{villages();search();};
  village.onchange=()=>{if(village.value!=='')select(subset[+village.value]);};
  address.oninput=()=>{
    clearTimeout(timer);
    if(pin.dataset.auto&&pin.value===pin.dataset.auto&&!address.value.trim()){
      pin.value='';pin.dataset.auto='';villages();
    }
    timer=setTimeout(search,140);
  };
  address.onkeydown=e=>{if(e.key==='Escape'&&results.children.length){e.preventDefault();results.replaceChildren();}};
  pin.oninput=()=>{
    const code=pin.value.length===6&&prefix[pin.value.slice(0,3)];
    if(code&&code!==stateBox.value){stateBox.value=code;changeState().catch(unavailable);}
    else villages();
  };
  stateBox.value=prefix[pin.value.slice(0,3)]||'24';
  await changeState();
}
function setupBooking(form){
  const {dateOfVisit,expectedDeliveryDate,pinCode,address}=form.elements;
  if(dateOfVisit && expectedDeliveryDate && state.data.settings.raw.StrictDelivery==='Yes'){
    dateOfVisit.oninput=()=>expectedDeliveryDate.min=dateOfVisit.value?plusDays(dateOfVisit.value,1):'';
    dateOfVisit.oninput();
  }
  const root=$('locations');
  places(root,pinCode,address).catch(()=>{root.textContent='Directory unavailable. Enter address and PIN manually.';});
}

const columns=['customerName','mobile','pinCode','address','machine','dateOfVisit','expectedDeliveryDate','voucher','reference','remarks','totalBill'];
function csvSection(){
  return `<details class="card import"><summary>Import orders from CSV</summary><div class="stack">
    <p>One new customer per row · 1–100 bookings · dates in YYYY-MM-DD. The first five columns are required. Dates and reference follow Customer details settings. Leave the bill blank for the default amount.</p>
    <button class="link" onclick="download(columns.join(',')+'\\r\\n','orders.csv','text/csv')">${icon('download')}CSV template</button>
    <form class="stack" onsubmit="return importCsv(event)"><input type="file" accept=".csv,text/csv" required>
    <button class="btn btn-primary">Import orders</button></form></div></details>`;
}
async function importCsv(event){
  event.preventDefault();
  const file=event.target.querySelector('input').files[0];
  if(file.size>512000) throw new Error('CSV limit is 500 KB');
  await loadScript('/vendor/papaparse.js');
  const result=Papa.parse(await file.text(),{header:true,skipEmptyLines:'greedy',transformHeader:h=>h.trim()});
  if(result.errors.length) throw new Error(result.errors[0].message);
  const fields=result.meta.fields;
  if(fields.some(k=>!columns.includes(k)) || columns.slice(0,5).some(k=>!fields.includes(k))) throw new Error('Use the CSV template headings.');
  const count=await run('importOrders',result.data);
  await refreshApp();
  toast(count+' orders imported');
}

function replaceAsset(key){
  const file=$(key),note=$('status-'+key);
  const pdf=key!=='LogoPNG';
  setModal(header(pdf?'Replace invoice template':'Replace logo')+`<div class="modal-body stack">
    <button class="btn btn-secondary" id="asset-default">Set to default</button>
    <small>${pdf?'Use the built-in invoice layout.':'Remove the uploaded logo. Logos printed in the PDF stay in place.'}</small>
    <button class="btn btn-primary" id="asset-new">Add new</button>
    <small>${pdf?'Choose a fillable PDF up to 2 MB.':'Choose a PNG logo.'} Changes apply when you save Settings.</small>
  </div>`);
  $('asset-default').onclick=()=>{
    file.value='';
    file.dataset.reset='yes';
    note.textContent='Default selected · save to apply';
    closeModal();
  };
  $('asset-new').onclick=()=>{
    closeModal();
    file.click();
  };
}
function assetSelected(file){
  if(!file.files.length)return;
  delete file.dataset.reset;
  $('status-'+file.id).textContent=file.files[0].name+' · save to apply';
}
function toggleInvoiceRequirement(box){
  const required=box.closest('.invoice-option').querySelector('.fld-required');
  required.disabled=!box.checked;
  if(required.disabled)required.checked=false;
}
function settingsExtras(s,fields,cfg,normal=false){
  const current=key=>s[key]||(key==='NormalTemplatePDF'?s.NormalDefaultPDF:'');
  const asset=(key,title,accept)=>`<div class="stack inset asset-choice">
    <b>${title}</b>
    <input type="file" id="${key}" accept="${accept}" hidden onchange="assetSelected(this)">
    <small id="status-${key}">${s[key]?'Custom file':'Default'}</small>
    <div class="row">${current(key)?`<a class="link" target="_blank" rel="noopener" href="/api/file?id=${encodeURIComponent(current(key))}">View current file</a>`:''}
    <button type="button" class="btn btn-secondary btn-sm" onclick="replaceAsset('${key}')">Replace</button></div></div>`;
  return `
    <div class="stack full config">
      <div class="row"><h3>${normal?"Normal bill template":"Invoice template"}</h3><button type="button" class="link" onclick="samplePDF(${normal})">${icon('download')}Sample PDF</button></div>
      ${normal?'<p>Use a separate fillable PDF without plate or serial fields. Numbering is shared. Different taxes? lists each rate in a separate table below the previous one.</p>':''}\n      <p>Upload a fillable PDF with text fields named as shown below. Keep static artwork on the page. Use businessName, businessAddress and logo for the header. Unchecked inputs are hidden. Hidden rates and quantities use saved defaults. Hidden invoice numbers are assigned automatically. Removing the PDF restores the standard invoice.</p>
      <div class="form-grid">${asset(normal?'NormalTemplatePDF':'TemplatePDF','Fillable PDF · up to 2 MB','.pdf')}${normal?'':asset('LogoPNG','Logo · PNG compressed to 150 KB','.png')}</div>
      <h3>Invoice fields</h3>
      <p>Show controls the form and PDF. Required prevents a missing input. Blank optional dates and invoice numbers are assigned automatically. ${normal?'Optional quantity, rate and tax inputs use your defaults if blank.':'A blank rate uses the billing default.'} Booking and bank details come from the customer and settings. Calculated fields are filled automatically. Uncheck PIN to also hide State and PIN.</p>
      <div class="invoice-options">
        <div class="invoice-option"><b>Field</b><b>Show</b><b>Required</b></div>
        ${fields.map(f=>`<div class="invoice-option"><span>${esc(f.label)}<small>${esc(f.key)}</small></span>
          <input type="checkbox" aria-label="Show ${esc(f.label)}" class="${normal?'normal-show':'fld-show'}" data-k="${f.key}" onchange="toggleInvoiceRequirement(this)" ${cfg[f.key].show?'checked':''}>
          <input type="checkbox" aria-label="Require ${esc(f.label)}" class="fld-required" ${cfg[f.key].show?(cfg[f.key].required?'checked':''):'disabled'}>
        </div>`).join('')}</div>
    </div>
`;
}
async function readAssets(){
  const assets={};
  for(const key of ['TemplatePDF','NormalTemplatePDF','LogoPNG']){
    let file=$(key).files[0];
    if($(key).dataset.reset==='yes') assets[key]='';
    if(!file) continue;
    const pdf=key!=='LogoPNG';
    if(!pdf && file.size>150000)file=await shrinkImage(file,true);
    if(file.size>(pdf?2097152:150000)) throw new Error('File too large · '+file.name);
    if(pdf){
      await loadScript('/vendor/pdf-lib.js');
      const doc=await PDFLib.PDFDocument.load(await file.arrayBuffer());
      const fields=doc.getForm().getFields();
      const allowed=[...Object.keys(state.data.settings.templateAliases||{}),'logo','businessName','businessAddress',...state.data.settings.invoiceFields.map(f=>f.key)];
      if(!fields.some(f=>f instanceof PDFLib.PDFTextField && allowed.includes(f.getName()) && f.getName()!=='logo'))
        throw new Error('Use a fillable PDF with named text fields. Download the sample for reference.');
      if(key==='NormalTemplatePDF'){
        const allowedNormal=new Set(['logo','businessName','businessAddress',...state.data.settings.normalFields.map(f=>f.key)]);
        if(fields.some(f=>!allowedNormal.has(state.data.settings.templateAliases[f.getName()]||f.getName())))throw new Error('Upload a normal invoice template without UCC or serial fields.');
      }
      const unknown=fields.filter(f=>!(f instanceof PDFLib.PDFTextField)||!allowed.includes(f.getName()));
      if(unknown.length)throw new Error('Unsupported PDF fields · '+unknown.map(f=>f.getName()).join(', '));
      if(doc.getPages().some(p=>p.getRotation().angle!==0)) throw new Error('Save the template without page rotation.');
    }else{
      const img=await createImageBitmap(file);
      img.close();
    }
    assets[key]=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  return assets;
}
async function samplePDF(normal=false){
  if(normal&&state.data.settings.raw.NormalDefaultPDF){
    return download(await assetBytes(state.data.settings.raw.NormalDefaultPDF),'normal-invoice-template.pdf','application/pdf');
  }
  const sampleFields=normal?state.data.settings.normalFields:state.data.settings.invoiceFields;
  await loadScript('/vendor/pdf-lib.js');
  const doc=await PDFLib.PDFDocument.create(), page=doc.addPage(PDFLib.PageSizes.A4), form=doc.getForm();
  const green=PDFLib.rgb(.02,.38,.2);
  const field=(name,x,y,width,height)=>form.createTextField(name).addToPage(page,{x,y,width,height,borderWidth:0});
  page.drawText('INVOICE',{x:437,y:775,size:24,color:green});
  field('logo',36,735,75,72);
  field('businessName',124,771,296,28);
  field('businessAddress',124,737,296,26);
  sampleFields.forEach(({key,label},i)=>{
    const step=Math.min(40,589/sampleFields.length);
    const y=688-step*i;
    page.drawLine({start:{x:36,y:y+step-7},end:{x:560,y:y+step-7},color:green,thickness:.5});
    page.drawText(label,{x:40,y,size:10,color:green});
    field(key,178,y-4,376,step-3);
  });
  page.drawText('Customer signature                                              Authorised signatory',{x:40,y:60,size:11,color:green});
  download(await doc.save(),'invoice-template.pdf','application/pdf');
}
async function assetBytes(id){
  const response=await fetch('/api/file?id='+encodeURIComponent(id));
  if(!response.ok) throw new Error('Invoice assets changed. Refresh and retry.');
  return response.arrayBuffer();
}
// Use browser text shaping so names and addresses in Gujarati also work.
async function customInvoice(r){
  await loadScript('/vendor/pdf-lib.js');
  const doc=await PDFLib.PDFDocument.load(await assetBytes(r.template));
  const logo=r.logo?await doc.embedPng(await assetBytes(r.logo)):null;
  const form=doc.getForm(), pages=doc.getPages();
  for(const field of form.getFields()){
    const key=field.getName();
    if(!(field instanceof PDFLib.PDFTextField) || !(key==='logo'||Object.hasOwn(r.values,key))) continue;
    for(const widget of field.acroField.getWidgets()){
      const page=pages.find(p=>p.ref===widget.P() || p.node.Annots()?.asArray().some(ref=>doc.context.lookup(ref)===widget.dict));
      if(!page) throw new Error('Missing PDF field page for '+key);
      const {x,y,width,height}=widget.getRectangle();
      if(key==='logo'){
        if(logo){
          const size=logo.scaleToFit(width,height);
          page.drawImage(logo,{...size,x:x+(width-size.width)/2,y:y+(height-size.height)/2});
        }
      }else if(r.values[key]){
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(width*4);canvas.height=Math.ceil(height*4);
        const g=canvas.getContext('2d');
        g.scale(4,4);
        const text=String(r.values[key]).replace(/\s+/g,' ');
        g.font=Math.min(height*.68,key==='businessName'?18:12)+'px Arial, sans-serif';
        g.textBaseline='middle';
        g.fillText(text,1,height/2,width-2);
        page.drawImage(await doc.embedPng(canvas.toDataURL()),{x,y,width,height});
      }
    }
    form.removeField(field);
  }
  const bytes=await doc.save(), name='invoice-'+r.invoiceNumber+'.pdf';
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  setModal(header('Invoice #'+r.invoiceNumber)+`<div class="modal-body"><iframe title="Invoice" src="${url}" style="width:100%;height:60vh;border:none"></iframe></div>
    <footer class="form-actions"><a href="${url}" target="_blank" rel="noopener" class="btn btn-secondary">Open PDF</a>
    <a class="btn btn-primary" href="${url}" download="${esc(name)}">Download PDF</a></footer>`,'print-sheet');
  modal.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
}

function documentLink(doc){
  return doc.Url?.startsWith('https://')?esc(doc.Url):'/api/file?id='+encodeURIComponent(doc.FileId);
}
async function compressDocument(file){
  if(file.type==='application/pdf'){
    try{
      await loadScript('/vendor/pdf-lib.js');
      const doc=await PDFLib.PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
      if(doc.getForm().getFields().some(f=>f instanceof PDFLib.PDFSignature)) return file;
      const bytes=await doc.save({useObjectStreams:true,updateFieldAppearances:false});
      if(bytes.length<file.size) return new File([bytes],file.name,{type:file.type});
    }catch{}
    return file;
  }
  return shrinkImage(file);
}
