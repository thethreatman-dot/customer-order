'use strict';
function bookingRef(o){
  return o?{orderId:o.orderId,customerId:o.customerId,updatedAt:o.updatedAt}:{};
}
function pickBooking(title,orders,choose,allowFree=false){
  setModal(header(title)+`<div class="modal-body stack">
    <label>Find customer<input id="assign-query" type="search" placeholder="Name, ID, phone, village or reference"></label>
    ${allowFree?'<button class="btn btn-secondary" id="reserve">Keep unlinked for now</button>':''}
    <small>${title==='Upload invoice'?'Voucher Yes bookings without an invoice':'Bookings without an invoice, plate or S/N'}</small>
    <div id="assign-list"></div></div>`);
  const q=$('assign-query'),box=$('assign-list');
  if(allowFree)$('reserve').onclick=()=>choose(null);
  q.oninput=()=>{
    const match=orders.filter(o=>q.value.toLowerCase().trim().split(/\s+/).every(t=>Object.values(o).join(' ').toLowerCase().includes(t)));
    box.innerHTML=match.map(o=>`<button class="item"><span><b>${esc(o.customerName)} · ${esc(o.customerId)}</b>
      <small>${esc([o.mobile,o.machine,o.address,amount(o.totalBill)].filter(Boolean).join(' · '))}</small></span>${icon('chevron_right')}</button>`).join('')||'<p class="empty">No eligible bookings found.</p>';
    box.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>choose(match[i]));
  };
  q.oninput();q.focus();
}
async function choosePlateCustomer(numberId){
  state.data=await run('getBootstrap');
  const free=state.data.freePlates.find(x=>x.NumberId===numberId);
  if(numberId&&!free)throw Error('Plate no longer available. Refresh Reports.');
  pickBooking(free?'Link '+free.PlateNumber:'Add plate no.',state.data.orders.filter(o=>!issued(o)&&!o.plateNumber&&!o.serialNumber),
    o=>plateForm(o,free),!free);
}
function plateForm(o,free){
  const config=state.data.settings.plateOptions;
  const custom=config.mode==='custom',suggestion=state.data.suggestions.plateNumber;
  const reserved=o?state.data.freePlates:[];
  const title=o?o.customerId+' · '+o.customerName:'Keep unlinked in Reports';
  setModal(header('Add plate no.',title)+`<form id="assign-plate"><div class="modal-body stack">
    ${reserved.length?`<label>Plate source<select name="reserved"><option value="">New plate</option>
      ${reserved.map(x=>`<option value="${esc(x.NumberId)}">Unlinked · ${esc(x.PlateNumber)}</option>`).join('')}</select></label>`:''}
    ${input(custom?'Plate No. · last digits':'Next plate no.','plateNumber',custom?'':suggestion,custom?'required inputmode="numeric" pattern="[0-9]{1,6}" maxlength="6"':'readonly')}
    <div class="inset" id="assignment-preview"></div>
    <small>Plate and S/N are reserved together. No invoice will be issued.</small>
    </div>${actions(o?'Link plate':'Save unlinked')}</form>`);
  const form=$('assign-plate'),el=form.elements.plateNumber,select=form.elements.reserved;
  const selected=()=>reserved.find(x=>x.NumberId===select?.value);
  const preview=$('assignment-preview');
  const value=()=>selected()?.PlateNumber||(custom?(Number(el.value)?config.base+displaySerial(el.value):''):el.value);
  function update(){
    el.disabled=el.closest('label').hidden=!!selected();
    preview.textContent=value()?value()+' · S/N '+value().split('/').pop():custom?config.base+'…':'No available plates. Check Settings.';
    form.querySelector('.btn-primary').disabled=!value();
  }
  if(select){select.value=free?.NumberId||'';select.onchange=update;}
  el.oninput=update;
  update();
  if(custom)watchNumber(el,'plate',config.base);
  form.onsubmit=async e=>{
    e.preventDefault();
    const old=selected();
    await run('assignPlate',{...bookingRef(o),numberId:old?.NumberId,from:old?.OrderId,plateNumber:el.value},
      o?'Assign '+value()+' to '+title+'?':'Reserve '+value()+' without a customer?');
    closeModal();await refreshApp();toast(o?'Plate and S/N linked':'Plate reserved');
  };
}
async function unlinkCustomerPlate(id){
  const o=state.data.orders.find(x=>x.orderId===id);
  if(!o||!o.plateNumber||issued(o))throw Error('Refresh this booking first.');
  await run('unlinkPlate',{...bookingRef(o),plateNumber:o.plateNumber},
    'Unlink '+o.plateNumber+' from '+o.customerId+' · '+o.customerName+'? The plate and S/N stay reserved under Reports → Unlinked.');
  await refreshApp();toast('Plate unlinked and reserved');
}
async function chooseInvoiceUpload(){
  state.data=await run('getBootstrap');
  pickBooking('Upload invoice',state.data.orders.filter(o=>!issued(o)&&o.voucher==='Yes'),invoiceUpload);
}
async function invoicePhotoPDF(photo){
  // Re-encode even small photos to apply orientation and remove camera metadata.
  const jpg=await shrinkImage(photo,false,true);
  await loadScript('/vendor/pdf-lib.js');
  const doc=await PDFLib.PDFDocument.create();
  const image=await doc.embedJpg(await jpg.arrayBuffer());
  const [w,h]=PDFLib.PageSizes.A4;
  const page=doc.addPage(image.width>image.height?[h,w]:[w,h]);
  const {width,height}=image.scaleToFit(page.getWidth(),page.getHeight());
  page.drawImage(image,{width,height,x:(page.getWidth()-width)/2,y:(page.getHeight()-height)/2});
  return new File([await doc.save()],'invoice-photo.pdf',{type:'application/pdf'});
}
function invoiceUpload(o){
  if(o.voucher!=='Yes'||issued(o))return toast('Use a Voucher Yes booking without an invoice.',true);
  setModal(header('Upload invoice',o.customerId+' · '+o.customerName)+`<form id="pdf-import"><div class="modal-body stack">
    <div class="inset">${esc(o.machine)} · Booking total ${money(o.totalBill)}
    ${o.plateNumber?`<small>Assigned ${esc(o.plateNumber)} · S/N ${esc(o.serialNumber)}</small>`:''}</div>
    <div class="pair">
      <button type="button" class="btn btn-secondary" id="take-photo">${icon('photo_camera')}Take photo</button>
      <button type="button" class="btn btn-secondary" id="pick-invoice">${icon('upload_file')}Choose file</button>
    </div>
    <input hidden type="file" accept="image/*" capture="environment" name="camera">
    <input hidden type="file" accept="application/pdf,.pdf,image/*" name="pdf">
    <small id="invoice-file">PDF up to 3 MB or one photo. Photos are compressed to 150 KB or less and saved as a PDF.</small>
    <small id="read-status" role="status">Scan or digital PDF. Reading happens on this device.</small>
    <button type="button" class="btn" id="skip-read" hidden>Enter manually</button>
    <canvas hidden id="invoice-preview" style="width:100%;height:auto;border-radius:8px"></canvas>
    <fieldset class="plain-fields stack" id="read-fields" hidden disabled>
      <div class="pair">${input('Invoice no. *','invoiceNumber','','required maxlength="32"')}${input('Invoice date *','invoiceDate','','required','date')}</div>
      ${input('Plate no. / UCC'+(invoiceRequired('plateNumber')?' *':''),'plateNumber','',(invoiceRequired('plateNumber')?'required ':'')+'placeholder="Full UCC or last digits"')}
      <small id="import-plate-note"></small>
      <div class="pair">${input('S/N'+(invoiceRequired('serialNumber')?' *':''),'serialNumber','',invoiceRequired('serialNumber')?'required':'')}
      ${input('PDF total incl. GST *','total','','required min="0.01" step="0.01"','number')}</div>
      <small id="total-match" role="status"></small>
      <details><summary>Text read from PDF</summary><p id="scan-text" style="white-space:pre-wrap;overflow-wrap:anywhere"></p></details>
      <label class="tick"><input name="reviewed" type="checkbox" required>I checked the customer, numbers, date and total against the PDF.</label>
    </fieldset>
    </div>${actions('Link invoice')}</form>`,'wide');
  const form=$('pdf-import'),f=form.elements,preview=$('invoice-preview'),status=$('read-status'),fields=$('read-fields');
  const submit=form.querySelector('.btn-primary'),note=$('import-plate-note'),match=$('total-match');
  submit.disabled=true;
  let controller,selectedFile;
  modal.addEventListener('close',()=>controller?.abort(),{once:true});
  function verify(){
    const same=Number(f.total.value)===Number(o.totalBill);
    match.textContent=same?'Matches booking total':'PDF total must match '+money(o.totalBill)+'. The booking amount will not change.';
    match.className=same?'positive':'negative';
    f.total.setCustomValidity(same?'':match.textContent);
    const raw=f.plateNumber.value.trim().toUpperCase();
    const key=n=>n.replace(/(^|\/)(\d{1,6})$/,(_,a,b)=>a+b.padStart(6,'0'));
    const full=/^\d+$/.test(raw)?state.data.settings.plateOptions.base+raw:raw;
    const conflict=!!raw&&key(full)!==key(o.plateNumber||'')&&numberIndex.plates.includes(key(full));
    note.textContent=conflict?'Plate already assigned or reserved.':full;
    note.className=conflict?'negative':'';
    f.plateNumber.setCustomValidity(conflict?note.textContent:'');
    submit.disabled=!same||conflict||fields.disabled;
  }
  f.total.oninput=f.plateNumber.oninput=verify;
  const skip=$('skip-read');
  function reveal(found){
    skip.hidden=true;
    for(const key of ['invoiceNumber','invoiceDate','plateNumber','serialNumber','total'])f[key].value=found[key]||'';
    $('scan-text').textContent=found.rawText||'No readable text found.';
    if(found.rawText==='')status.textContent='No readable text. Fill the fields manually from the PDF.';
    else if(found.invoiceNumber!==undefined)status.textContent='Review the extracted details. Correct missing or misread fields before linking.';
    fields.disabled=fields.hidden=false;
    watchNumber(f.invoiceNumber,'invoice');f.invoiceNumber.refreshNumber();verify();
  }
  skip.onclick=()=>{
    controller.abort();
    status.textContent='Manual entry. Copy the numbers, date and total from the PDF.';
    reveal({});
    f.invoiceNumber.focus();
  };
  $('take-photo').onclick=()=>f.camera.click();
  $('pick-invoice').onclick=()=>f.pdf.click();
  f.camera.onchange=()=>prepare(f.camera);
  f.pdf.onchange=()=>prepare(f.pdf);
  async function prepare(input){
    const source=input.files[0];
    if(!source)return;
    input.value='';
    selectedFile=null;
    skip.hidden=true;
    controller?.abort();controller=new AbortController();
    const {signal}=controller;
    fields.disabled=fields.hidden=submit.disabled=preview.hidden=true;
    f.reviewed.checked=false;
    const photo=input===f.camera||source.type?.startsWith('image/')||/\.(jpg|jpeg|webp|png|heic|heif)$/i.test(source.name);
    $('invoice-file').textContent=source.name||'Invoice';
    let file=source;
    if(photo){
      status.textContent='Preparing photo…';
      try{file=await invoicePhotoPDF(source);}
      catch(err){
        if(!signal.aborted)status.textContent=err.message||'Choose a different photo or PDF.';
        return;
      }
      if(signal.aborted||!form.isConnected)return;
      $('invoice-file').textContent='Photo converted to PDF · '+Math.ceil(file.size/1000)+' KB';
    }
    if(file.size>3145728){status.textContent='Choose a PDF up to 3 MB.';return;}
    selectedFile=file;
    skip.hidden=false;
    status.textContent='Reading PDF…';
    let found={};
    try{found=await readInvoicePDF(file,preview,status,signal);}
    catch{if(!signal.aborted)status.textContent='Could not read automatically. Check the original PDF and fill the fields manually.';}
    if(signal.aborted||!form.isConnected)return;
    reveal(found);
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(fields.disabled||submit.disabled||!selectedFile)return;
    const file=selectedFile,p=Object.fromEntries(new FormData(form));
    delete p.pdf;
    delete p.camera;
    submit.disabled=f.pdf.disabled=f.camera.disabled=true;
    try{
      const base64=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);
      });
      if(!form.isConnected)return;
      const detail=await run('importInvoice',{...bookingRef(o),...p,base64},
        'Link invoice '+p.invoiceNumber+' to '+o.customerId+' · '+o.customerName+'? The PDF will be saved in Docs. Payments and booking amount stay unchanged.');
      await afterSave(detail,'documents');toast('Invoice linked');
    }finally{f.pdf.disabled=f.camera.disabled=false;verify();}
  };
}