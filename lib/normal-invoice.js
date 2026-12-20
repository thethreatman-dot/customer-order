'use strict';

// All distances are in PDF points. Plan page breaks before painting so that a
// final item row stays with the totals when a long invoice spills onto a page.
function planTables(groups,room,finalRoom){
  const pages=[];
  let index=0,start=0;
  while(index<groups.length){
    const left=groups.length-index;
    const rows=groups.slice(index).reduce((n,g)=>n+g.items.length,0)-start;
    const step=Math.min(22,Math.floor((finalRoom-left*56)/rows));
    const final=step>=17;
    let space=final?finalRoom:room;
    const tables=[];
    while(index<groups.length&&space>=73){
      const group=groups[index],remaining=group.items.length-start;
      const pitch=final?step:22;
      let count=Math.min(remaining,Math.floor((space-56)/pitch));
      if(!count)break;
      if(!final&&left===1&&count===remaining&&finalRoom>=78){
        // Split a long final table over two pages without orphaning a single line.
        count-=Math.min(Math.floor(remaining/2),Math.floor((finalRoom-56)/22));
      }
      if(!count)break;
      const height=46+pitch*count;
      tables.push({group,start,count,height,pitch,done:count===remaining});
      space-=height+10;
      start+=count;
      if(start<group.items.length)break;
      index++;start=0;
      if(!final&&index===groups.length-1&&finalRoom>=73)break;
    }
    // Spend spare height equally across short tables without crowding the footer.
    for(let i=0;i<tables.length;i++){
      const t=tables[i];
      const extra=Math.min(Math.floor(space/(tables.length-i)),Math.max(0,150+7*(t.count-1)-t.height));
      t.height+=extra;
      space-=extra;
    }
    pages.push(tables);
    if(!final&&index===groups.length)pages.push([]);
  }
  return pages;
}

