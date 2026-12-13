import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {quote} from '../lib/store.mjs';
import {createPriceBook, pricesOf, validatePrices} from '../lib/prices.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../catalog.json',import.meta.url),'utf8'));
const byId=id=>catalog.find(p=>p.id===id);
const withTemp=run=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfus-prices-'));try{return run(dir);}finally{assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(dir,{recursive:true});}};

test('price entries are validated like the admin form',()=>{
  const mug=byId('mug-classic'),glass=byId('glass-wall');
  assert.deepEqual(validatePrices(mug,{price:55,tiers:[{min:10,off:10}],minQty:1}),{price:55,minQty:1,tiers:[{min:10,off:10}]});
  assert.deepEqual(validatePrices(glass,pricesOf(glass)).sizes,{s1:159,s2:229,s3:299});
  for(const bad of [{price:0},{price:-5},{price:12.3},{price:'49'},{price:49,minQty:0},{price:49,tiers:[{min:1,off:5}]},{price:49,tiers:[{min:10,off:10},{min:5,off:20}]},{price:49,tiers:[{min:5,off:10},{min:10,off:10}]},{price:49,tiers:[{min:5,off:90}]},{price:49,minQty:10,tiers:[{min:10,off:5}]}])
    assert.throws(()=>validatePrices(mug,bad),JSON.stringify(bad));
  assert.throws(()=>validatePrices(glass,{sizes:{s1:159,s2:229}}));
  assert.throws(()=>validatePrices(glass,{price:159}));
});
test('the price book seeds from the catalog, saves atomically and survives reopening',()=>withTemp(dir=>{
  const book=createPriceBook(dir,catalog);
  assert.equal(book.revision,1);
  for(const product of catalog)assert.deepEqual(pricesOf(book.catalog.find(p=>p.id===product.id)),pricesOf(product),product.id);
  assert.throws(()=>book.update({'mug-classic':{price:55,tiers:[],minQty:1}},0),/בחלון אחר/);
  assert.throws(()=>book.update({'mug-classic':{price:55,tiers:[],minQty:1},'glass-wall':{sizes:{s1:1}}},1));
  assert.equal(book.catalog.find(p=>p.id==='mug-classic').price,49,'nothing is saved when one change is invalid');
  assert.equal(book.update({'mug-classic':{price:55,tiers:[],minQty:1},'glass-wall':{sizes:{s1:149,s2:229,s3:299},tiers:[],minQty:1}},1),2);
  assert.equal(book.update({'mug-classic':{price:55,tiers:[],minQty:1}},2),0,'an unchanged entry is not logged');
  const mug=book.catalog.find(p=>p.id==='mug-classic'),glass=book.catalog.find(p=>p.id==='glass-wall');
  assert.equal(mug.price,55);assert.equal(mug.tiers,undefined);assert.equal(glass.price,149);assert.equal(glass.sizes[0].price,149);
  assert.equal(byId('mug-classic').price,49,'the recommended catalog is not mutated');
  assert.equal(quote(book.catalog,{items:[{productId:'mug-classic',quantity:10,text:'שלום',options:{}}]}).items[0].price,55);
  const reopened=createPriceBook(dir,catalog);
  assert.equal(reopened.revision,2);assert.equal(reopened.catalog.find(p=>p.id==='mug-classic').price,55);
  const history=reopened.history();assert.equal(history.length,3);assert.equal(history[0].productId,'glass-wall');assert.equal(history[2].seed,true);
  assert.deepEqual(history[1].before,pricesOf(byId('mug-classic')));
}));
test('a saved entry that no longer fits the catalog falls back to the recommended price',()=>withTemp(dir=>{
  fs.writeFileSync(path.join(dir,'prices.json'),JSON.stringify({revision:4,updatedAt:'2026-10-13T00:00:00Z',products:{'glass-wall':{sizes:{s1:100},tiers:[],minQty:1}}}));
  const book=createPriceBook(dir,catalog);
  assert.deepEqual(book.stale,['glass-wall']);assert.equal(book.catalog.find(p=>p.id==='glass-wall').price,159);
  assert.equal(book.catalog.find(p=>p.id==='mug-classic').price,49,'products missing from the book use the catalog');
}));
