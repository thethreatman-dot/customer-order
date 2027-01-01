'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {token}=require('../lib/auth');

test('plate deletion requires the app password, while editing still uses confirmation',async t=>{
  process.env.APP_PASSWORD=require('node:crypto').randomUUID();
  const calls=[];
  const fake=(path,exports)=>{
    const key=require.resolve(path);
    const old=require.cache[key];
    require.cache[key]={exports};
    t.after(()=>{if(old)require.cache[key]=old;else delete require.cache[key];});
  };
  fake('../lib/pool',()=>({}));
  fake('../lib/code',{ensureSchema:async()=>{},execute:async(_,name,args)=>calls.push({name,args})});
  const rpc=require('../api/rpc');
  async function send(action,actionPassword,confirmed=true,name='changePlate'){
    const body={name,args:[{numberId:'test',action}],confirmed,actionPassword};
    let response;
    await rpc({method:'POST',headers:{cookie:'auth='+token()},body},
      {setHeader(){},status(){return this;},json(value){response=value;}});
    return response;
  }
  for(const password of [undefined,'','wrong'])assert.equal((await send('delete',password)).ok,false);
  assert.equal((await send('change',undefined,false)).ok,false);
  assert.equal(calls.length,0);
  assert.equal((await send('delete',process.env.APP_PASSWORD)).ok,true);
  assert.equal((await send('change')).ok,true);
  assert.equal(calls.length,2);
  for(const [name,action] of [['changeInvoiceLink','link'],['changeInvoiceLink','unlink'],['attachInvoiceCustomer','create'],['assignPlate','link'],['unlinkPlate','unlink'],['importInvoice','upload']]){
    for(const password of [undefined,'','wrong'])assert.equal((await send(action,password,true,name)).ok,false);
    assert.equal((await send(action,process.env.APP_PASSWORD,true,name)).ok,true);
  }
  assert.equal((await send('save',undefined,true,'changeBookingAmount')).ok,false);
  assert.equal(calls.length,8);
});
