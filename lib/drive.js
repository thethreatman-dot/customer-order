'use strict';
const {randomUUID}=require('node:crypto');

module.exports=async function uploadDrive(token,customer,name,mime,bytes){
  const signal=AbortSignal.timeout(18000);
  async function request(path,body,type='application/json'){
    const response=await fetch('https://www.googleapis.com/'+path,{
      method:body?'POST':'GET',signal,redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':type},body
    });
    if(!response.ok) throw new Error('Drive upload failed. Check account permissions and storage.');
    return response.json();
  }
  async function folder(parent,title){
    const kind='application/vnd.google-apps.folder';
    const q=`trashed=false and '${parent}' in parents and mimeType='${kind}' and name='${title.replace(/['\\]/g,"\\$&")}' and appProperties has {key='orders' and value='private'}`;
    const found=await request('drive/v3/files?'+new URLSearchParams({q,fields:'files(id)'}));
    if(found.files.length) return found.files[0].id;
    const created=await request('drive/v3/files',JSON.stringify({name:title,parents:[parent],mimeType:kind,appProperties:{orders:'private'}}));
    return created.id;
  }
  const root=await folder('root','Siddharth Agro');
  const parent=await folder(await folder(root,'Customers'),customer);
  const boundary=randomUUID();
  const meta=JSON.stringify({name,parents:[parent]});
  const type=/^[\w.+-]+\/[\w.+-]+$/.test(mime)?mime:'application/octet-stream';
  const data=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`),bytes,Buffer.from(`\r\n--${boundary}--\r\n`)]);
  const file=await request('upload/drive/v3/files?uploadType=multipart',data,'multipart/related; boundary='+boundary);
  return file.id;
};
