import {feedInput,parseFeedSource,plainDescription,safeEbayImage,ebayUrl,type FeedInput,type FeedItem} from './ebay-feed';
import {readBoundedBody} from './read-bounded-body';
let cached:{value:string;expires:number}|null=null;
export function ebayConfigured(){return !!(process.env.EBAY_CLIENT_ID&&process.env.EBAY_CLIENT_SECRET);}
async function token(){
 if(cached&&cached.expires>Date.now()+60000)return cached.value;
 if(!ebayConfigured())throw new Error('Connect the eBay application in server settings to import listings.');
 const r=await fetch('https://api.ebay.com/identity/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(process.env.EBAY_CLIENT_ID+':'+process.env.EBAY_CLIENT_SECRET).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',scope:'https://api.ebay.com/oauth/api_scope'}),signal:AbortSignal.timeout(20000),redirect:'error',cache:'no-store'});
 const data=await r.json();if(!r.ok||!data.access_token)throw new Error('eBay application access failed. Check the production application credentials and Browse API access.');
 cached={value:data.access_token,expires:Date.now()+Number(data.expires_in)*1000};return cached.value;
}
async function api(path:string,marketplace:string){const r=await fetch('https://api.ebay.com/buy/browse/v1/'+path,{headers:{Authorization:'Bearer '+await token(),'X-EBAY-C-MARKETPLACE-ID':marketplace},signal:AbortSignal.timeout(20000),redirect:'error',cache:'no-store'});const data=await r.json();if(!r.ok){if(r.status===404)return null;throw new Error('eBay could not return listings (HTTP '+r.status+'). Check application access and the seller details.');}return data;}
async function shopSeller(url:string){
 const r=await fetch(ebayUrl(url),{redirect:'error',signal:AbortSignal.timeout(15000),cache:'no-store'});
 if(!r.ok)throw new Error('Add the seller username from the shop’s seller profile to identify this shop.');
 const html=await readBoundedBody(r,3*1024*1024);
 const names=[...new Set([...html.matchAll(/(?:https?:\/\/(?:www\.)?ebay\.[a-z.]+)?\/usr\/([a-zA-Z0-9_.*-]+)/g)].map(m=>m[1]))];
 if(names.length!==1)throw new Error('Add the seller username from the shop’s seller profile to identify this shop.');return names[0];
}
export async function importEbay(raw:FeedInput,previous:FeedItem[]=[]){
 const input=feedInput.parse(raw),source=parseFeedSource(input);await token();
 let ids=source.ids;
 if(input.mode==='seller'){
  const seller=source.seller||await shopSeller(source.shop!);
  const query=new URLSearchParams({filter:'sellers:{'+seller+'}',sort:'newlyListed',limit:'25',...(input.keywords?{q:input.keywords}:{})});
  const result=await api('item_summary/search?'+query,input.marketplace);ids=(result?.itemSummaries||[]).map((x:{itemId:string})=>x.itemId);
 }
 const items:FeedItem[]=[];let skipped=0;
 // Small batches bound provider load and total response size.
 for(let start=0;start<ids.length;start+=5){const rows=await Promise.all(ids.slice(start,start+5).map(id=>api(id.includes('|')?'item/'+encodeURIComponent(id):'item/get_item_by_legacy_id?legacy_item_id='+encodeURIComponent(id),input.marketplace)));for(const item of rows){
  if(!item||item.itemEndDate&&Date.parse(item.itemEndDate)<=Date.now()||item.estimatedAvailabilities?.some((a:{estimatedAvailabilityStatus:string})=>a.estimatedAvailabilityStatus==='OUT_OF_STOCK')){skipped++;continue;}
  const description=plainDescription(item.description||item.shortDescription||'');if(!description||!item.image?.imageUrl){skipped++;continue;}
  const id=String(item.itemId);items.push({id,title:String(item.title||'eBay listing'),description,image:safeEbayImage(item.image.imageUrl),url:ebayUrl(item.itemWebUrl).href,publishedAt:previous.find(i=>i.id===id)?.publishedAt||new Date().toISOString()});
 }}
 return {items,skipped};
}
