import {admin} from './mcp-oauth';
import {importEbay} from './ebay-import';
import type {FeedInput,FeedItem} from './ebay-feed';
export type StoredFeed={id:string;workspace_id:string;name:string;config:FeedInput;share_token:string;items:FeedItem[];refreshed_at:string|null;attempted_at:string;last_error:string|null};
export async function refreshEbayFeed(feed:StoredFeed,manual=false):Promise<StoredFeed>{
 const window=manual?60000:3600000;
 if(Date.parse(feed.attempted_at)>Date.now()-window)return feed;
 const db=admin(),now=new Date().toISOString();
 const {data:claim,error}=await db.from('ebay_feeds').update({attempted_at:now}).eq('id',feed.id).eq('attempted_at',feed.attempted_at).select('id').maybeSingle();
 if(error)throw new Error('The feed could not be refreshed.');if(!claim)return feed;
 try{const {items}=await importEbay(feed.config,feed.items);const updated={items,refreshed_at:now,last_error:null};const {error}=await db.from('ebay_feeds').update(updated).eq('id',feed.id).eq('attempted_at',now);if(error)throw new Error('Could not save the refreshed items.');return {...feed,...updated,attempted_at:now};}
 catch(e){const last_error=e instanceof Error?e.message:'eBay refresh failed.';await db.from('ebay_feeds').update({last_error}).eq('id',feed.id).eq('attempted_at',now);return {...feed,last_error,attempted_at:now};}
}
