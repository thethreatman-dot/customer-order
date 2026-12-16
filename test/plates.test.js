'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const plate=require('../lib/plates');
const base=plate.series('gj/8552/193','2026');
const key=n=>plate.canonical(n,base);
const sequence={mode:'increment',start:144,base};
const custom={mode:'custom',base};

test('legacy plates and zero-padded variants share one identity',()=>{
  for(const value of ['144','0144','000144','GJ/8552/193/2026/144','gj/08552/0193/2026/000144']){
    assert.equal(key(value),'GJ/08552/0193/2026/000144');
    assert.equal(plate.short(key(value)),'GJ/08552/0193/2026/0144');
    assert.throws(()=>plate.allocate(custom,new Set([key(144)]),value),/already assigned/);
  }
  assert.equal(plate.short(key(810)),base+'0810');
  assert.equal(plate.short(key(123456)),base+'123456');
});
test('sequence fills gaps and rejects stale proposals',()=>{
  const used=new Set([key(144),key(146)]);
  assert.equal(plate.next(sequence,used),key(145));
  assert.throws(()=>plate.allocate(sequence,used,148));
  used.delete(key(144));
  assert.equal(plate.next(sequence,used),key(144));
});
test('list preserves first occurrence, skips prior allocations and never falls back',()=>{
  const list=plate.parseList('810, 000810; 144\nGJ/8552/193/2026/055 1',base);
  const mode={mode:'list',list,base};
  const used=new Set([plate.allocate(sequence,new Set(),144)]);
  for(const n of [810,55,1]){
    const next=plate.next(mode,used);
    assert.equal(next,key(n));
    used.add(plate.allocate(mode,used,next));
  }
  assert.equal(plate.next(mode,used),'');
  assert.throws(()=>plate.allocate(mode,used,9));
  assert.equal(plate.next(custom,used),'');
  assert.equal(plate.allocate(custom,used,9),key(9));
});
test('reject invalid suffixes and mismatched series',()=>{
  for(const bad of ['','0','000000','1.5','-10','1000000','GJ/8552/193/2025/1']){
    assert.throws(()=>plate.allocate(custom,new Set(),bad));
  }
  assert.throws(()=>plate.parseList('1,2,GJ/8552/193/2027/3',base));
});
test('plate and serial display use one leading zero while XLS keeps six digits',()=>{
  const {displaySerial}=require('../public/billing');
  for(const [n,expected] of [[1,'01'],[12,'012'],[123,'0123'],[1234,'01234'],[12345,'012345'],[123456,'123456']]){
    assert.equal(plate.short(key(n)),base+expected);
    assert.equal(displaySerial(n),expected);
    assert.equal(displaySerial(expected),expected);
    assert.equal(displaySerial(key(n).slice(-6)),expected);
    assert.equal(key(expected),base+String(n).padStart(6,'0'));
  }
  assert.equal(displaySerial('SA-123'),'SA-123');
  assert.equal(displaySerial(''),'');
});
