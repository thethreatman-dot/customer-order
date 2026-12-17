'use strict';
const {PDFDocument, PDFTextField, StandardFonts, rgb, PageSizes, pushGraphicsState, popGraphicsState, translate, scale: transformScale}=require('pdf-lib');
const fs=require('node:fs');
const path=require('node:path');
const fonts=new Map();

function indic(name){
  if(!fonts.has(name)){
    require('regenerator-runtime');
    const kit=require('@pdf-lib/fontkit');
    fonts.set(name,kit.create(fs.readFileSync(path.join(__dirname,'fonts',name+'.woff'))));
  }
  return fonts.get(name);
}

// Shape Indic runs before drawing, including vowel mark offsets.
function runs(value,font){
  const text=String(value).replace(/\s+/g,' ').trim();
  return text.split(/([\u0900-\u097f\u200c\u200d]+|[\u0a80-\u0aff\u200c\u200d]+|₹)/g).filter(Boolean).map(part=>{
    if(!/[\u0900-\u097f\u0a80-\u0aff₹]/.test(part)){
      return {part,width:font.widthOfTextAtSize(part,1)};
    }
    const face=indic(/[\u0a80-\u0aff]/.test(part)?'gujarati':'devanagari');
    const {glyphs,positions}=face.layout(part);
    return {glyphs,positions,units:face.unitsPerEm,width:positions.reduce((n,p)=>n+p.xAdvance,0)/face.unitsPerEm};
  });
}
module.exports=async function invoicePDF(r,fields,asset){
  const doc=r.template?await PDFDocument.load(await asset(r.template)):await PDFDocument.create();
  const logo=r.logo?await doc.embedPng(await asset(r.logo)):null;
  const regular=await doc.embedFont(StandardFonts.Helvetica);
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const green=rgb(.02,.38,.2),black=rgb(.08,.12,.11);
  function text(page,value,x,y,width,size=11,font=regular,color=black){
    const parts=runs(value,font);
    const scale=Math.min(size,width/(parts.reduce((s,p)=>s+p.width,0)||1));
    for(const run of parts){
      if(run.part) page.drawText(run.part,{x,y,size:scale,font,color});
      else{
        let offset=0;
        const k=scale/run.units;
        run.glyphs.forEach((glyph,i)=>{
          const pos=run.positions[i];
          const svg=glyph.path.toSVG();
          if(svg){
            // PDF glyphs point upwards, while drawSvgPath uses a downward Y axis.
            page.pushOperators(pushGraphicsState(),translate(x+(offset+pos.xOffset)*k,y+pos.yOffset*k),transformScale(1,-1));
            page.drawSvgPath(svg,{x:0,y:0,scale:k,color});
            page.pushOperators(popGraphicsState());
          }
          offset+=pos.xAdvance;
        });
      }
      x+=run.width*scale;
    }
  }
  const widthOf=(value,font)=>runs(value,font).reduce((sum,part)=>sum+part.width,0);
  const painter={doc,text,regular,bold,widthOf};
  if(r.records){
    require('./print-lists').backup(painter,r);
    return Buffer.from(await doc.save());
  }
  function mark(page,x,y,w,h){
    if(!logo)return;
    const size=logo.scaleToFit(w,h);
    page.drawImage(logo,{...size,x:x+(w-size.width)/2,y:y+(h-size.height)/2});
  }
  let standard=false;
  const extra=60,split=476;
  let classicPage;
  if(r.template){
    const form=doc.getForm(),pages=doc.getPages();
    if(pages.length===1){
      const widgetY=k=>form.getFieldMaybe(k)?.acroField.getWidgets()[0]?.getRectangle().y;
      standard=Math.abs(pages[0].getWidth()-595)<2&&Math.abs(pages[0].getHeight()-842)<2&&
        (Math.abs(widgetY('machine')-460)<24&&Math.abs(widgetY('amountInWords')-235)<22?'modern':
        !r.normal&&Math.abs(widgetY('machine')-560)<12&&Math.abs(widgetY('amountInWords')-333)<14?'classic':false);
    }
    if(standard==='classic'){
      // Reuse the original artwork at its native size. Only extend the empty ruled strip.
      const source=pages[0],{width,height}=source.getSize();
      const slice=(bottom,top)=>doc.embedPage(source,{left:0,right:width,bottom,top});
      const upper=await slice(split,height),strip=await slice(split-4,split),lower=await slice(0,split);
      classicPage=doc.addPage([width,height]);
      classicPage.drawPage(upper,{x:0,y:split});
      classicPage.drawPage(strip,{x:0,y:split-extra,width,height:extra});
      classicPage.drawPage(lower,{x:0,y:-extra});
    }
    for(const field of form.getFields()){
      const name=field.getName();
      const key=Object.hasOwn(r.aliases||{},name)?r.aliases[name]:name;
      if(!(field instanceof PDFTextField)||!(key==='logo'||Object.hasOwn(r.values,key)))continue;
      for(const widget of field.acroField.getWidgets()){
        const page=pages.find(p=>p.ref===widget.P()||p.node.Annots()?.asArray().some(ref=>doc.context.lookup(ref)===widget.dict));
        if(!page)throw new Error('Missing page for template field '+key);
        const {x,y,width,height}=widget.getRectangle();
        if(key==='logo'){mark(page,x,y,width,height);continue;}
        if(standard==='modern')continue;
        let value=r.values[key];
        if(!value)continue;
        if(key==='invoiceDate' && /^\d{4}-\d\d-\d\d$/.test(value))value=new Date(value+'T00:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
        const strong=['customerName','invoiceNumber','invoiceDate','machine','amount','totalBill','amountInWords','businessName','accountHolder','accountNumber','ifsc','serialNumber','plateNumber'].includes(key);
        const font=strong?bold:regular;
        const limit=({businessName:18,totalBill:15,customerName:12,invoiceNumber:12,invoiceDate:11,machine:11,accountHolder:11})[key]||10;
        const unitWidth=runs(value,font).reduce((n,p)=>n+p.width,0);
        const size=Math.min(height*.68,limit,(width-2)/(unitWidth||1));
        const align=field.getAlignment(), space=width-2-unitWidth*size;
        text(classicPage||page,value,x+1+(align===2?space:align===1?space/2:0),y+(height-size*.7)/2-(classicPage&&y<split?extra:0),width-2,size,font,key==='totalBill'?green:black);
      }
      form.removeField(field);
    }
  }else{
    const page=doc.addPage(PageSizes.A4);
    mark(page,35,730,70,76);
    const left=logo?118:36;
    text(page,r.values.businessName,left,781,420-left,17,bold,green);
    for(const [i,key] of ['B3','B4','B5'].entries())text(page,r.cells[key]?.t||'',left,760-i*15,520-left,10);
    text(page,'INVOICE',449,781,111,23,bold,green);
    let y=693;
    const step=Math.min(40,585/fields.length);
    for(const field of fields){
      page.drawRectangle({x:36,y:y-5,width:523,height:step-2,color:rgb(.95,.97,.96)});
      text(page,field.label,46,y,131,10,regular,green);
      text(page,r.values[field.key]||'',185,y,363,12,field.key==='totalBill'?bold:regular);
      y-=step;
    }
    for(const [x,label] of [[36,'Customer signature'],[396,'Authorised signatory']]){
      page.drawLine({start:{x,y:82},end:{x:x+160,y:82},thickness:.65,color:green});
      text(page,label,x,65,159,10);
    }
  }
  if(classicPage)doc.removePage(0);
  else if(standard||!r.template||r.groupTaxes)await require('./grouped').grouped(painter,r,fields,standard,mark);
  else if(r.items?.length>1)require('./print-lists').items(painter,r,fields);
  doc.catalog.delete(require('pdf-lib').PDFName.of('AcroForm'));
  doc.setTitle('Invoice '+r.invoiceNumber);
  return Buffer.from(await doc.save());
};
