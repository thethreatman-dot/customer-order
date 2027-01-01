const getPool = require('../lib/pool');
const { execute, ensureSchema } = require('../lib/code');
const { authed, secret, token } = require('../lib/auth');
const crypto=require('crypto');

// A short-lived edit grant belongs to one booking. The password never enters booking data or history.
function signature(orderId,expires){
  return crypto.createHmac('sha256',secret()).update(JSON.stringify(['edit-booking',orderId,expires])).digest('hex');
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Normal-Invoice-Layout','2026-12-17');
  if(req.method!=='POST')return res.status(405).json({ok:false,error:'POST only'});
  if(!authed(req))return res.status(401).json({ok:false,error:'Login required'});
  try{
    const {name,args,actionPassword,editGrant,confirmed}=req.body||{};
    const params=Array.isArray(args)?args:[];
    const editing=name==='changeBookingAmount'||(name==='saveBooking'&&!!params[0]?.orderId);
    if(typeof name!=='string'||name==='setupDatabase')throw new Error('Unavailable');
    const deletingPlate=name==='changePlate'&&params[0]?.action==='delete';
    if(deletingPlate||['assignPlate','unlinkPlate','importInvoice','changeInvoiceLink','attachInvoiceCustomer','unlockBooking','deleteCustomer','deleteInvoice'].includes(name)){
      if(actionPassword!==secret())throw new Error('Incorrect app password.');
      if(name==='unlockBooking'){
        const expires=Date.now()+7200000;
        return res.json({ok:true,result:{expires,signature:signature(params[0],expires)}});
      }
    }else if(editing){
      if(!(editGrant?.expires>Date.now())||editGrant.signature!==signature(params[0].orderId,editGrant.expires))
        throw new Error('Reopen Edit Booking to authorize changes.');
    }else if(!/^(get|suggest)/.test(name)&&confirmed!==true){
      throw new Error('Please refresh the app and confirm this action.');
    }
    if(name==='getBootstrap')res.setHeader('Set-Cookie',`auth=${token()}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000`);
    const pool=getPool();
    await ensureSchema(pool);
    const result=await execute(pool,name,params);
    res.status(200).json({ok:true,result});
  }catch(e){res.status(200).json({ok:false,error:e.message||String(e)});}
};
