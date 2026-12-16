'use strict';
const {rgb,PageSizes}=require('pdf-lib');
const tint=rgb(.92,.97,.94),ink=rgb(.03,.34,.2),grey=rgb(.28,.35,.33);
const fmt=n=>Number(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const date=x=>x||'-';
function band(page,y,height){
  page.drawRectangle({x:26,y,width:543,height,color:tint});
}

function items({doc,text,regular,bold},r,fields){
  const visible=new Set(fields.map(f=>f.key));
  const show=(k,x)=>visible.has(k)?String(x):'';
  const count=Math.ceil(r.items.length/12);
  for(let sheet=0;sheet<count;sheet++){
    const page=doc.addPage(PageSizes.A4);
    text(page,'Item details',30,792,225,20,bold,ink);
    text(page,'Invoice '+r.values.invoiceNumber+'   /   '+r.values.invoiceDate,300,793,265,11,bold);
    text(page,r.values.customerName,30,765,370,12);
    text(page,'INR     •     Sheet '+(sheet+1)+' of '+count,447,765,115,9,regular,grey);
    const xs=[32,78,158,246,350,457,564];
    function row(y,labels,font=regular,size=10,color){
      labels.forEach((v,i)=>text(page,v,xs[i],y,xs[i+1]-xs[i]-6,size,font,color));
    }
    band(page,727,23);
    row(735,['Qty','Unit rate','Taxable','CGST','SGST','Line total'],bold,9,ink);
    r.items.slice(sheet*12,sheet*12+12).forEach((a,i)=>{
      const y=706-i*52;
      text(page,show('itemNumber',sheet*12+i+1)+'   '+show('machine',a.name),32,y,389,11,bold);
      text(page,show('hsn','HSN / SAC  '+a.hsn),433,y,130,9,regular,grey);
      const tax=k=>[show(k+'Rate',a[k]+'%'),show(k+'Amount',fmt(a[k+'Amount']))].filter(Boolean).join('  /  ');
      row(y-18,[show('quantity',a.quantity),show('rate',fmt(a.rate)),show('amount',fmt(a.baseAmount)),tax('cgst'),tax('sgst'),show('totalBill',fmt(a.totalBill))]);
      page.drawLine({start:{x:27,y:y-29},end:{x:568,y:y-29},color:tint,thickness:1});
    });
    if(sheet===count-1){
      band(page,54,28);
      row(65,['Total','',r.values.subtotal,r.values.cgstAmount,r.values.sgstAmount,r.values.totalBill],bold,10,ink);
    }else text(page,'Continued on next page',32,65,320,10,bold,ink);
  }
}

function backup({doc,text,regular,bold},r){
  const overflow=[];
  let page;
  function start(){
    page=doc.addPage(PageSizes.A4);
    text(page,r.title||'Customer records',26,808,303,14,bold,ink);
    text(page,'CUSTOMERS   /   '+r.records.length+'    •    '+r.date+'    •    '+doc.getPageCount(),360,809,208,9,bold,grey);
    text(page,'Private  •  Amounts in INR  •  Dates in YYYY-MM-DD  •  Times in UTC  •  Invoices and files excluded',26,20,543,8,regular,grey);
  }
  function card(index,title,lines){
    if(index%3===0)start();
    const top=766-index%3*253;
    band(page,top,24);
    text(page,title,33,top+8,530,11,bold,ink);
    lines.forEach(([line,strong],i)=>text(page,line,33,top-14-i*11.6,530,8.8,strong?bold:regular,strong?ink:undefined));
  }
  function stamps(x){
    return ['CreatedAt','UpdatedAt','EditedAt','DeliveryEditedAt'].filter(k=>x[k]).map(k=>k.replace('At','')+' '+x[k].replace('T',' ').replace(/\.\d+Z$/,'')).join('   /   ');
  }
  if(!r.records.length){start();text(page,'No customers',26,759,400,12);}
  r.records.forEach(({c,orders},index)=>{
    const title=[c.CustomerId,c.Name,c.Mobile].filter(Boolean).join('    /    ');
    const lines=[];
    function add(value,strong=false){
      const chunks=Array.from(String(value).replace(/\s+/g,' ').trim());
      while(chunks.length){
        let end=Math.min(chunks.length,108);
        if(end<chunks.length){
          const space=chunks.slice(0,end).lastIndexOf(' ');
          if(space>55)end=space+1;
        }
        lines.push([chunks.splice(0,end).join(''),strong]);
      }
    }
    add('Address   '+[c.Address,c.PinCode].filter(Boolean).join('  ')+'     •     Reference   '+date(c.Reference));
    add('Customer   '+stamps(c));
    for(const {o,totals:t,payments,handover} of orders){
      add([o.OrderId,o.Machine,o.Status,'Voucher '+o.Voucher,'Invoice handed over '+date(handover)].join('   /   '),true);
      add('Visit   '+date(o.DateOfVisit)+'     •     Expected   '+date(o.ExpectedDeliveryDate)+'     •     Delivered   '+date(o.DeliveryDate));
      add('Plate   '+date(o.PlateNumber)+'     •     Serial   '+date(o.SerialNumber)+'     •     HSN   '+date(t.hsn));
      add('Booking   '+stamps(o));
      if(o.Remarks)add('Booking notes   '+o.Remarks);
      if(o.DeliveryRemarks)add('Delivery notes   '+o.DeliveryRemarks);
      add('Base '+fmt(t.baseAmount)+'    CGST '+t.cgst+'%  '+fmt(t.cgstAmount)+'    SGST '+t.sgst+'%  '+fmt(t.sgstAmount)+'    Bill '+fmt(t.totalBill));
      add('Advance '+fmt(t.advanceInitial)+'    Other '+fmt(t.otherPayments)+'    Delivery '+fmt(t.deliveryPayment)+'    Paid '+fmt(t.totalPaid)+'    Due '+fmt(t.balanceDue),true);
      for(const p of payments){
        add([p.PaymentDate,p.PaymentType,fmt(p.TotalAmount),p.PaymentId].join('    /    '),true);
        add(p.lines.map(l=>[l.Mode,fmt(l.Amount),l.UpiAccount,l.BankName,l.ChequeNumber].filter(Boolean).join(' ')).join('  +  '));
        if(p.Note)add('Note   '+p.Note);
        add(stamps(p));
      }
    }
    const chunks=[];
    while(lines.length>18)chunks.push(lines.splice(0,17));
    chunks.push(lines);
    const extra=overflow.length;
    chunks.forEach((part,n)=>{
      if(n<chunks.length-1)part.push(['Continued in supplement '+(extra+n+1)+' at the end of this PDF',true]);
      if(!n)card(index,title,part);
      else overflow.push(['Supplement '+(extra+n)+'    /    '+title,part]);
    });
  });
  overflow.forEach(([title,lines],i)=>card(i,title,lines));
  doc.setTitle('Customer records '+r.date);
}
module.exports={items,backup};