function normalInvoice({doc,text,regular,bold,widthOf},r,fields,groups,head,foot,mark){
  const {PageSizes,rgb}=require('pdf-lib');
  const forest=rgb(.035,.245,.165),accent=rgb(.03,.385,.23),ink=rgb(.08,.15,.13);
  const muted=rgb(.29,.37,.34),tint=rgb(.93,.962,.943),rule=rgb(.76,.82,.79),white=rgb(1,1,1);
  const v=r.values,enabled=new Set(fields.map(f=>f.key));
  const fmt=n=>Number(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const left=38,right=557,W=right-left,top=604,floor=foot?218:101;
  const bank=!!(v.accountHolder||v.bankAndBranch||v.accountNumber||v.ifsc);
  const taxKeys=['subtotal','cgstRate','cgstAmount','sgstRate','sgstAmount','totalBill'];
  const showTaxes=taxKeys.some(key=>enabled.has(key));
  const endHeight=(bank?62:0)+(v.amountInWords?40:0)+(v.totalBill?33:0)+9;
  const summaryRows=showTaxes?groups.length:0;
  const summaryHeight=endHeight+(showTaxes?20+summaryRows*18:0);
  const pages=planTables(groups,top-63,top-floor-summaryHeight);
  const allPages=[];
  let page;
  function write(value,x,y,w,size=10,font=regular,color=ink,align='left'){
    if(value==null||value==='')return;
    const str=String(value),measured=widthOf(str,font);
    const actual=Math.min(size,w/(measured||1)),gap=Math.max(0,w-actual*measured);
    text(page,str,x+(align==='right'?gap:align==='center'?gap/2:0),y,w,actual,font,color);
  }
  const end=(s,x,y,w,size=10,font=regular,color=ink)=>write(s,x,y,w,size,font,color,'right');
  const line=(x,y,x2,y2,color=rule,thickness=.55)=>page.drawLine({start:{x,y},end:{x:x2,y:y2},color,thickness});
  const fill=(x,y,w,h,color)=>page.drawRectangle({x,y,width:w,height:h,color});
  function label(s,x,y,w){write(s,x,y,w,8,bold,accent);}
  function newPage(){
    page=doc.addPage(PageSizes.A4);
    allPages.push(page);
    if(head)page.drawPage(head,{x:0,y:page.getHeight()-head.height});
    else{
      mark(page,left,730,70,68);
      write(v.businessName,118,782,438,18,bold,forest);
      write(v.businessAddress,118,761,438);
      write(r.cells.B5?.t,118,742,438);
      line(left,705,right,705,forest,1);
    }
    label('BILL TO',left,684,120);
    let y=665;
    if(v.customerName){write(v.customerName,left,y,300,14,bold);y-=15;}
    const location=[v.address,v.stateAndPin||v.pinCode].filter(Boolean).join('  •  ');
    if(location){
      const words=location.split(' ');
      let first=words.shift();
      while(words.length&&widthOf(first+' '+words[0],regular)*10<297)first+=' '+words.shift();
      write(first,left,y,298);y-=13;
      if(words.length){write(words.join(' '),left,y,298);y-=13;}
    }
    if(v.customerGstin&&enabled.has('customerGstin')){
      write('Customer GSTIN:',left,y,86,10,regular,muted);
      write(v.customerGstin,left+85,y,210,10,bold);
      y-=13;
    }
    if(v.mobile)write('Mobile   '+v.mobile,left,y,295,10,regular,muted);
    line(352,617,352,691);
    write('Tax Invoice',370,674,122,18,bold,forest);
    fill(493,672,64,16,tint);
    write('ORIGINAL',493,677,64,8,bold,forest,'center');
    if(v.invoiceNumber){
      write('Invoice no.',370,648,66,10,regular,muted);
      end(v.invoiceNumber,437,648,120,13,bold);
    }
    if(v.invoiceDate){
      write('Invoice date',370,629,69,10,regular,muted);
      end(new Date(v.invoiceDate+'T00:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}),440,629,117,11,bold);
    }
  }
  function columns(spec){
    const cols=spec.filter(([key])=>enabled.has(key));
    let x=left,extra=W-cols.reduce((n,c)=>n+c[2],0);
    const expand=cols.find(c=>c[0]==='machine')||cols[0];
    return cols.map(c=>{
      const w=c[2]+(c===expand?extra:0),col={key:c[0],title:c[1],align:c[3],x,w};
      x+=w;return col;
    });
  }
  const cols=columns([['itemNumber','No.',32,'center'],['machine','Description of goods',165,'left'],
    ['hsn','HSN / SAC',66,'center'],['quantity','Qty',43,'right'],['rate','Unit rate',91,'right'],['amount','Amount',103,'right']]);
  function table(t,y,offset){
    const g=t.group,bottom=y-t.height;
    fill(left,y-23,W,23,forest);
    for(const c of cols){
      write(c.title,c.x+7,y-15,c.w-14,9,bold,white,c.align);
      line(c.x,y-23,c.x,bottom+23);
    }
    line(right,y-23,right,bottom+23);
    for(let i=0;i<t.count;i++){
      const a=g.items[t.start+i],baseline=y-23-t.pitch*(i+.5)-3.4;
      const values={itemNumber:offset+i+1,machine:a.name,hsn:a.hsn,quantity:a.quantity,rate:fmt(a.rate),amount:fmt(a.baseAmount)};
      for(const c of cols){
        const strong=c.key==='machine'||c.key==='amount';
        write(values[c.key],c.x+7,baseline,c.w-14,10,strong?bold:regular,ink,c.align);
      }
      if(i<t.count-1){const divider=y-23-t.pitch*(i+1);line(left,divider,right,divider);}
    }
    fill(left,bottom,W,23,tint);
    line(left,bottom+23,right,bottom+23);
    const rates=[enabled.has('cgstRate')&&'CGST '+g.cgst+'%',enabled.has('sgstRate')&&'SGST '+g.sgst+'%'].filter(Boolean);
    write(rates.join('    /    '),left+8,bottom+8,245,9,bold,forest);
    if(t.done&&enabled.has('subtotal')){
      end('Subtotal',310,bottom+8,137,10,bold,forest);
      end(fmt(g.baseAmount),451,bottom+8,99,11,bold,forest);
    }else if(!t.done)end('Continued',400,bottom+8,150,9,bold,forest);
    return bottom-10;
  }
  let position=0,y;
  pages.forEach((tables,i)=>{
    newPage();
    y=top;
    for(const t of tables){y=table(t,y,position);position+=t.count;}
    if(i<pages.length-1)end('Continued on next page',360,43,197,9,regular,muted);
  });
  const taxCols=columns([['subtotal','Taxable amount',105,'right'],['cgstRate','CGST %',67,'right'],['cgstAmount','CGST',87,'right'],
    ['sgstRate','SGST %',67,'right'],['sgstAmount','SGST',87,'right'],['totalBill','With GST',106,'right']]);
  function taxHeader(){
    for(const c of taxCols)end(c.title,c.x+5,y-12,c.w-11,9,bold,muted);
    line(left,y-18,right,y-18);
    y-=20;
  }
  if(showTaxes){
    taxHeader();
    groups.forEach((g,i)=>{
      if(y<78||(i===groups.length-1&&y<floor+endHeight+18)){
        newPage();y=top;taxHeader();
      }
      const a={subtotal:fmt(g.baseAmount),cgstRate:g.cgst+'%',cgstAmount:fmt(g.cgstAmount),sgstRate:g.sgst+'%',sgstAmount:fmt(g.sgstAmount),totalBill:fmt(g.totalBill)};
      for(const c of taxCols)end(a[c.key],c.x+5,y-12,c.w-11,10,c.key==='totalBill'?bold:regular);
      y-=18;
    });
  }
  if(v.totalBill){
    fill(left,y-32,W,30,tint);
    fill(left,y-32,3,30,accent);
    write('Grand total',left+10,y-22,190,13,bold,forest);
    end('₹ '+v.totalBill,258,y-23,291,17,bold,forest);
    y-=33;
  }
  if(v.amountInWords){
    label('AMOUNT IN WORDS',left,y-14,180);
    write(v.amountInWords,left,y-30,W,12,bold);
    y-=40;
  }
  if(bank){
    line(left,y,right,y);
    label('BANK DETAILS',left,y-14,150);
    const pairs=[['Account holder',v.accountHolder],['Bank / branch',v.bankAndBranch],['Account no.',v.accountNumber],['IFSC',v.ifsc]].filter(pair=>pair[1]);
    let row=0;
    for(const [title,value] of pairs){
      const side=title==='IFSC'||title==='Account no.';
      const x=side?362:left;
      const base=side?y-(title==='IFSC'?47:30):y-30-17*row++;
      write(title,x,base,side?64:78,9,regular,muted);
      write(value,x+(side?68:82),base,side?127:226,10,bold);
    }
    line(left,y-59,right,y-59);
  }
  if(foot)page.drawPage(foot,{x:0,y:0});
  else{
    write('Customer signature',left,55,200);
    end('Authorised signatory',370,55,187);
  }
  if(allPages.length>1)allPages.forEach((p,i)=>{
    page=p;end('Page '+(i+1)+'/'+allPages.length,400,20,157,9,regular,muted);
  });
}
module.exports={normalInvoice,planTables};
