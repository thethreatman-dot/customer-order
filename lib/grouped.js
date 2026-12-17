'use strict';
const money=n=>n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
function taxGroups(items){
  const groups=new Map();
  for(const item of items){
    const {cgst,sgst}=item,key=cgst+'/'+sgst;
    if(!groups.has(key))groups.set(key,{cgst,sgst,items:[],baseAmount:0,cgstAmount:0,sgstAmount:0,totalBill:0});
    const g=groups.get(key);
    g.items.push(item);
    for(const k of ['baseAmount','cgstAmount','sgstAmount','totalBill'])g[k]=Math.round((g[k]+item[k])*100)/100;
  }
  return [...groups.values()];
}
// Reserve the totals and footer first. Use spare space for a taller item area.
function tableLayout(counts,available){
  const natural=counts.map(n=>46+22*n);
  const desired=counts.map((n,i)=>Math.max(natural[i],148+8*(n-1)));
  const sum=xs=>xs.reduce((a,b)=>a+b,0);
  const spare=available-sum(natural)-10*counts.length;
  if(spare<0)return desired;
  const scale=Math.min(1,spare/Math.max(1,sum(desired)-sum(natural)));
  return natural.map((h,i)=>h+Math.floor((desired[i]-h)*scale));
}
async function grouped(painter,r,fields,standard,mark){
  const {doc,text,regular,bold}=painter;
  const {PageSizes,rgb}=require('pdf-lib');
  const green=rgb(.03,.31,.17),soft=rgb(.93,.966,.945),line=rgb(.68,.76,.71);
  const v=r.values,enabled=new Set(fields.map(f=>f.key));
  const show=(key,value)=>enabled.has(key)?String(value??''):'';
  const groups=r.items?taxGroups(r.items):[{items:[v],subtotal:v.subtotal}];
  let head,foot;
  if(standard){
    await doc.flush();
    const source=doc.getPage(0),{width,height}=source.getSize();
    head=await doc.embedPage(source,{left:0,right:width,bottom:height-140,top:height});
    foot=await doc.embedPage(source,{left:0,right:width,bottom:0,top:218});
  }
  while(doc.getPageCount())doc.removePage(0);
  if(r.normal&&r.items?.length){
    return require('./normal-invoice').normalInvoice(painter,r,fields,groups,head,foot,mark);
  }
  let page;
  const draw=(value,x,y,w,size=10,strong=false,color)=>text(page,value||'',x,y,w,size,strong?bold:regular,color);
  const box=(x,y,w,h,fill)=>page.drawRectangle({x,y,width:w,height:h,borderColor:line,borderWidth:.55,...(fill?{color:fill}:{color:undefined})});
  const rule=(x,y,x2,y2)=>page.drawLine({start:{x,y},end:{x:x2,y:y2},color:line,thickness:.55});
  function start(){
    page=doc.addPage(PageSizes.A4);
    if(head)page.drawPage(head,{x:0,y:page.getHeight()-head.height});
    else{
      mark(page,36,728,72,75);
      draw(v.businessName,115,777,440,18,true,green);
      draw(v.businessAddress,115,758,440);
      draw(r.cells.B5?.t,115,740,440);
    }
    box(36,682,523,20,soft);
    draw('Details of receiver (Billed to)',43,689,270,10,true,green);
    draw('TAX INVOICE / ORIGINAL',350,689,202,10,true,green);
    box(36,609,523,73);rule(340,609,340,702);
    draw(v.customerName,43,666,289,12,true);
    draw(v.address,43,649,289);
    draw(v.stateAndPin||v.pinCode,43,633,289);
    if(v.mobile)draw('Mobile   '+v.mobile,43,617,289);
    if(v.invoiceNumber){draw('Invoice no.',349,665,80);draw(v.invoiceNumber,427,665,122,12,true);}
    if(v.invoiceDate){draw('Invoice date',349,645,78);draw(new Date(v.invoiceDate+'T00:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}),427,645,122,11,true);}
    if(v.customerId&&((!v.serialNumber&&!v.plateNumber)))draw('Customer ID   '+v.customerId,349,623,198);
    if(v.serialNumber)draw('S/N   '+v.serialNumber,349,631,195,9);
    if(v.plateNumber)draw('UCC   '+v.plateNumber,349,615,195,9,true);
  }
  const floor=foot?220:103;
  const summaryHeight=162+groups.length*17;
  const top=598;
  function table(g,rows,top,bottom,first,done){
    const x=36,w=523;
    const cols=[0,33,227,299,349,430,w];
    const headers=['No.','Description of goods','HSN / SAC','Qty','Rate','Amount'];
    function row(values,y,strong,size){
      values.forEach((value,i)=>draw(value,x+cols[i]+4,y,cols[i+1]-cols[i]-8,size,strong,strong?green:undefined));
    }
    box(x,top-22,w,22,soft);
    row(headers,top-15,true,10);
    box(x,bottom+22,w,top-bottom-44);
    for(const pos of cols.slice(1,-1))rule(x+pos,bottom+22,x+pos,top);
    rows.forEach((a,i)=>{
      const y=top-39-i*22;
      const qty=show('quantity',a.quantity),rate=r.items?show('rate',money(a.rate)):v.rate;
      const amount=r.items?show('amount',money(a.baseAmount)):v.amount;
      const name=r.items?show('machine',a.name):v.machine;
      const hsn=show('hsn',a.hsn);
      row([show('itemNumber',first+i+1),name,hsn,qty,rate,amount],y,false,10);
      if(i+1<rows.length)rule(x,y-7,x+w,y-7);
    });
    box(x,bottom,w,22,soft);
    const rates=r.items?[show('cgstRate',g.cgst+'%'),show('sgstRate',g.sgst+'%')].filter(Boolean).join(' + '):'';
    draw(done?'Subtotal  '+rates:'Continued',x+5,bottom+7,w-95,10,true,green);
    if(done)draw(r.items?show('subtotal',money(g.baseAmount)):v.subtotal,x+w-86,bottom+7,82,10,true,green);
  }
  let cursor=top,first=0;
  start();
  const margin=72;
  const heights=tableLayout(groups.map(g=>g.items.length),top-floor-summaryHeight);
  for(const [index,g] of groups.entries()){
    let offset=0;
    while(offset<g.items.length){
      const remaining=g.items.length-offset;
      const height=offset?tableLayout([remaining],top-floor-summaryHeight)[0]:heights[index];
      if(cursor<margin+Math.min(height,top-margin)){start();cursor=top;}
      const count=Math.min(remaining,Math.floor((cursor-margin-46)/22));
      const bottom=cursor-(count===remaining?height:46+count*22);
      table(g,g.items.slice(offset,offset+count),cursor,bottom,first,count===remaining);
      offset+=count;
      first+=count;
      cursor=bottom-10;
    }
  }
  if(cursor<floor+summaryHeight){start();cursor=top;}
  let y=cursor;
  function summaryHeader(){
    box(36,y-20,523,20,soft);
    ['CGST / SGST','Subtotal','CGST','SGST','With GST'].forEach((h,i)=>draw(h,[43,170,270,366,461][i],y-14,90,9,true,green));
    y-=20;
  }
  summaryHeader();
  groups.forEach((g,i)=>{
    if(y<76||(i===groups.length-1&&y<floor+159)){start();y=top;summaryHeader();}
    const values=r.items?[[show('cgstRate',g.cgst+'%'),show('sgstRate',g.sgst+'%')].filter(Boolean).join(' / '),show('subtotal',money(g.baseAmount)),show('cgstAmount',money(g.cgstAmount)),show('sgstAmount',money(g.sgstAmount)),show('totalBill',money(g.totalBill))]:
      [[v.cgstRate,v.sgstRate].filter(Boolean).map(t=>t.replace(/[A-Z ()]/g,'')).join(' / '),v.subtotal,v.cgstAmount,v.sgstAmount,v.totalBill];
    values.forEach((value,j)=>draw(value,[43,170,270,366,461][j],y-12,91,10));
    y-=17;
  });
  rule(36,y,559,y);
  if(v.totalPaid)draw('Paid   '+v.totalPaid,43,y-18,127,10,true);
  if(v.balanceDue)draw('Due   '+v.balanceDue,177,y-18,128,10,true);
  if(v.totalBill){
    draw('Grand total',317,y-20,100,13,true,green);
    draw('₹ '+v.totalBill,418,y-20,137,16,true,green);
  }
  y-=30;
  if(v.amountInWords){
    draw('AMOUNT IN WORDS',40,y-10,180,8,true,green);
    draw(v.amountInWords,40,y-28,515,12,true);
  }
  y-=38;
  if(v.accountHolder||v.bankAndBranch||v.accountNumber||v.ifsc){
    box(36,y-66,523,66,soft);
    draw('BANK DETAILS',44,y-14,119,9,true,green);
    draw(v.accountHolder,160,y-14,388,10,true);
    draw(v.bankAndBranch,44,y-31,505,10);
    rule(44,y-39,551,y-39);
    if(v.accountNumber)draw('Account no.   '+v.accountNumber,44,y-55,253,10,true);
    if(v.ifsc)draw('IFSC   '+v.ifsc,320,y-55,228,10,true);
  }
  if(foot)page.drawPage(foot,{x:0,y:0});
  else{draw('Customer signature',39,55,200);draw('Authorised signatory',400,55,150);}
  const pages=doc.getPages();
  if(pages.length>1)pages.forEach((p,i)=>text(p,'Page '+(i+1)+'/'+pages.length,489,19,70,9,regular,green));
}
module.exports={grouped,taxGroups,tableLayout};
