'use strict';
function reportView(data,view){
  const types=new Map(data.invoices.map(x=>[x.OrderId,x.CustomerId?'Added customer':x.Source==='Normal bill'?'Normal bill':'Subsidy bill']));
  const categories=['Added customer','Subsidy bill','Normal bill'];
  function select(rows){
    const tagged=rows.map(x=>({...x,type:x.CustomerId?'Added customer':types.get(x.OrderId)||'Subsidy bill'}));
    if(view==='Sort by type')return tagged.sort((a,b)=>categories.indexOf(a.type)-categories.indexOf(b.type));
    if(categories.includes(view))return tagged.filter(x=>x.type===view);
    return tagged;
  }
  return {categories,plate:select(data.plateNumbers),serial:select(data.serialNumbers),inv:select(data.invoices)};
}
function voucherOrders(orders,issued){
  return orders.filter(o=>o.voucher==='Yes'&&Boolean(o.invoiceIssued||o.invoiceNumber)===issued);
}
if(typeof module!=='undefined')module.exports={reportView,voucherOrders};
