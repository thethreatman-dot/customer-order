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
  function mark(page,x,y,w,h){
    if(!logo)return;
    const size=logo.scaleToFit(w,h);
    page.drawImage(logo,{...size,x:x+(w-size.width)/2,y:y+(h-size.height)/2});
  }
  if(r.template){
    const form=doc.getForm(),pages=doc.getPages();
    for(const field of form.getFields()){
      const key=field.getName();
      if(!(field instanceof PDFTextField)||!(key==='logo'||Object.hasOwn(r.values,key)))continue;
      for(const widget of field.acroField.getWidgets()){
        const page=pages.find(p=>p.ref===widget.P()||p.node.Annots()?.asArray().some(ref=>doc.context.lookup(ref)===widget.dict));
        if(!page)throw new Error('Missing page for template field '+key);
        const {x,y,width,height}=widget.getRectangle();
        const size=Math.min(height*.63,key==='businessName'?18:12);
        if(key==='logo')mark(page,x,y,width,height);
        else if(r.values[key])text(page,r.values[key],x+1,y+(height-size*.7)/2,width-2,size);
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
    let y=690;
    for(const field of fields){
      page.drawRectangle({x:36,y:y-12,width:523,height:35,color:rgb(.95,.97,.96)});
      text(page,field.label,46,y,131,10,regular,green);
      text(page,r.values[field.key]||'',185,y,363,12,field.key==='totalBill'?bold:regular);
      y-=40;
    }
    for(const [x,label] of [[36,'Customer signature'],[396,'Authorised signatory']]){
      page.drawLine({start:{x,y:82},end:{x:x+160,y:82},thickness:.65,color:green});
      text(page,label,x,65,159,10);
    }
  }
  doc.setTitle('Invoice '+r.invoiceNumber);
  return Buffer.from(await doc.save());
};
