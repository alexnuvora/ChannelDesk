import test from 'node:test';
import assert from 'node:assert/strict';
import {listingId,ebayUrl,plainDescription,rssFeed,parseFeedSource,safeEbayImage} from '../src/lib/ebay-feed';
import {importEbay} from '../src/lib/ebay-import';
const config={id:'11111111-1111-4111-8111-111111111111',workspaceId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Products',mode:'listings' as const,source:'https://www.ebay.co.uk/itm/name/123456789012',marketplace:'EBAY_GB' as const,sellerUsername:'',keywords:''};
test('eBay inputs accept canonical listings and seller profiles, reject arbitrary URLs',()=>{
 assert.equal(listingId(config.source),'123456789012');assert.deepEqual(parseFeedSource({...config,source:config.source+'\n'+config.source}).ids,['123456789012']);
 assert.equal(parseFeedSource({...config,mode:'seller',source:'https://www.ebay.co.uk/usr/real-seller'}).seller,'real-seller');
 for(const url of ['http://www.ebay.co.uk/itm/123456789012','https://ebay.co.uk.evil.com/itm/123456789012','https://localhost/','https://user:secret@www.ebay.com/','https://www.ebay.com:9999/'])assert.throws(()=>ebayUrl(url));
 assert.throws(()=>safeEbayImage('https://evil.com/a.jpg'));
});
test('descriptions and RSS escape unsafe markup while preserving text and item identity',()=>{
 const desc=plainDescription('<style>.x{}</style><p>Gold &amp; pearls</p><script>alert(1)</script><p>Size &#163;20</p>');assert.equal(desc,'Gold & pearls\nSize £20');
 const item={id:'v1|123|0',title:'Pearls <&>',description:'Text <script> & "quote"',image:'https://i.ebayimg.com/images/g/test/s-l1600.jpg',url:config.source,publishedAt:'2026-10-01T12:00:00Z'};
 const rss=rssFeed('Shop & products','https://example.com/feed',[item],'2026-10-14T12:00:00Z');assert(rss.includes('Shop &amp; products'));assert(!rss.includes('<script>'));assert(rss.includes('<media:content'));assert(rss.includes('ebay:v1|123|0'));assert(rss.includes('&amp;lt;script&amp;gt;'));
});
test('eBay import uses official item details, skips sold items and keeps stable dates',async()=>{
 const original=globalThis.fetch;process.env.EBAY_CLIENT_ID='test-id';process.env.EBAY_CLIENT_SECRET='test-secret';const calls:string[]=[];
 globalThis.fetch=async input=>{const url=String(input);calls.push(url);return Response.json(url.includes('/oauth2/')?{access_token:'test-token',expires_in:7200}:{itemId:'v1|123456789012|0',title:'Product',description:'<p>Original description</p>',image:{imageUrl:'https://i.ebayimg.com/item.jpg'},itemWebUrl:config.source});};
 try{const first=await importEbay(config);assert.equal(first.items[0].description,'Original description');const second=await importEbay(config,first.items);assert.equal(second.items[0].publishedAt,first.items[0].publishedAt);assert(calls.some(u=>u.includes('legacy_item_id=123456789012')));
 globalThis.fetch=async()=>Response.json({itemEndDate:'2020-01-01T00:00:00Z'});assert.equal((await importEbay(config)).items.length,0);
 }finally{globalThis.fetch=original;delete process.env.EBAY_CLIENT_ID;delete process.env.EBAY_CLIENT_SECRET;}
});
