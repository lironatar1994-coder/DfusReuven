import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {quote, createStorage, customerData} from '../lib/store.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../catalog.json',import.meta.url),'utf8'));
const item=(overrides={})=>({productId:'mug-classic',quantity:2,text:'לאבא הכי טוב',options:{color:'לבן'},...overrides});
test('prices are derived from catalog; discounts and shipping match the payable subtotal',()=>{
  const result=quote(catalog,{items:[item({price:1,total:1})],coupon:'welcome10',delivery:'standard'});
  assert.equal(result.subtotal,98);assert.equal(result.discount,9.8);assert.equal(result.shipping,29);assert.equal(result.total,117.2);
  assert.equal(quote(catalog,{items:[item({quantity:6})],coupon:'WELCOME10',delivery:'standard'}).shipping,0);
  assert.equal(quote(catalog,{items:[item()],delivery:'express'}).shipping,49);
  const bulk=quote(catalog,{items:[item({quantity:10})]}).items[0];
  assert.equal(bulk.listPrice,49);assert.equal(bulk.quantityDiscount,10);assert.equal(bulk.price,44);assert.equal(bulk.total,440);
  assert.equal(quote(catalog,{items:[item({productId:'button-pin',quantity:100})]}).items[0].price,6);
});
test('sized products are priced per size and packaging needs no design',()=>{
  const glass=quote(catalog,{items:[item({productId:'glass-wall',quantity:1,options:{size:'s2'}})]}).items[0];
  assert.equal(glass.price,229);assert.equal(glass.options.sizeLabel,'30×40 ס״מ');
  assert.equal(quote(catalog,{items:[item({productId:'glass-wall',quantity:1,options:{}})]}).items[0].price,159);
  assert.equal(quote(catalog,{items:[item({productId:'mug-gift-box',quantity:1,text:''})]}).total,9);
  assert.throws(()=>quote(catalog,{items:[item({productId:'mug-gift-box',quantity:1,files:[{id:'x',token:'y'}]})]}));
  for(const product of catalog){assert.ok(product.colors.length&&product.image&&product.sku!==undefined,product.id);if(product.sizes)assert.equal(product.price,Math.min(...product.sizes.map(s=>s.price)),product.id);
    // a bigger quantity never costs more per unit
    for(const size of product.sizes||[{}]){const steps=globalThis.DR_PRICING.ladder(product,{size:size.id}).map(s=>s.price);assert.ok(steps.every((v,i)=>!i||v<=steps[i-1]),product.id);}}
});
test('a needed-by date must be a real day from today to a year ahead',()=>{
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});const later=new Date(Date.now()+20*864e5).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
  const base={name:'בודק',phone:'0501234567',email:''};
  assert.equal(customerData({...base,neededBy:later}).neededBy,later);assert.equal(customerData({...base,neededBy:today}).neededBy,today);assert.equal(customerData(base).neededBy,undefined);
  for(const bad of ['2020-01-01','2026-02-30','tomorrow','2099-01-01'])assert.throws(()=>customerData({...base,neededBy:bad}),bad);
});
test('invalid cart, quantity, variant, coupon and missing design are rejected',()=>{
  for(const invalid of [item({quantity:0}),item({quantity:1.5}),item({quantity:1000}),item({productId:'missing'}),item({text:''}),item({options:{color:'אדום'}}),item({productId:'glass-wall',options:{size:'s9'}}),item({productId:'button-pin',quantity:1}),item({files:[{id:'missing',token:'wrong'}]})])assert.throws(()=>quote(catalog,{items:[invalid]}));
  assert.throws(()=>quote(catalog,{items:[]}));assert.throws(()=>quote(catalog,{items:[item()],coupon:'NOTVALID'}));
});
test('upload ownership is checked and storage survives reopening',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfus-test-'));assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));
  try {const first=createStorage(dir);first.state.uploads.image={token:'secret',name:'test.png',type:'image/png'};first.save();const second=createStorage(dir);assert.equal(second.state.uploads.image.token,'secret');
    assert.throws(()=>quote(catalog,{items:[item({text:'',files:[{id:'image',token:'wrong'}]})]},second.state.uploads));
    assert.equal(quote(catalog,{items:[item({text:'',files:[{id:'image',token:'secret'}]})]},second.state.uploads).items[0].files[0].name,'test.png');
  }finally{fs.rmSync(dir,{recursive:true});}
});
test('HTTP order flow is durable, private, idempotent and requires explicit consent',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfus-api-test-'));process.env.DATA_DIR=dir;
  process.env.ADMIN_USER='test-admin';process.env.ADMIN_PASSWORD_SHA256=crypto.createHash('sha256').update('test-password').digest('hex');process.env.LEGACY_QUOTE_DIR=path.join(dir,'legacy');
  fs.mkdirSync(path.join(dir,'legacy','files','legacy-test'),{recursive:true});fs.writeFileSync(path.join(dir,'legacy','files','legacy-test','artwork.pdf'),'legacy artwork');
  fs.writeFileSync(path.join(dir,'legacy','quotes.jsonl'),JSON.stringify({id:'legacy-test',fullname:'לקוח קודם',files:[{original:'artwork.pdf',stored:'artwork.pdf'}]})+'\n');
  const {server,jobsTick}=await import('../server.mjs');await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=(url,data)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  try {
    const request={items:[item()],customer:{name:'בודק',phone:'0501234567',email:'test@example.com'},consent:true,idempotencyKey:'11111111-1111-4111-8111-111111111111'};
    assert.equal((await post('/api/orders',{...request,consent:false})).status,400);
    const response=await post('/api/orders',request);assert.equal(response.status,201);const order=await response.json();assert.equal(order.paid,false);assert.equal(order.total,98);
    assert.equal((await (await post('/api/orders',request)).json()).id,order.id);
    assert.equal((await post('/api/orders/lookup',{id:order.id,token:'wrong'})).status,404);
    assert.equal((await (await post('/api/orders/lookup',{id:order.id,token:order.token})).json()).id,order.id);
    // "התראה כשמוכנה": only with the order's own link; first the key, then the device
    assert.equal((await post('/api/orders/push',{id:order.id,token:'wrong'})).status,404);
    assert.match((await (await post('/api/orders/push',{id:order.id,token:order.token})).json()).key,/^[A-Za-z0-9_-]{80,}$/);
    assert.equal((await post('/api/orders/push',{id:order.id,token:order.token,subscription:{endpoint:'http://bad'}})).status,400);
    assert.equal((await fetch(base+'/order-sw.js')).headers.get('content-type').includes('javascript'),true);
    // the store's home-screen manifest, and the gift count in the pages' text is the catalog's own
    assert.equal((await (await fetch(base+'/site.webmanifest')).json()).name,'דפוס ראובן');
    // first paint: a gift's page arrives with its own name and photo; the category page with its real chips
    const cat=(await (await fetch(base+'/api/catalog')).json()).products, gift=cat.find(p=>p.kind!=='print'&&p.id!=='mug-classic');
    const pdp=await (await fetch(base+'/product.html?id='+gift.id)).text();
    assert.ok(pdp.includes(`<h1 class="info__title">${gift.name}</h1>`)&&pdp.includes(`src="${gift.image}"`)&&pdp.includes('is-ssr'));
    const plp=await (await fetch(base+'/category.html?category='+gift.category)).text();
    assert.match(plp,new RegExp(`data-category="${gift.category}" aria-pressed="true"`));
    const gifts=(await (await fetch(base+'/api/catalog')).json()).products.filter(p=>p.kind!=='print').length;
    // no page carries the live gift count now (the footer of 7 Nov 2026 has no such line); the count itself still comes from the catalog
    assert.ok(gifts>0);
    assert.equal((await fetch(base+'/data/store.json')).status,404);assert.equal((await fetch(base+'/business.json')).status,404);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=','base64');
    const upload=await fetch(base+'/api/uploads',{method:'POST',headers:{'Content-Type':'image/png','X-File-Name':encodeURIComponent('תמונה.png')},body:png});assert.equal(upload.status,201);const file=await upload.json();
    assert.equal((await fetch(`${base}/files/${file.id}`)).status,404);assert.equal((await fetch(`${base}/files/${file.id}?token=${file.token}`)).status,200);
    assert.equal((await fetch(base+'/api/uploads',{method:'POST',headers:{'Content-Type':'image/png'},body:'not an image'})).status,415);
    assert.equal((await fetch(base+'/api/contact',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://other.example'},body:'{}'})).status,403);
    assert.equal((await post('/api/newsletter',{email:'bad',consent:true})).status,400);
    assert.equal((await post('/api/newsletter',{email:'test@example.com',consent:true})).status,201);
    assert.equal((await post('/api/contact',{name:'בודק',phone:'0501234567',email:'',message:'בקשת דוגמה',consent:true})).status,201);
    // a quote request can carry a logo or photo; only real uploads with their own token, up to three
    const withLogo=await post('/api/contact',{name:'בודק',phone:'0501234567',email:'',message:'לוגו על 50 ספלים',consent:true,files:[file]});assert.equal(withLogo.status,201);
    assert.deepEqual(createStorage(dir).state.contacts[(await withLogo.json()).id].files.map(f=>f.name),['תמונה.png']);
    assert.equal((await post('/api/contact',{name:'בודק',phone:'0501234567',email:'',message:'x',consent:true,files:[{id:file.id,token:'wrong'}]})).status,400);
    assert.equal((await post('/api/contact',{name:'בודק',phone:'0501234567',email:'',message:'x',consent:true,files:[file,file,file,file]})).status,400);
    assert.equal(createStorage(dir).state.orders[order.id].id,order.id);
    const signIn=await fetch(base+'/admin/today',{redirect:'manual'});assert.equal(signIn.status,302);assert.equal(signIn.headers.get('location'),'/admin-login?next=%2Fadmin%2Ftoday');
    assert.match(await (await fetch(base+'/admin-login')).text(),/כניסה לניהול/);
    // the sign-in page: a wrong password is refused; the right one gives a cookie that opens the admin until signing out
    const login=(user,password,next)=>fetch(base+'/api/admin-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user,password,next})});
    assert.equal((await login('test-admin','wrong')).status,401);
    const signed=await login('test-admin','test-password','//evil.example');assert.equal(signed.status,200);assert.equal((await signed.json()).next,'/admin/today');
    const cookie=signed.headers.get('set-cookie').split(';')[0];assert.match(signed.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
    assert.equal((await fetch(base+'/api/admin/requests',{headers:{Cookie:cookie}})).status,200);
    assert.equal((await fetch(base+'/api/admin/logout',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:'{}'})).status,200);
    assert.equal((await fetch(base+'/api/admin/requests',{headers:{Cookie:cookie}})).status,401);
    assert.equal((await fetch(base+'/api/admin/requests')).status,401);
    const auth='Basic '+Buffer.from('test-admin:test-password').toString('base64');
    const admin=await fetch(base+'/api/admin/requests',{headers:{Authorization:auth}});assert.equal(admin.status,200);const inbox=await admin.json();assert.equal(inbox.legacy.length,1);assert.equal(inbox.orders.length,1);
    assert.equal((await fetch(base+'/admin',{headers:{Authorization:auth}})).status,200);
    assert.equal((await fetch(base+'/api/admin/legacy/legacy-test/files/artwork.pdf',{headers:{Authorization:auth}})).status,200);
    assert.equal((await fetch(base+'/api/admin/orders/status',{method:'POST',headers:{'Content-Type':'application/json',Authorization:auth},body:JSON.stringify({id:order.id,status:'in_review'})})).status,200);
    assert.equal((await (await post('/api/orders/lookup',{id:order.id,token:order.token})).json()).status,'in_review');
    assert.equal((await fetch(base+'/api/admin/pricing')).status,401);
    assert.equal((await fetch(base+'/admin/prices',{redirect:'manual'})).status,302);
    assert.match(await (await fetch(base+'/admin/prices',{headers:{Authorization:auth}})).text(),/admin-prices\.js/);
    assert.equal((await fetch(base+'/pricing-research.json')).status,404);
    const pricing=await (await fetch(base+'/api/admin/pricing',{headers:{Authorization:auth}})).json();
    const mug=pricing.products.find(p=>p.id==='mug-classic');assert.equal(pricing.products.filter(p=>catalog.some(c=>c.id===p.id)).length,catalog.length);assert.deepEqual(mug.current,mug.recommended);
    const savePrices=body=>fetch(base+'/api/admin/pricing',{method:'POST',headers:{'Content-Type':'application/json',Authorization:auth},body:JSON.stringify(body)});
    assert.equal((await post('/api/admin/pricing',{revision:pricing.revision,changes:{'mug-classic':{...mug.current,price:59}}})).status,401);
    assert.equal((await savePrices({revision:pricing.revision,changes:{'mug-classic':{...mug.current,price:-1}}})).status,400);
    const saved=await savePrices({revision:pricing.revision,changes:{'mug-classic':{...mug.current,price:59}}});assert.equal(saved.status,200);assert.equal((await saved.json()).changed,1);
    assert.equal((await savePrices({revision:pricing.revision,changes:{'mug-classic':{...mug.current,price:65}}})).status,409);
    assert.equal((await (await fetch(base+'/api/catalog')).json()).products.find(p=>p.id==='mug-classic').price,59);
    assert.equal((await (await post('/api/quote',{items:[item({quantity:1})]})).json()).total,59);
    assert.ok(fs.existsSync(path.join(dir,'prices.json')));
    assert.equal((await fetch(base+'/robots.txt')).status,200);assert.equal((await fetch(base+'/sitemap.xml')).status,200);
    // the local pages: written from the site's facts, listed in the sitemap; their shell is not a page of its own
    const local=await fetch(base+'/wedding-invitations-bnei-brak');assert.equal(local.status,200);const localHtml=await local.text();
    assert.match(localHtml,/<h1 class="h1">הזמנות לחתונה בבני ברק<\/h1>/);assert.match(localHtml,/product\.html\?id=wedding-invitations/);assert.match(localHtml,/"@type":"FAQPage"/);assert.match(localHtml,/rel="canonical" href="[^"]*\/wedding-invitations-bnei-brak"/);
    assert.doesNotMatch(localHtml,/ימי עבודה|תוך \d|ספק/);
    // the souvenirs page: a pill for each simcha, its group, and the prayer card opened on that simcha
    const souv=await (await fetch(base+'/souvenirs-bnei-brak')).text();assert.match(souv,/<h1 class="h1">מזכרות לאירועים בבני ברק<\/h1>/);assert.match(souv,/href="#s-brit"/);assert.match(souv,/id="s-brit"/);assert.match(souv,/product\.html\?id=souvenir-prayers&amp;event=brit/);assert.doesNotMatch(souv,/ספק/);
    assert.equal((await fetch(base+'/landing.html')).status,404);
    // an occasion is a page of its own (title, heading, address, sitemap); a search is not indexed; a product page carries its own heading
    const occ=await (await fetch(base+'/category.html?occasion=hanukkah')).text();assert.match(occ,/<title>מתנות לחנוכה/);assert.match(occ,/<h1[^>]*>מתנות לחנוכה<\/h1>/);assert.match(occ,/rel="canonical" href="[^"]*occasion=hanukkah"/);
    assert.match(await (await fetch(base+'/category.html?q=x')).text(),/name="robots" content="noindex, follow"/);
    assert.match(await (await fetch(base+'/product.html?id=mug-classic')).text(),/<h1 class="info__title">ספל לבן קלאסי<\/h1>/);
    assert.match(await (await fetch(base+'/sitemap.xml')).text(),/occasion=hanukkah</);assert.match(await (await fetch(base+'/sitemap.xml')).text(),/\/dfus-bnei-brak</);
    // scripts and styles are linked with their content tag and kept a year; a repeat request with the tag gets 304
    const home=await (await fetch(base+'/')).text(),versionedJs=/src="(assets\/js\/store\.js\?v=[\w-]+)"/.exec(home);assert.ok(versionedJs);
    const js=await fetch(base+'/'+versionedJs[1]);assert.match(js.headers.get('cache-control'),/immutable/);
    assert.equal((await fetch(base+'/assets/js/store.js',{headers:{'If-None-Match':js.headers.get('etag')}})).status,304);
    assert.equal((await fetch(base+'/assets/products/card/no-such-photo-360.webp')).status,404);
    // customers must never learn that suppliers exist: the admin's code and the job page are not public
    for (const file of ['/assets/js/admin.js','/assets/js/admin-suppliers.js','/assets/css/admin.css','/assets/js/job.js']) assert.equal((await fetch(base+file)).status,404,file);
    assert.equal((await fetch(base+'/job.html')).status,404);assert.doesNotMatch(await (await fetch(base+'/robots.txt')).text(),/job/);
    assert.equal((await fetch(base+'/admin/assets/js/admin-suppliers.js')).status,401);
    assert.equal((await fetch(base+'/admin/assets/js/admin-suppliers.js',{headers:{Authorization:auth}})).status,200);
    assert.match(await (await fetch(base+'/admin',{headers:{Authorization:auth}})).text(),/\/admin\/assets\/css\/admin\.css/);
    assert.equal((await fetch(base+'/products',{redirect:'manual'})).status,301);
    // shared links show the product: title, photo, price and schema.org data
    // Messaging crawlers read the new homepage preview directly, including equivalent share URLs.
    for (const route of ['/', '/index.html', '/?share=20261027']) {
      const sharedHome=await (await fetch(base+route,{headers:{'User-Agent':'WhatsApp/2.24.0'}})).text();
      assert.equal((sharedHome.match(/property="og:image"/g)||[]).length,1);
      assert.match(sharedHome,/property="og:image" content="[^"]+\/assets\/brand\/share-home-20261027\.jpg"/);
      assert.match(sharedHome,/property="og:image:width" content="1200"/);assert.match(sharedHome,/property="og:image:height" content="630"/);
      assert.match(sharedHome,/property="og:image:type" content="image\/jpeg"/);
      assert.match(sharedHome,/property="og:description" content="הזמנות וברכונים לשמחות,[^"]+תצוגה מקדימה באתר\./);
      assert.doesNotMatch(sharedHome,/<meta[^>]+(?:description|og:image)[^>]+(?:249|logo-on-paper)/);
      assert.match(sharedHome,/<link rel="canonical" href="https:\/\/www\.dfusreuven\.co\.il\/">/);
    }
    const sharingPhoto=await fetch(base+'/assets/brand/share-home-20261027.jpg');assert.equal(sharingPhoto.status,200);assert.match(sharingPhoto.headers.get('content-type'),/image\/jpeg/);
    const productHtml=await (await fetch(base+'/product.html?id=mug-classic')).text();
    assert.match(productHtml,/<title>ספל לבן קלאסי בעיצוב אישי/);assert.match(productHtml,/og:image" content="[^"]+mug-classic\.jpg"/);assert.match(productHtml,/"@type":"Product"/);assert.match(productHtml,/product:price:amount" content="\d+"/);
    assert.equal((await fetch(base+'/product.html')).status,200,'the default product page stays');
    // the breadcrumb is the product's own from the first byte: a print product sits under "עיצוב ודפוס", not the mug's default
    assert.match(productHtml,/<nav class="crumbs"[^>]*>[\s\S]*?<span aria-current="page">ספל לבן קלאסי<\/span>/);
    const printHtml=await (await fetch(base+'/product.html?id=wedding-invitations')).text();
    assert.match(printHtml,/category=print">עיצוב ודפוס<\/a>[\s\S]*?<span aria-current="page">הזמנות לחתונה<\/span>/);assert.doesNotMatch(printHtml,/ספל בעיצוב אישי<\/span>/);
    const missing=await fetch(base+'/product.html?id=no-such-thing');assert.equal(missing.status,404);assert.match(await missing.text(),/העמוד הזה לא נמצא/);
    assert.equal((await fetch(base+'/old-page')).status,404);assert.equal((await fetch(base+'/assets/missing.css')).headers.get('content-type'),'application/json; charset=utf-8');
    assert.match(await (await fetch(base+'/')).text(),/"@type":"Store"/);
    const zipped=await fetch(base+'/api/catalog',{headers:{'Accept-Encoding':'gzip'}});assert.equal(zipped.headers.get('content-encoding'),'gzip');assert.ok((await zipped.json()).products.length>100);
    // order workflow: every status change is kept, internal notes are added and removed, quote requests get closed
    const adminPost=(url,data)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:auth},body:JSON.stringify(data)});
    assert.equal((await post('/api/admin/orders/note',{id:order.id,text:'הערה'})).status,401);
    let entry=(await (await adminPost('/api/admin/orders/status',{id:order.id,status:'ready'})).json()).entry;
    assert.deepEqual(entry.history.map(h=>h.to),['in_review','ready']);assert.equal(entry.history[1].from,'in_review');
    const seen=await (await post('/api/orders/lookup',{id:order.id,token:order.token})).json();assert.equal(seen.status,'ready');assert.equal(seen.history,undefined,'who moved the order stays inside');
    assert.equal((await adminPost('/api/admin/orders/status',{id:order.id,status:'shipped'})).status,400);
    assert.equal((await adminPost('/api/admin/orders/note',{id:order.id,text:'  '})).status,400);
    entry=(await (await adminPost('/api/admin/orders/note',{id:order.id,text:'הלקוח יאסוף ביום חמישי'})).json()).entry;assert.equal(entry.notes[0].text,'הלקוח יאסוף ביום חמישי');
    assert.equal((await adminPost('/api/admin/orders/note-delete',{id:order.id,noteId:entry.notes[0].id})).status,200);
    assert.equal((await adminPost('/api/admin/orders/note',{id:'missing',text:'x'})).status,404);
    assert.equal(createStorage(dir).state.orders[order.id].notes.length,0);
    assert.ok(!('notes' in (await (await post('/api/orders/lookup',{id:order.id,token:order.token})).json())),'customers do not see internal notes');
    const contactId=Object.keys(createStorage(dir).state.contacts)[0];
    assert.equal((await (await adminPost('/api/admin/contacts/status',{id:contactId,status:'done'})).json()).entry.status,'done');
    // product visibility and badges: a hidden product leaves the site, quotes, the sitemap and link previews
    assert.equal((await fetch(base+'/api/admin/products')).status,401);
    const products=await (await fetch(base+'/api/admin/products',{headers:{Authorization:auth}})).json();
    // the print products come first and can be hidden too
    const printCount=JSON.parse(fs.readFileSync(new URL('../print-products.json',import.meta.url),'utf8')).products.length;
    assert.equal(products.products.length,catalog.length+printCount);assert.equal(products.products[0].kind,'print');assert.equal(products.products.find(p=>p.id==='mug-classic').ordered.units,2);
    assert.equal((await adminPost('/api/admin/products',{revision:products.revision,changes:{'mug-classic':{hidden:'yes'}}})).status,400);
    assert.equal((await adminPost('/api/admin/products',{revision:products.revision,changes:{'mug-classic':{badge:'sale'}}})).status,400);
    const hid=await (await adminPost('/api/admin/products',{revision:products.revision,changes:{'mug-classic':{hidden:true},'mug-magic':{badge:'new'}}})).json();assert.equal(hid.changed,2);
    assert.equal((await adminPost('/api/admin/products',{revision:products.revision,changes:{'mug-classic':{hidden:false}}})).status,409);
    const shop=(await (await fetch(base+'/api/catalog')).json()).products;
    assert.ok(!shop.some(p=>p.id==='mug-classic'));assert.equal(shop.find(p=>p.id==='mug-magic').badge,'new');
    assert.equal((await post('/api/quote',{items:[item({quantity:1})]})).status,400);
    assert.equal((await fetch(base+'/product.html?id=mug-classic')).status,404);
    assert.doesNotMatch(await (await fetch(base+'/sitemap.xml')).text(),/id=mug-classic</);
    assert.ok((await (await fetch(base+'/api/admin/pricing',{headers:{Authorization:auth}})).json()).products.find(p=>p.id==='mug-classic').hidden,'the admin still prices hidden products');
    const shown=await (await adminPost('/api/admin/products',{revision:hid.revision,changes:{'mug-classic':{hidden:false},'mug-magic':{badge:''}}})).json();
    assert.equal(shown.changed,2);assert.equal(shown.history[0].productId,'mug-magic');
    assert.ok((await (await fetch(base+'/api/catalog')).json()).products.some(p=>p.id==='mug-classic'));
    const hidPrint=await (await adminPost('/api/admin/products',{revision:shown.revision,changes:{flyers:{hidden:true}}})).json();assert.equal(hidPrint.changed,1);
    assert.ok(!(await (await fetch(base+'/api/catalog')).json()).products.some(p=>p.id==='flyers'));
    assert.equal((await adminPost('/api/admin/products',{revision:hidPrint.revision,changes:{flyers:{hidden:false}}})).status,200);
    // suppliers: admin only; created with a contact, priced per product and size, saved with a revision check
    assert.equal((await fetch(base+'/api/admin/suppliers')).status,401);assert.equal((await fetch(base+'/admin/suppliers',{redirect:'manual'})).status,302);
    assert.match(await (await fetch(base+'/admin/suppliers/matrix',{headers:{Authorization:auth}})).text(),/admin-suppliers\.js/);
    const getAdmin=async url=>(await fetch(base+url,{headers:{Authorization:auth}})).json();
    let book=await getAdmin('/api/admin/suppliers');
    assert.equal(book.suppliers.length,0);assert.equal(book.catalog.length,catalog.length+21);assert.ok(book.catalog.find(p=>p.id==='business-cards').sizes.some(s=>s.id==='2.lam@500'&&s.price>0),'print products priced per pack');assert.equal(book.ordered['mug-classic'].units,2);assert.equal(book.settings.targetMargin,40);
    assert.equal((await post('/api/admin/suppliers',{name:'ספק',city:'בני ברק',phone:'050-7001001',courier:'own'})).status,401);
    assert.equal((await adminPost('/api/admin/suppliers',{name:'ספק',city:'בני ברק',phone:'',courier:'own'})).status,400);
    const created=await adminPost('/api/admin/suppliers',{name:'ספק א׳',city:'בני ברק',contactName:'יוסי',phone:'050-7001001',courier:'own'});assert.equal(created.status,201);
    const supplierId=(await created.json()).id;
    assert.equal((await getAdmin('/api/admin/suppliers/'+supplierId)).supplier.revision,1);
    const priced=await (await adminPost('/api/admin/suppliers/'+supplierId,{revision:1,prices:{'mug-classic|':{price:16,tiers:[{min:50,price:14}]},'espresso-cup|s1':{price:17}}})).json();
    assert.equal(priced.changed,2);assert.equal(priced.supplier.revision,2);assert.equal(priced.prices.length,2);
    assert.equal((await adminPost('/api/admin/suppliers/'+supplierId,{revision:1,prices:{'mug-classic|':{price:15}}})).status,409);
    assert.equal((await adminPost('/api/admin/suppliers/'+supplierId,{revision:2,prices:{'espresso-cup|':{price:15}}})).status,400);
    assert.equal((await adminPost('/api/admin/suppliers/'+supplierId+'/note',{text:'מעדיף הזמנות עד 14:00'})).status,200);
    assert.equal((await fetch(base+'/api/admin/suppliers/sup-00000000',{headers:{Authorization:auth}})).status,404);
    assert.equal((await adminPost('/api/admin/suppliers/settings',{targetMargin:35,staleMonths:6,coverageDays:90})).status,200);
    book=await getAdmin('/api/admin/suppliers');assert.equal(book.suppliers[0].priceCount,2);assert.equal(book.prices.length,2);assert.equal(book.settings.targetMargin,35);
    // phase 2: the order gets a recommended supplier, a job with a private link, and the supplier answers on its page
    let picks=await getAdmin('/api/admin/order-suppliers?id='+encodeURIComponent(order.id));
    assert.equal(picks.recommendation.candidates[0].supplierId,supplierId);assert.equal(picks.jobs.length,0);assert.equal(picks.mail.configured,false);
    assert.equal((await fetch(base+'/api/admin/order-suppliers?id='+order.id)).status,401);
    assert.equal((await adminPost('/api/admin/jobs',{orderId:order.id,supplierId,channel:'email'})).status,409,'email needs Gmail connected');
    const sent=await adminPost('/api/admin/jobs',{orderId:order.id,supplierId,channel:'link',note:'להדגיש את הצבעים'});assert.equal(sent.status,201);
    const job=(await sent.json()).job;assert.equal(job.number,1001);assert.match(job.link,/\/job\/[0-9a-f]{48}$/);assert.match(job.whatsapp,/1001/);
    assert.equal((await adminPost('/api/admin/jobs',{orderId:order.id,supplierId,channel:'link'})).status,409,'one open job per order');
    const token=job.link.split('/job/')[1];
    assert.match(await (await fetch(base+'/job/'+token)).text(),new RegExp('/job/'+token+'/job\\.js'));
    assert.equal((await fetch(base+'/job/'+token+'/job.js')).status,200);assert.equal((await fetch(base+'/job/'+token+'/admin.css')).status,200);
    assert.equal((await fetch(base+'/job/'+'0'.repeat(48))).status,404,'an unknown link shows the store\'s missing page');
    assert.equal((await fetch(base+'/job/'+'0'.repeat(48)+'/job.js')).status,404);
    assert.equal((await fetch(base+'/api/job/'+'0'.repeat(48))).status,404);
    const view=await (await fetch(base+'/api/job/'+token)).json();
    assert.equal(view.number,1001);assert.equal(view.items[0].unitPrice,16);assert.equal(view.note,'להדגיש את הצבעים');assert.equal(view.destination,'shop');
    assert.ok(!JSON.stringify(view).includes(order.id)&&!JSON.stringify(view).includes('test@example.com'),'the supplier never sees the order number or the customer');
    assert.equal((await fetch(base+'/api/job/'+token+'/files/'+'1'.repeat(48))).status,404);
    const answer=data=>post('/api/job/'+token,data);
    assert.equal((await answer({action:'shipped'})).status,409,'first accept');
    assert.equal((await answer({action:'decline',reason:''})).status,400);
    assert.equal((await (await answer({action:'accept'})).json()).status,'accepted');
    assert.equal((await answer({action:'decline',reason:'אין צבע'})).status,409);
    assert.equal((await answer({action:'ready'})).status,409,'a supplier with its own courier marks "shipped", not "ready"');
    assert.equal((await (await answer({action:'shipped',tracking:'AB123'})).json()).tracking,'AB123');
    picks=await getAdmin('/api/admin/order-suppliers?id='+encodeURIComponent(order.id));
    assert.deepEqual(picks.jobs[0].events.map(e=>e.kind),['sent','accepted','shipped']);
    assert.equal((await getAdmin('/api/admin/requests')).jobs[order.id].status,'shipped');
    assert.equal((await adminPost('/api/admin/jobs/'+job.id+'/done',{})).status,200);
    assert.equal((await adminPost('/api/admin/jobs/'+job.id+'/cancel',{})).status,400,'a finished job is not cancelled');
    // phase 3: no answer in time, one-click switch to the backup, payment per job, the supplier's invoice
    const second=(await (await adminPost('/api/admin/suppliers',{name:'ספק ב׳',city:'רמת גן',contactName:'רחל',phone:'052-7002002',courier:'own'})).json()).id;
    assert.equal((await adminPost('/api/admin/suppliers/'+second,{revision:1,prices:{'mug-classic|':{price:18}}})).status,200);
    const order2=await (await post('/api/orders',{...request,idempotencyKey:'22222222-2222-4222-8222-222222222222',items:[item({quantity:1})]})).json();
    const first=(await (await adminPost('/api/admin/jobs',{orderId:order2.id,supplierId,channel:'link'})).json()).job;
    assert.ok(first.respondBy>first.sentAt);assert.equal(first.flags.overdue,false);
    let later=Date.now()+7*864e5;while(new Date(later).toLocaleDateString('en-US',{timeZone:'Asia/Jerusalem',weekday:'short'})==='Sat')later+=864e5;
    await jobsTick(new Date(later));
    picks=await getAdmin('/api/admin/order-suppliers?id='+order2.id);
    assert.ok(picks.jobs[0].timedOutAt);assert.deepEqual(picks.jobs[0].events.map(e=>e.kind),['sent','timeout']);
    assert.deepEqual(picks.recommendation.candidates.map(c=>[c.name,c.tried]),[['ספק ב׳',false],['ספק א׳',true]],'the supplier that did not answer goes last');
    const moved=await (await adminPost('/api/admin/jobs/'+first.id+'/switch',{supplierId:second,channel:'link'})).json();
    assert.equal(moved.job.supplierName,'ספק ב׳');assert.deepEqual(moved.jobs.map(j=>j.status),['sent','cancelled']);
    const t2=moved.job.link.split('/job/')[1];
    assert.equal((await adminPost('/api/admin/jobs/'+moved.job.id+'/paid',{at:'2026-10-21',method:'bit'})).status,400,'paid only after the supplier approved');
    assert.equal((await post('/api/job/'+t2,{action:'accept'})).status,200);
    assert.equal((await adminPost('/api/admin/jobs/'+moved.job.id+'/remind',{})).status,400,'reminders only while waiting');
    assert.equal((await fetch(base+'/api/job/'+t2+'/invoice',{method:'POST',headers:{'Content-Type':'application/pdf'},body:'not a pdf'})).status,415);
    assert.equal((await fetch(base+'/api/job/'+t2+'/invoice',{method:'POST',headers:{'Content-Type':'application/pdf'},body:'%PDF-1.4 test'})).status,400,'the invoice comes with its amount');
    const invoiced=await fetch(base+'/api/job/'+t2+'/invoice',{method:'POST',headers:{'Content-Type':'application/pdf','X-File-Name':encodeURIComponent('חשבונית 77.pdf'),'X-Invoice-Amount':'30'},body:'%PDF-1.4 test'});
    assert.equal(invoiced.status,201);const inv=(await invoiced.json()).invoice;assert.deepEqual([inv.name,inv.amount],['חשבונית 77.pdf',30]);
    const pdf=await fetch(base+'/api/admin/jobs/'+moved.job.id+'/invoice',{headers:{Authorization:auth}});assert.equal(pdf.headers.get('content-type'),'application/pdf');assert.equal(await pdf.text(),'%PDF-1.4 test');
    assert.equal((await fetch(base+'/api/admin/jobs/'+moved.job.id+'/invoice')).status,401);
    assert.equal((await adminPost('/api/admin/jobs/'+moved.job.id+'/paid',{at:'2026-10-21',method:'paypal'})).status,400);
    const paidBoard=await (await adminPost('/api/admin/jobs/'+moved.job.id+'/paid?board',{at:'2026-10-21',method:'bit',ref:'778'})).json();
    const onBoard=paidBoard.jobs.find(j=>j.id===moved.job.id);assert.equal(onBoard.paid.ref,'778');assert.equal(onBoard.token,undefined,'the board never carries the private link key');
    assert.equal((await getAdmin('/api/admin/suppliers')).stats[supplierId].timedOut,1);
    // phase 4: the reports for a range of days
    const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
    assert.equal((await fetch(base+`/api/admin/reports?from=${day}&to=${day}`)).status,401);
    assert.equal((await fetch(base+`/api/admin/reports?from=${day}&to=2020-01-01`,{headers:{Authorization:auth}})).status,400);
    const report=await getAdmin(`/api/admin/reports?from=${day}&to=${day}`);
    assert.equal(report.sales.orders,2);assert.equal(report.suppliers.rows.find(r=>r.supplierId===second).jobs,1);assert.ok(report.profit.orders.some(o=>o.source==='job'));
    assert.match(await (await fetch(base+'/admin/reports',{headers:{Authorization:auth}})).text(),/admin-reports\.js/);
    // the shop's own tools: coupons, product edits and copies, the site's words, payment
    const shopPost=(url,data)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:auth},body:JSON.stringify(data)});
    let site=await (await fetch(base+'/api/admin/site',{headers:{Authorization:auth}})).json();
    assert.ok(site.coupons.list.some(c=>c.code==='WELCOME10'));
    assert.equal((await shopPost('/api/admin/coupons',{revision:site.coupons.revision,coupon:{create:true,code:'save20',kind:'fixed',value:20,limit:1}})).status,200);
    const couponQuote=await (await post('/api/quote',{items:[item()],coupon:'SAVE20'})).json();assert.equal(couponQuote.discount,20);assert.deepEqual(couponQuote.couponOff,{kind:'fixed',value:20});
    assert.equal((await post('/api/quote',{items:[item()],coupon:'NOSUCH'})).status,400);
    assert.equal((await shopPost('/api/admin/products/edit',{id:'mug-classic',changes:{name:'ספל לבדיקה'}})).status,200);
    assert.equal((await (await fetch(base+'/api/catalog')).json()).products.find(p=>p.id==='mug-classic').name,'ספל לבדיקה');
    const added=await shopPost('/api/admin/products/add',{from:'mug-classic',name:'ספל חדש לבדיקה',description:'תיאור'});assert.equal(added.status,201);const addedId=(await added.json()).id;
    const copy=(await (await fetch(base+'/api/catalog')).json()).products.find(p=>p.id===addedId);assert.equal(copy.name,'ספל חדש לבדיקה');assert.equal(copy.badge,'new');assert.ok(copy.price>0);
    assert.equal((await shopPost('/api/admin/products/edit',{id:'mug-classic',changes:{name:'ספל לבן קלאסי'}})).status,200);
    site=await (await fetch(base+'/api/admin/site',{headers:{Authorization:auth}})).json();
    assert.equal((await shopPost('/api/admin/site',{revision:site.content.revision,content:{announce:{text:'שורה לבדיקה',occasion:false},slide:{title:'כותרת לבדיקה',items:['א'],text:''}}})).status,200);
    const homeHtml=await (await fetch(base+'/')).text();
    // The homepage intentionally omits the announcement; other pages still use its CMS field.
    assert.doesNotMatch(homeHtml,/שורה לבדיקה|class="announce"/);
    assert.match(await (await fetch(base+'/category.html')).text(),/שורה לבדיקה/);
    assert.match(homeHtml,/<h1\b[^>]*data-site-title[^>]*>כותרת לבדיקה<\/h1>/);
    assert.match(homeHtml,/<p data-site-items>א<\/p>/);
    assert.doesNotMatch(homeHtml,/<meta[^>]+name="robots"[^>]+content="[^"]*noindex|class="hv-switcher"|href="v[123]\.html"/);
    assert.equal((await (await fetch(base+'/api/catalog')).json()).content.announceOccasion,false);
    const paid=await (await shopPost('/api/admin/orders/paid',{id:order.id,paid:true,method:'cash'})).json();assert.equal(paid.entry.paid.method,'cash');
    // payments: the cash order is in today's payments; a test order leaves the reports until it is unmarked
    const payReport=await getAdmin(`/api/admin/reports?from=${day}&to=${day}`);
    assert.equal(payReport.payments.count,1);assert.equal(payReport.payments.methods.find(m=>m.method==='cash').orders,1);assert.equal(payReport.payments.received,payReport.payments.rows[0].amount);
    const salesBefore=payReport.sales.orders;
    assert.equal((await shopPost('/api/admin/orders/test',{id:order.id,test:true})).status,200);
    const testReport=await getAdmin(`/api/admin/reports?from=${day}&to=${day}`);assert.equal(testReport.sales.orders,salesBefore-1);assert.equal(testReport.payments.count,0);
    assert.ok((await getAdmin('/api/admin/requests')).orders.find(o=>o.id===order.id).test,'the test order stays in the store, marked');
    assert.equal((await shopPost('/api/admin/orders/test',{id:order.id,test:false})).status,200);
    assert.equal((await getAdmin(`/api/admin/reports?from=${day}&to=${day}`)).sales.orders,salesBefore);
    assert.equal((await shopPost('/api/admin/orders/test',{id:'DR-NONE',test:true})).status,404);
    // an order taken on WhatsApp: a catalog line and a free line, a discount, paid in cash; it counts like any other
    const manual=await (await shopPost('/api/admin/orders/create',{customer:{name:'לקוח מהוואטסאפ',phone:'0521112233'},items:[{productId:'mug-classic',quantity:2,options:{}},{custom:true,name:'חולצה מודפסת',quantity:3,total:90}],delivery:'pickup',source:'whatsapp',paid:'cash',discount:10})).json();
    assert.equal(manual.entry.status,'in_review');assert.equal(manual.entry.source,'whatsapp');assert.equal(manual.entry.paid.method,'cash');assert.equal(manual.entry.total,manual.entry.items[0].total+90-10);assert.equal(manual.entry.items[1].kind,'custom');
    const setPrice=await (await shopPost('/api/admin/orders/preview',{items:[{productId:'mug-classic',quantity:2,options:{},total:70}],delivery:'standard'})).json();assert.equal(setPrice.subtotal,70);assert.equal(setPrice.shipping,29);
    assert.equal((await shopPost('/api/admin/orders/preview',{items:[{custom:true,name:'בלי מחיר',quantity:1}]})).status,400);
    const customerView=await (await post('/api/orders/lookup',{id:manual.entry.id,token:manual.entry.token})).json();assert.equal(customerView.paid,true);assert.equal(customerView.createdBy,undefined);assert.equal(customerView.source,undefined);assert.ok(!JSON.stringify(customerView).includes('test-admin'),'no admin user name reaches the customer');
    const withManual=await getAdmin(`/api/admin/reports?from=${day}&to=${day}`);assert.equal(withManual.sales.sources.find(x=>x.source==='whatsapp').orders,1);assert.ok(withManual.products.rows.some(r=>r.name==='חולצה מודפסת'));
    // a customer's tags and note, kept by phone; the pages carry a script policy (inline scripts by hash)
    const tagged=await (await shopPost('/api/admin/customers',{key:'052-111-2233',tags:['עסק','עסק'],note:'משלם בסוף החודש'})).json();assert.deepEqual(tagged.entry.tags,['עסק']);assert.equal(tagged.customers['0521112233'].note,'משלם בסוף החודש');
    assert.equal((await shopPost('/api/admin/customers',{key:'12',tags:[]})).status,404);
    const policy=(await fetch(base+'/category.html')).headers.get('content-security-policy');assert.match(policy,/script-src 'self' 'sha256-/);assert.match(policy,/frame-ancestors 'self'/);
    // script errors from the pages reach the admin (one entry with a count), the Google Shopping feed lists the products
    for (let i=0;i<2;i++) assert.equal((await post('/api/err',{message:'x is not defined',source:base+'/assets/js/store.js?v=1',line:10,page:'/cart.html'})).status,204);
    const errs=(await getAdmin('/api/admin/errors')).errors;assert.equal(errs[0].count,2);assert.equal(errs[0].source,'/assets/js/store.js');assert.deepEqual(errs[0].pages,['/cart.html']);
    const feed=await (await fetch(base+'/merchant-feed.xml')).text();assert.match(feed,/<g:price>\d+\.\d\d ILS<\/g:price>/);assert.match(feed,/product\.html\?id=mug-classic/);
    assert.equal(typeof (await (await fetch(base+'/api/catalog')).json()).together,'object');
    // a page that is not there is listed with a likely target; a redirect sends the next visitor on
    assert.equal((await fetch(base+'/shop/mug-classic',{redirect:'manual'})).status,404);
    const lost=await getAdmin('/api/admin/missing');const row=lost.paths.find(p=>p.path==='/shop/mug-classic');assert.equal(row.suggest.to,'/product.html?id=mug-classic');
    assert.equal((await shopPost('/api/admin/missing',{from:'/shop/mug-classic',to:row.suggest.to})).status,200);
    const redirected=await fetch(base+'/shop/mug-classic',{redirect:'manual'});assert.equal(redirected.status,301);assert.equal(redirected.headers.get('location'),'/product.html?id=mug-classic');
    // cancelling with a reason; a quote request turned into an order is closed with a note
    const toCancel=await (await shopPost('/api/admin/orders/create',{customer:{name:'בדיקת ביטול',phone:'0529998877'},items:[{custom:true,name:'פריט',quantity:1,total:10}]})).json();
    const cancelled=await (await shopPost('/api/admin/orders/status',{id:toCancel.entry.id,status:'cancelled',reason:'מחיר'})).json();assert.equal(cancelled.entry.cancelReason,'מחיר');
    assert.ok((await getAdmin(`/api/admin/reports?from=${day}&to=${day}`)).sales.cancelReasons.some(x=>x.reason==='מחיר'));
    const quoteId=Object.keys((await getAdmin('/api/admin/requests')).contacts.reduce((m,c)=>(m[c.id]=1,m),{}))[0];
    if(quoteId){const fromQuote=await (await shopPost('/api/admin/orders/create',{fromQuote:quoteId,customer:{name:'מבקשת',phone:'0521234500'},items:[{custom:true,name:'לפי הבקשה',quantity:1,total:100}]})).json();assert.equal(fromQuote.contact.status,'done');assert.ok(fromQuote.contact.notes.some(n=>/נוצרה הזמנה/.test(n.text)));}
    // the team: an invite link, a password the person chooses, only their areas, every action under their name
    const member=await (await shopPost('/api/admin/team',{action:'add',name:'נועה',username:'Noa.k',role:'counter'})).json();
    const invite=new URL(member.invite).searchParams.get('invite');assert.equal(member.users[0].username,'noa.k');assert.deepEqual(member.users[0].caps,['orders','customers','designs']);
    assert.equal((await (await fetch(base+'/api/admin-invite?token='+invite)).json()).name,'נועה');
    const choose=password=>fetch(base+'/api/admin-invite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:invite,password})});
    assert.equal((await choose('short')).status,400);
    const joined=await choose('a-long-staff-password');assert.equal(joined.status,200);const staff=joined.headers.get('set-cookie').split(';')[0];
    assert.equal((await choose('a-long-staff-password')).status,404,'an invite works once');
    const asStaff=(url,body)=>fetch(base+url,body?{method:'POST',headers:{Cookie:staff,'Content-Type':'application/json'},body:JSON.stringify(body)}:{headers:{Cookie:staff}});
    const mine=await (await asStaff('/api/admin/me')).json();assert.equal(mine.owner,false);assert.equal(mine.name,'נועה');
    const staffList=await (await asStaff('/api/admin/requests')).json();assert.deepEqual(staffList.jobs,{},'no supplier facts without the suppliers area');
    for (const url of ['/api/admin/suppliers','/api/admin/reports?from=2026-10-01&to=2026-10-02','/api/admin/products','/api/admin/team','/api/admin/mail']) assert.equal((await asStaff(url)).status,403,url);
    assert.equal((await asStaff('/api/admin/team',{action:'add',name:'x',username:'xxx',role:'manager'})).status,403);
    assert.equal((await asStaff('/api/admin/orders/note',{id:order.id,text:'נועה בדקה'})).status,200);
    assert.ok((await getAdmin('/api/admin/team')).activity.some(x=>x.user==='נועה'&&x.what==='הערה'));
    // an order given to a person: the owner's own name, who can take orders, a stranger refused, and taking it back
    assert.equal((await (await shopPost('/api/admin/team',{action:'owner',name:'הבעלים'})).json()).ownerName,'הבעלים');
    assert.deepEqual((await (await asStaff('/api/admin/people')).json()).people.map(p=>p.name),['הבעלים','נועה']);
    assert.equal((await asStaff('/api/admin/me').then(r=>r.json())).role,'counter');
    const given=await (await shopPost('/api/admin/orders/assign',{id:order.id,to:'noa.k'})).json();assert.equal(given.entry.assignedTo.name,'נועה');assert.equal(given.entry.assignedTo.by,'הבעלים');
    assert.equal((await shopPost('/api/admin/orders/assign',{id:order.id,to:'nobody'})).status,404);
    assert.ok((await (await asStaff('/api/admin/alerts')).json()).alerts.some(x=>x.to==='noa.k'&&/אצלך/.test(x.title)),'the person it was given to sees it in "מה חדש"');
    assert.ok(!(await (await asStaff('/api/admin/alerts')).json()).alerts.some(x=>x.kind==='system'),'no system news for staff');
    assert.equal((await shopPost('/api/admin/orders/status',{id:order.id,status:'in_review',expect:'not-this'})).status,409,'approve from a notification only while still new');
    assert.equal((await (await asStaff('/api/admin/orders/assign',{id:order.id,to:''})).json()).entry.assignedTo,undefined);
    assert.equal((await fetch(base+'/api/admin-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:'noa.k',password:'a-long-staff-password'})})).status,200);
    await shopPost('/api/admin/team',{action:'deactivate',id:member.users[0].id});
    assert.equal((await asStaff('/api/admin/requests')).status,401,'taken off the team: signed out');
    assert.equal((await fetch(base+'/api/admin-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:'noa.k',password:'a-long-staff-password'})})).status,401);
    // the visit counts: a step from the storefront is taken (204) and shows in the visits report; robots are not counted
    assert.equal((await post('/api/t',{step:'visit',sid:'cccccccccccccccc',host:'www.google.com'})).status,204);
    assert.equal((await fetch(base+'/api/t',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'Googlebot/2.1'},body:JSON.stringify({step:'visit',sid:'dddddddddddddddd'})})).status,204);
    const visits=(await getAdmin(`/api/admin/reports?from=${day}&to=${day}`)).funnel;assert.equal(visits.visit,1);assert.equal(visits.sources[0].source,'search');
    // the admin as an app: manifest and service worker are public; a device's subscription is checked, kept and removed
    const manifest=await (await fetch(base+'/admin-manifest.webmanifest')).json();assert.equal(manifest.start_url,'/admin/today');assert.equal(manifest.scope,'/admin');
    assert.match(await (await fetch(base+'/admin-sw.js')).text(),/showNotification/);
    const pushInfo=await getAdmin('/api/admin/push');assert.match(pushInfo.key,/^[A-Za-z0-9_-]{87}$/);assert.equal(pushInfo.devices,0);
    assert.equal((await shopPost('/api/admin/push/subscribe',{subscription:{endpoint:'https://push.example.test/x',keys:{p256dh:'x',auth:'y'}}})).status,400);
    const device=crypto.createECDH('prime256v1');device.generateKeys();
    const subscription={endpoint:'https://push.example.test/device-1',keys:{p256dh:device.getPublicKey().toString('base64url'),auth:crypto.randomBytes(16).toString('base64url')}};
    assert.equal((await (await shopPost('/api/admin/push/subscribe',{subscription,label:'מחשב'})).json()).devices,1);
    assert.equal((await (await shopPost('/api/admin/push/unsubscribe',{endpoint:subscription.endpoint})).json()).devices,0);
    assert.equal((await fetch(base+'/api/admin/push')).status,401);
    assert.match(await (await fetch(base+'/admin/today',{headers:{Authorization:auth}})).text(),/admin-search\.js/);
    assert.equal((await fetch(base+'/api/admin/site')).status,401);
  }finally{await new Promise(resolve=>server.close(resolve));assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(dir,{recursive:true});}
});
test('designer output is validated and kept with the line',()=>{
  const uploads={preview:{token:'p-token',name:'עיצוב.jpg',type:'image/jpeg'},photo:{token:'f-token',name:'photo.jpg',type:'image/jpeg'}};
  const design={v:1,preview:{id:'preview',token:'p-token'},print:{w:20,h:9.5,shape:'rect',turned:false},layout:1,bg:'#FFFFFF',cells:[{file:0,x:0.1,y:-0.05,zoom:1.2,fit:'fill',rotate:90}],texts:[{text:'לאבא הכי טוב',font:'amatic',color:'#14232F',size:0.16,x:0.5,y:0.8,effect:'stroke'}]};
  const line=quote(catalog,{items:[item({text:'',files:[{id:'photo',token:'f-token'}],design})]},uploads).items[0];
  assert.equal(line.design.preview.name,'עיצוב.jpg');assert.equal(line.design.texts[0].font,'amatic');assert.equal(line.design.cells[0].rotate,90);
  // a turned text keeps its angle; a straight one carries none
  assert.equal(line.design.texts[0].rotate,undefined);
  assert.equal(quote(catalog,{items:[item({text:'',files:[{id:'photo',token:'f-token'}],design:{...design,texts:[{...design.texts[0],rotate:-12.5}]}})]},uploads).items[0].design.texts[0].rotate,-12.5);
  // a text-only design is a design: no photo needed
  assert.equal(quote(catalog,{items:[item({text:'',design:{...design,cells:[{file:-1,x:0,y:0,zoom:1,fit:'fill',rotate:0}]}})]},uploads).items[0].files.length,0);
  for(const bad of [{...design,preview:{id:'preview',token:'wrong'}},{...design,texts:[{...design.texts[0],font:'comic'}]},{...design,texts:[{...design.texts[0],color:'red'}]},{...design,cells:[{...design.cells[0],file:3}]},{...design,cells:[{...design.cells[0],rotate:45}]},{...design,texts:[{...design.texts[0],rotate:400}]},{...design,v:2},{...design,layout:12}])
    assert.throws(()=>quote(catalog,{items:[item({files:[{id:'photo',token:'f-token'}],design:bad})]},uploads),JSON.stringify(bad).slice(0,80));
  assert.equal(quote(catalog,{items:[item({productId:'mug-gift-box',quantity:1,text:'',design})]},uploads).items[0].design,undefined,'packaging ignores designs');
});
test('every designable product has a print area for the designer',()=>{
  for(const p of catalog){assert.ok(p.print&&p.print.w>0&&p.print.h>0&&['rect','circle','heart'].includes(p.print.shape),p.id);if(p.print.shape!=='rect')assert.equal(p.print.w,p.print.h,p.id);}
});
