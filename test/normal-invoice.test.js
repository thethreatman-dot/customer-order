const test=require('node:test');
const assert=require('node:assert/strict');
const {planTables}=require('../lib/normal-invoice');
const plan=counts=>planTables(counts.map(n=>({items:Array(n)})),541,222-counts.length*18);
test('normal invoice reserves writing space and fits two tax tables on one page',()=>{
  assert.equal(plan([1])[0][0].height,150);
  assert.ok(plan([5])[0][0].height>plan([1])[0][0].height);
  assert.equal(plan([2,2]).length,1);
  assert.equal(plan([2,2])[0].length,2);
});
test('normal invoices retain all items, footer clearance and a single subtotal per tax pair',()=>{
  for(const counts of [[1],[6],[7],[10],[21],[34],[100],[1,1,1],[23,3,45],[17,3,5,8],Array(100).fill(1)]){
    const pages=plan(counts),tables=pages.flat();
    assert.equal(tables.reduce((n,t)=>n+t.count,0),counts.reduce((n,c)=>n+c,0));
    assert.equal(tables.filter(t=>t.done).length,counts.length);
    for(const [i,page] of pages.entries()){
      const room=i===pages.length-1?Math.max(0,222-counts.length*18):541;
      assert.ok(page.reduce((n,t)=>n+t.height+10,0)<=room);
      for(const t of page)assert.ok(t.height>=46+t.count*t.pitch);
    }
  }
});
