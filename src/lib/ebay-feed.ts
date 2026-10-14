import {z} from 'zod';

const ebayHosts = /^(?:www\.)?ebay\.(?:co\.uk|com|de|fr|it|es|ie|com\.au|ca)$/i;
export function ebayUrl(raw:string) {
 const u=new URL(raw.trim());
 if(u.protocol!=='https:'||!ebayHosts.test(u.hostname)||u.username||u.password||u.port)throw new Error('Use a full HTTPS eBay shop, seller or listing link.');
 return u;
}
export function listingId(raw:string) {
 const u=ebayUrl(raw),id=u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})(?:\/|$)/)?.[1];
 if(!id)throw new Error('Use the full eBay item link, including its item number.');
 return id;
}
export const feedInput=z.object({id:z.string().uuid(),workspaceId:z.string().uuid(),name:z.string().trim().min(1).max(80),mode:z.enum(['seller','listings']),source:z.string().trim().min(1).max(12000),sellerUsername:z.string().trim().max(64).default(''),keywords:z.string().trim().max(100).default(''),marketplace:z.enum(['EBAY_GB','EBAY_US','EBAY_DE','EBAY_FR','EBAY_IT','EBAY_ES','EBAY_AU','EBAY_CA']).default('EBAY_GB')});
export type FeedInput=z.infer<typeof feedInput>;
export function parseFeedSource(input:FeedInput) {
 if(input.mode==='listings'){
  const links=input.source.split(/\s+/).filter(Boolean);if(links.length>25)throw new Error('Add up to 25 listing links per feed.');
  return {ids:[...new Set(links.map(listingId))],seller:'',shop:null};
 }
 const u=ebayUrl(input.source);
 const seller=input.sellerUsername||u.searchParams.get('_ssn')||(/^\/usr\/([^/]+)/.exec(u.pathname)?.[1]??'');
 if(seller&&!/^[\w.*-]{1,64}$/.test(seller))throw new Error('Check the eBay seller username.');
 const shop=/^\/str\/[^/]+/.test(u.pathname)?u.href:null;
 if(!seller&&!shop)throw new Error('Use an eBay /usr/ seller link or /str/ shop link.');
 return {ids:[] as string[],seller,shop};
}
export function plainDescription(html:string) {
 const clean=html.replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<\s*(?:br\b[^>]*|\/p|\/div|\/li|\/h[1-6])\s*>/gi,'\n').replace(/<[^>]*>/g,'');
 return clean.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,code:string)=>{const entities:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};if(code[0]!=='#')return entities[code.toLowerCase()]||'';const n=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):parseInt(code.slice(1),10);return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';}).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[ \t]+/g,' ').replace(/[ \t]*\n[ \t]*/g,'\n').replace(/\n\s*\n+/g,'\n\n').trim().slice(0,15000);
}
export type FeedItem={id:string;title:string;description:string;image:string;url:string;publishedAt:string};
export function safeEbayImage(raw:string){const u=new URL(raw);if(u.protocol!=='https:'||!/(^|\.)ebayimg\.com$/i.test(u.hostname)||u.username||u.password||u.port)throw new Error('The listing image is not hosted by eBay.');return u.href;}
export const xml=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
export function rssFeed(name:string,url:string,items:FeedItem[],updated:string){
 return '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>'+xml(name)+'</title><link>'+xml(new URL(url).origin)+'</link><description>eBay listing descriptions and images</description><atom:link href="'+xml(url)+'" rel="self" type="application/rss+xml"/><lastBuildDate>'+new Date(updated).toUTCString()+'</lastBuildDate><ttl>60</ttl>'+items.map(i=>'<item><guid isPermaLink="false">ebay:'+xml(i.id)+'</guid><title>'+xml(i.title)+'</title><link>'+xml(ebayUrl(i.url).href)+'</link><description>'+xml('<img src="'+xml(safeEbayImage(i.image))+'" alt="'+xml(i.title)+'"/><p>'+xml(i.description).replace(/\n/g,'<br/>')+'</p>')+'</description><media:content url="'+xml(safeEbayImage(i.image))+'" medium="image"/><media:thumbnail url="'+xml(i.image)+'"/><pubDate>'+new Date(i.publishedAt).toUTCString()+'</pubDate></item>').join('')+'</channel></rss>';
}
