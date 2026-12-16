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
async function grouped({doc,text,regular,bold},r,fields,standard,mark){
  const {PageSizes,rgb}=require('pdf-lib');
  const green=rgb(.07,.31,.18),soft=rgb(.93,.96,.94),line=rgb(.79,.84,.8);
  const v=r.values,groups=taxGroups(r.items),enabled=new Set(fields.map(f=>f.key));
  const show=(key,value)=>enabled.has(key)?String(value):'';
  // Keep the branded letterhead, buyer block and signed footer for the standard form.
  let head,foot;
  if(standard){
    await doc.flush();
    const source=doc.getPage(0),{width,height}=source.getSize();
    head=await doc.embedPage(source,{left:0,right:width,bottom:height-302,top:height});
    foot=await doc.embedPage(source,{left:0,right:width,bottom:0,top:223});
  }
  while(doc.getPageCount())doc.removePage(0);
  let page,y;
  const draw=(value,x,w,size=10,strong=false)=>text(page,value,x,y,w,size,strong?bold:regular,strong?green:undefined);
  const row=(xs,values,strong=false)=>{
    values.forEach((val,i)=>draw(val,xs[i],(xs[i+1]||556)-xs[i]-4,9,strong));
  };
  function band(){
    page.drawRectangle({x:38,y:y-6,width:520,height:21,color:soft});
  }
  function start(title){
    page=doc.addPage(PageSizes.A4);
    if(head)page.drawPage(head,{x:0,y:page.getHeight()-302});
    else{
      mark(page,38,738,68,70);
      y=783;draw(v.businessName,114,440,17,true);
      y-=18;draw(v.businessAddress,114,440);
      y-=17;draw(r.cells.B5?.t||'',114,440);
      y=706;band();draw('Tax Invoice (Original)',43,224,12,true);draw(v.invoiceNumber+'    /    '+v.invoiceDate,300,250,11,true);
      y-=34;draw(v.customerName,43,335,12,true);draw(v.mobile,395,150);
      y-=20;draw(v.address,43,505);
      y-=17;draw(v.stateAndPin||v.pinCode,43,505);
    }
    y=head?522:586;
    draw(title,39,415,11,true);
    draw('Page '+doc.getPageCount(),504,55,9,true);
    y-=26;
  }
  const cols=[44,74,278,355,397,475];
  let number=0;
  groups.forEach((g,index)=>{
    const label='Group '+(index+1)+'     '+show('cgstRate','CGST '+g.cgst+'%')+'     '+show('sgstRate','SGST '+g.sgst+'%');
    function table(cont){
      start(label+(cont?'   (continued)':''));
      band();row(cols,['No.','Description of goods','HSN / SAC','Qty','Rate','Amount'],true);
      y-=24;
    }
    table(false);
    for(const a of g.items){
      if(y<98)table(true);
      row(cols,[show('itemNumber',++number),show('machine',a.name),show('hsn',a.hsn),show('quantity',a.quantity),show('rate',money(a.rate)),show('amount',money(a.baseAmount))]);
      page.drawLine({start:{x:38,y:y-6},end:{x:558,y:y-6},color:line,thickness:.5});
      y-=22;
    }
    band();draw('Group '+(index+1)+' subtotal before tax',44,350,10,true);
    draw(show('subtotal',money(g.baseAmount)),475,80,10,true);
    y-=34;
  });
  const summary=[44,155,245,345,450];
  const footer=foot?223:128;
  function summaryHead(){
    band();row(summary,['CGST / SGST','Subtotal','CGST','SGST','With GST'],true);y-=23;
  }
  const space=footer+99+groups.length*19;
  if(y<space)start('Tax summary');
  else if(y>=space+25){draw('Tax summary',39,350,12,true);y-=25;}
  summaryHead();
  groups.forEach((g,i)=>{
    if(y<72||(i===groups.length-1&&y<footer+95)){
      start('Tax summary (continued)');summaryHead();
    }
    const amount=k=>show(k+'Amount',money(g[k+'Amount']));
    row(summary,['#'+(i+1)+'    '+show('cgstRate',g.cgst+'%')+' / '+show('sgstRate',g.sgst+'%'),show('subtotal',money(g.baseAmount)),amount('cgst'),amount('sgst'),show('totalBill',money(g.totalBill))]);
    y-=19;
  });
  band();row(summary,['Grand total (INR)',v.subtotal,v.cgstAmount,v.sgstAmount,v.totalBill],true);
  y-=24;
  draw('Bank details',39,130,10,true);draw(v.accountHolder,151,400);
  y-=15;draw(v.bankAndBranch,39,510);
  y-=15;draw(v.accountNumber?'A/c  '+v.accountNumber:'',39,240);draw(v.ifsc?'IFSC  '+v.ifsc:'',290,250);
  if(foot){
    y-=15;draw(v.amountInWords,39,510,10,true);
    page.drawPage(foot,{x:0,y:0});
  }
  else{
    y=103;draw(v.amountInWords,39,510,10,true);
    y=53;draw('Customer signature',39,200);draw('Authorised signatory',415,140);
  }
}
module.exports={grouped,taxGroups};
