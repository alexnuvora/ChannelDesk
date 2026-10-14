import {admin} from '@/lib/mcp-oauth';
import {rssFeed} from '@/lib/ebay-feed';
import {refreshEbayFeed,type StoredFeed} from '@/lib/ebay-store';
import {appOrigin} from '@/lib/config';
export const dynamic='force-dynamic';
export const maxDuration=120;
export async function GET(_request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))return new Response('Feed not found',{status:404,headers});
 try{const {data,error}=await admin().from('ebay_feeds').select('*').eq('share_token',token).maybeSingle();if(error)throw error;if(!data)return new Response('Feed not found',{status:404,headers});
 const feed=await refreshEbayFeed(data as StoredFeed);if(feed.last_error||!feed.refreshed_at)return new Response('Feed refresh unavailable. Open ChannelDesk to review the connection.',{status:503,headers:{...headers,'Retry-After':'3600'}});
 return new Response(rssFeed(feed.name,appOrigin()+'/feeds/'+token+'/rss.xml',feed.items,feed.refreshed_at),{headers:{...headers,'Content-Type':'application/rss+xml; charset=utf-8'}});
 }catch{return new Response('Feed temporarily unavailable',{status:503,headers});}
}
