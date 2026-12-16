'use strict';
// Keep the receipt in this dialog only. Nothing is uploaded or written to app storage.
async function customerReceipt(detail=state.selected){
  const {customer:c,order:o}=detail;
  const business=$('brand-name').textContent;
  const visit=o.dateOfVisit?dateText(o.dateOfVisit):'Not recorded';
  const rows=[['Customer ID',c.CustomerId],['Name',c.Name||'Not recorded'],['Mobile',c.Mobile||'Not recorded'],['Date of visit',visit]];
  const message=[business+' · Booking receipt',...rows.map(([k,v])=>k+': '+v),'Please quote your customer ID on your next visit.'].join('\n');
  const digits=(c.Mobile||'').replace(/\D/g,'');
  const phone=digits.length===10?'91'+digits:digits;
  const body=encodeURIComponent(message);
  const sms='sms:'+(phone?'+'+phone:'')+(/iPhone|iPad|iPod/i.test(navigator.userAgent)?'&':'?')+'body='+body;
  setModal(header('Booking receipt',business)+`<div class="modal-body stack">
    <div class="live-bar"><span>Customer ID</span><strong>${esc(c.CustomerId)}</strong></div>
    ${rows.slice(1).map(([k,v])=>`<div class="row"><small>${k}</small><b>${esc(v)}</b></div>`).join('')}
    <small>Send receipt details as a message, or share the PDF from your device. No PDF is saved in the app.</small>
    <div class="pair"><a class="btn btn-secondary" target="_blank" rel="noopener noreferrer" href="https://wa.me/${phone}?text=${body}">WhatsApp</a>
    <a class="btn btn-secondary" href="${sms}">Text message</a></div>
    <button class="btn btn-primary" id="receipt-share" hidden>Share PDF</button>
    <button class="btn btn-secondary" id="receipt-download" disabled>Preparing PDF…</button>
  </div>`);
  const save=$('receipt-download'),share=$('receipt-share');
  try{
    await loadScript('/vendor/pdf-lib.js');
    if(!save.isConnected)return;
    const doc=await PDFLib.PDFDocument.create(),page=doc.addPage([420,330]);
    const green=PDFLib.rgb(.03,.38,.21),black=PDFLib.rgb(.1,.15,.14);
    const font=await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    async function write(value,x,y,width,size,color){
      if(/^[ -~]+$/.test(value)){
        page.drawText(value,{x,y,font,size:Math.min(size,width/font.widthOfTextAtSize(value,1)),color});
        return;
      }
      // Use the device's script shaping for Gujarati and Hindi names.
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      canvas.width=width*4;canvas.height=size*7;
      ctx.font='bold '+size*4+'px sans-serif';
      ctx.fillStyle=color===green?'#086136':'#192622';
      ctx.fillText(value,0,size*5,canvas.width);
      const image=await doc.embedPng(canvas.toDataURL());
      page.drawImage(image,{x,y:y-size/2,width,height:size*1.75});
    }
    await write(business,24,296,372,17,green);
    await write('BOOKING RECEIPT',24,276,360,9,black);
    page.drawRectangle({x:24,y:206,width:372,height:50,color:PDFLib.rgb(.92,.97,.94)});
    for(const [i,[label,value]] of rows.entries()){
      const y=225-i*47;
      await write(label,34,y,100,10,green);
      await write(String(value),139,y,248,i?14:21,black);
    }
    page.drawLine({start:{x:24,y:57},end:{x:396,y:57},color:green,thickness:.6});
    await write('Please quote your customer ID on your next visit.',24,33,370,10,green);
    const data=await doc.save(),name='Receipt-'+c.CustomerId+'.pdf';
    const file=new File([data],name,{type:'application/pdf'});
    save.textContent='Download PDF';save.disabled=false;
    save.onclick=()=>download(data,name,'application/pdf');
    if(navigator.canShare?.({files:[file]})){
      share.hidden=false;
      share.onclick=async()=>{try{await navigator.share({files:[file],title:'Booking receipt'});}catch(e){if(e.name!=='AbortError')toast('Download the PDF and attach it manually.',true);}};
    }
  }catch{save.textContent='Retry PDF';save.disabled=false;save.onclick=()=>customerReceipt(detail);}
}
