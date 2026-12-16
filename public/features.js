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
  const titles={unlockBooking:"Edit customer details",deleteInvoice:"Delete linked invoice",getBackup:"Download all customers",issueStandalone:'Issue invoice',attachInvoiceCustomer:'Create customer',saveBooking:'Save booking',savePayment:'Add payment',updatePayment:'Edit payment',generateInvoice:'Issue invoice',saveDelivery:'Save delivery',saveSettings:'Save settings',importOrders:'Import orders',uploadDocument:'Upload document',exportPlateBatch:'Export plate numbers'};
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
  return `<details class="card criteria" ${innerWidth>=950||saved.due&&saved.due!=='Any date'?'open':''}><summary>Filters &amp; sorting</summary>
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
        opts('Status','status',['All orders','Booked','Delivered'])+
        opts('Machine','machine',['All machines',...new Set(state.data.orders.map(o=>o.machine))])+
        opts('Sort by','sort',['Default','Delivery date','Latest delivery','Highest balance','Lowest balance','Newest first'])}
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
  return d=>!error && (f.due==='Any date'||(d&&(!start||d>=start)&&(!end||d<=end)));
}
function applyFilters(items){
  const f=state.criteria=Object.fromEntries(new FormData($('criteria')));
  const dateMatches=dateTest(f);
  const matches=items.filter(o=>{
    if(f.voucher!=='All vouchers'&&f.voucher!==o.voucher)return false;
    if(f.status!=='All orders' && f.status!==o.status) return false;
    if(f.machine!=='All machines' && f.machine!==o.machine) return false;
    if(f.balance==='Above ₹50,000' && o.balanceDue<=50000 || f.balance==='Unpaid balance' && o.balanceDue<=0 || f.balance==='Fully paid' && o.balanceDue>0) return false;
    if(f.due==='Overdue' && o.status==='Delivered') return false;
    if(f.status!=='Delivered' && o.status==='Delivered' && /^(Next|Today)/.test(f.due)) return false;
    return dateMatches(o.expectedDeliveryDate);
  });
  const sort={'Delivery date':(a,b)=>a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate),'Latest delivery':(a,b)=>b.expectedDeliveryDate.localeCompare(a.expectedDeliveryDate),'Highest balance':(a,b)=>b.balanceDue-a.balanceDue,'Lowest balance':(a,b)=>a.balanceDue-b.balanceDue,'Newest first':(a,b)=>b.createdAt.localeCompare(a.createdAt)};
  if(sort[f.sort]) matches.sort(sort[f.sort]);
  items.splice(0,items.length,...matches);
  $('match-count').textContent=items.length+' of '+state.data.orders.length+' orders';
}
function filterPayments(){
  const f=state.paymentCriteria=Object.fromEntries(new FormData($('criteria')));
  const dateMatches=dateTest(f);
  const logs=state.payLogs.filter(p=>dateMatches(p.PaymentDate)&&(f.mode==='All modes'||p.lines.some(l=>l.Mode===f.mode)));
  logs.sort({'Latest first':(a,b)=>b.PaymentDate.localeCompare(a.PaymentDate),'Oldest first':(a,b)=>a.PaymentDate.localeCompare(b.PaymentDate),'Highest amount':(a,b)=>b.TotalAmount-a.TotalAmount,'Lowest amount':(a,b)=>a.TotalAmount-b.TotalAmount}[f.sort]);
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
async function places(root,pin,address){
  const [postal,index]=await Promise.all([
    fetch('/pins/'+pin.slice(0,2)+'.json').then(r=>r.json()).then(data=>data[pin]||[]).catch(()=>[]),
    fetch('/places/index.json').then(r=>r.json())
  ]);
  if(!root.isConnected)return;
  const [states,prefix]=index;
  root.innerHTML=`<div class="place-box stack">
    <div class="row"><b>Village / Kampa</b><button type="button" class="link">Search whole state</button></div>
    <label>State<select class="state"></select></label>
    <div class="pair"><label>District<select class="district"></select></label>
    <label>Taluka<select class="taluka"></select></label></div>
    <label>Search village or habitation<input type="search" placeholder="e.g. Kampa, Piplaj…" autocomplete="off"></label>
    <small class="results"></small><div class="place-list"></div>
    <small>Only “PIN match” entries are from the postal list. Check the PIN for other places. You can also type an address below.</small>
  </div>`;
  const [stateBox,district,taluka]=root.querySelectorAll('select');
  const query=root.querySelector('input'),count=root.querySelector('.results'),list=root.querySelector('.place-list');
  const initial=prefix[pin.slice(0,3)]||'24';
  for(const [id,name] of Object.entries(states).sort((a,b)=>a[1].localeCompare(b[1])))stateBox.add(new Option(name,id));
  stateBox.value=initial;
  function options(box,values,all){
    box.replaceChildren(new Option(all+' ('+values.length+')',''));
    values.sort().forEach(v=>box.add(new Option(v,v)));
  }
  let data={},rows=[],suggested=[];
  function refreshResults(){
    const q=localityKey(query.value);
    const matches=rows.filter(r=>!q||r.key.includes(q));
    count.textContent=matches.length+' places · select to add to address';
    list.replaceChildren();
    let offset=0;
    function more(){
      for(const r of matches.slice(offset,offset+30)){
        const b=document.createElement('button');
        b.type='button';
        b.innerHTML=`<span>${esc(r.name)}<small>${esc(r.t+' · '+r.d)}</small></span>${r.pin?'<small class="positive">PIN match</small>':''}`;
        b.onclick=()=>{
          const location=[...new Set([...r.name.split(' · '),r.t,r.d])].join(', ');
          const old=address.value.trim();
          const base=address.dataset.auto && old.endsWith(address.dataset.auto)?old.slice(0,-address.dataset.auto.length).replace(/,\s*$/,''):old;
          if(!base.includes(location)){
            address.value=[base,location].filter(Boolean).join(', ');
            address.dataset.auto=location;
          }
          address.focus();
        };
        list.append(b);
      }
      offset+=30;
      if(matches.length>offset){
        const button=document.createElement('button');
        button.type='button';button.textContent='Show more';button.className='link';
        button.onclick=()=>{button.remove();more();};list.append(button);
      }
    }
    more();
  }
  function collect(){
    rows=[];
    const seen=new Set();
    function add(d,t,name,pin=false){
      const key=localityKey(name);
      const id=d+'|'+t+'|'+key;
      if(!seen.has(id)){
        seen.add(id);
        rows.push({d,t,name,key,pin});
      }
    }
    const allowed=(d,t)=>(!district.value||district.value===d)&&(!taluka.value||taluka.value===t);
    for(const [d,t,name] of suggested)if(allowed(d,t))add(d,t,name,true);
    for(const [d,area] of Object.entries(data))for(const [t,names] of Object.entries(area)){
      if(allowed(d,t))for(const name of names)add(d,t,name);
    }
    refreshResults();
  }
  function chooseDistrict(auto=false){
    const names=district.value?Object.keys(data[district.value]):[];
    options(taluka,names,'All');
    taluka.disabled=!names.length;
    const local=[...new Set(suggested.filter(r=>r[0]===district.value).map(r=>r[1]))];
    if(auto&&local.length===1&&names.includes(local[0]))taluka.value=local[0];
    collect();
  }
  async function changeState(){
    const code=stateBox.value;
    count.textContent='Loading places…';list.replaceChildren();
    district.disabled=taluka.disabled=true;
    suggested=code===initial?postal:[];
    let loaded;
    try{loaded=await loadDirectory(code);}catch{loaded={};}
    if(!root.isConnected||stateBox.value!==code)return;
    data=loaded;
    const districts=Object.keys(data);
    const pairs=districts.flatMap(d=>Object.keys(data[d]).map(t=>[d,t]));
    suggested=suggested.map(([d,t,n])=>{
      const exact=pairs.filter(p=>localityKey(p[1])===localityKey(t));
      const near=exact.find(p=>localityKey(p[0])===localityKey(d))||
        (exact.length===1?exact[0]:pairs.find(p=>localityKey(p[0])===localityKey(d)&&localityKey(p[1])===localityKey(t+d)));
      return [...(near||[d,t]),n];
    });
    options(district,districts,'All');
    district.disabled=false;
    const local=[...new Set(suggested.map(r=>r[0]))];
    if(local.length===1&&districts.includes(local[0]))district.value=local[0];
    chooseDistrict(true);
    if(!districts.length)count.textContent='Village directory unavailable. Try again or enter manually.';
  }
  stateBox.onchange=changeState;
  district.onchange=()=>chooseDistrict();
  taluka.onchange=collect;
  query.oninput=refreshResults;
  query.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
  root.querySelector('.link').onclick=()=>{district.value='';chooseDistrict();query.focus();};
  await changeState();
}
function setupBooking(form){
  const {dateOfVisit,expectedDeliveryDate,pinCode,address}=form.elements;
  if(dateOfVisit && expectedDeliveryDate && state.data.settings.raw.StrictDelivery==='Yes'){
    dateOfVisit.oninput=()=>expectedDeliveryDate.min=dateOfVisit.value?plusDays(dateOfVisit.value,1):'';
    dateOfVisit.oninput();
  }
  const root=$('locations');
  pinCode.oninput=async()=>{
    const pin=pinCode.value.trim();
    root.replaceChildren();
    if(!/^\d{6}$/.test(pin))return;
    const container=document.createElement('div');
    root.append(container);
    container.textContent='Finding villages…';
    try{await places(container,pin,address);}catch{container.textContent='Enter address manually or retry the PIN.';}
  };
  pinCode.oninput();
}

const columns=['customerName','mobile','pinCode','address','machine','dateOfVisit','expectedDeliveryDate','voucher','reference','remarks','totalBill'];
function csvSection(){
  return `<details class="card import"><summary>Import orders from CSV</summary><div class="stack">
    <p>One new customer per row · 1–100 bookings · dates in YYYY-MM-DD. The first seven columns are required. Leave the bill blank for the default amount.</p>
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
  if(fields.some(k=>!columns.includes(k)) || columns.slice(0,7).some(k=>!fields.includes(k))) throw new Error('Use the CSV template headings.');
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
      ${normal?'<p>Use a separate fillable PDF without plate or serial fields. Numbering is shared. Multiple items print on additional itemised pages with individual tax rates.</p>':''}\n      <p>Upload a fillable PDF with text fields named as shown below. Keep static artwork on the page. Use businessName, businessAddress and logo for the header. Untick to leave a value blank. Removing the PDF restores the standard invoice.</p>
      <div class="form-grid">${asset(normal?'NormalTemplatePDF':'TemplatePDF','Fillable PDF · up to 2 MB','.pdf')}${normal?'':asset('LogoPNG','Logo · PNG compressed to 150 KB','.png')}</div>
      <h3>Invoice fields</h3>
      <div class="choices">${fields.map(f=>`<label class="tick"><input type="checkbox" class="${normal?'normal-show':'fld-show'}" data-k="${f.key}" ${cfg[f.key]?.show!==false?'checked':''}><span>${esc(f.label)}<small>${f.key}</small></span></label>`).join('')}</div>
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
