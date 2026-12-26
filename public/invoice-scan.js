'use strict';

// Preserve visual rows on fillable forms where all labels precede all values in the PDF stream.
function invoiceRows(items){
  const rows=[];
  for(const item of items.filter(it=>it.str?.trim()).sort((a,b)=>b.transform[5]-a.transform[5])){
    const y=item.transform[5];
    let row=rows.at(-1);
    if(!row||row.y-y>6){row={y,items:[]};rows.push(row);}
    row.items.push(item);
  }
  return rows.map(row=>row.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(i=>i.str.trim()).join(' ')).join('\n');
}
function extractInvoice(text){
  const source=text.replace(/[\t |]+/g,' ').replace(/\r/g,'');
  const get=re=>source.match(re)?.[1]?.trim()||'';
  const invoiceNumber=get(/\b(?:invoice|inv\.?|bill)\s*(?:no\.?|number|#)\s*[:#-]?\s*([a-z0-9][\w./-]*)/i);
  const plateNumber=get(/\b([a-z]{2}\s*\/\s*\d{1,5}\s*\/\s*\d{1,4}\s*\/\s*\d{4}\s*\/\s*\d{1,6})\b/i).replace(/\s/g,'').toUpperCase()||
    get(/\b(?:ucc|plate\s*(?:no\.?|number)?)\s*[:#-]?\s*(\d{1,6})\b/i);
  const serialNumber=get(/\b(?:s\s*\/\s*n|serial\s*(?:no\.?|number)?)\s*[:#-]?\s*([\w./-]*\d[\w.-]*)/i);
  const total=[...source.matchAll(/(?<!\bsub[ -])\b(?:grand\s+total|total(?:\s+(?:amount|with gst|payable))?|net payable)\s*[:=-]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/gi)].at(-1)?.[1].replace(/,/g,'')||'';
  const date=source.match(/\b(?:invoice\s*date|bill\s*date|dated?)\s*[:.-]?\s*(\d{1,4})[ .\/-]+(\d{1,2}|[a-z]{3,9})[ .\/-]+(\d{2,4})/i);
  let invoiceDate='';
  if(date){
    let [,day,m,year]=date;
    if(day.length===4)[year,day]=[day,year];
    if(year.length===2)year='20'+year;
    if(isNaN(+m))m=String('jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m.toLowerCase().slice(0,3))+1);
    const iso=year+'-'+m.padStart(2,'0')+'-'+day.padStart(2,'0');
    if(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso)invoiceDate=iso;
  }
  return {invoiceNumber,invoiceDate,plateNumber,serialNumber,total};
}

// Focus on the bill header and suppress long table borders that break OCR lines.
function scanHeader(surface){
  const canvas=document.createElement('canvas');
  const w=canvas.width=Math.round(surface.width*.52),h=canvas.height=Math.round(surface.height*.27);
  const ctx=canvas.getContext('2d');
  ctx.drawImage(surface,-Math.round(surface.width*.48),-Math.round(surface.height*.10));
  const pixels=ctx.getImageData(0,0,w,h),data=pixels.data;
  const cols=new Uint32Array(w),rows=new Uint32Array(h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(data[(y*w+x)*4]<170){cols[x]++;rows[y]++;}
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(cols[x]>h*.35||rows[y]>w*.40){
      const k=(y*w+x)*4;
      data[k]=data[k+1]=data[k+2]=255;
    }
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}

async function readInvoicePDF(file,canvas,status,signal){
  const root='/vendor/scan/';
  const pdf=await import('/vendor/scan/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc=root+'pdf.worker.min.mjs';
  const data=await file.arrayBuffer();
  signal.throwIfAborted();
  const task=pdf.getDocument({data,isEvalSupported:false,stopAtErrors:false});
  let worker;
  let destroyed=false;
  const cancel=()=>{
    worker?.terminate();
    worker=null;
    if(!destroyed){destroyed=true;task.destroy().catch(()=>{});}
  };
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const doc=await task.promise;
    let all='';
    for(const i of new Set([1,doc.numPages])){
      signal.throwIfAborted();
      const page=await doc.getPage(i);
      const text=invoiceRows((await page.getTextContent()).items);
      const surface=i===1?canvas:document.createElement('canvas');
      const view=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:2050/Math.max(view.width,view.height)});
      surface.width=Math.ceil(viewport.width);
      surface.height=Math.ceil(viewport.height);
      await page.render({canvasContext:surface.getContext('2d'),viewport}).promise;
      signal.throwIfAborted();
      if(i===1)canvas.hidden=false;
      const fields=extractInvoice(text);
      all+='\n'+text;
      if((i===1&&(!fields.invoiceNumber||!fields.invoiceDate||!fields.plateNumber||!fields.serialNumber))||
         (i===doc.numPages&&!fields.total)){
        status.textContent='Reading scan on this device…';
        try{
          await loadScript(root+'tesseract.min.js');
          signal.throwIfAborted();
          worker??=await Tesseract.createWorker('eng',1,{workerPath:root+'worker.min.js',corePath:root+'tesseract-core-lstm.wasm.js',
            langPath:location.origin+root.slice(0,-1),workerBlobURL:false,logger:m=>{
              if(!signal.aborted&&m.status==='recognizing text')status.textContent='Reading scan · '+Math.round(m.progress*100)+'%';
            }});
          signal.throwIfAborted();
          const scan=await worker.recognize(surface,{rotateAuto:true});
          all+='\n'+scan.data.text;
          const result=extractInvoice(all);
          if(i===1&&(!result.invoiceNumber||!result.invoiceDate)){
            await worker.setParameters({tessedit_pageseg_mode:'6'});
            const header=await worker.recognize(scanHeader(surface));
            all+='\n'+header.data.text;
            await worker.setParameters({tessedit_pageseg_mode:'3'});
          }
        }catch{signal.throwIfAborted();}
      }
    }
    return {...extractInvoice(all),rawText:all.trim()};
  }finally{
    signal.removeEventListener('abort',cancel);
    cancel();
  }
}
if(typeof module!=='undefined')module.exports={invoiceRows,extractInvoice};
