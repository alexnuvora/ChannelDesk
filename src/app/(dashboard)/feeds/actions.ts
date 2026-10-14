'use server';
import {randomBytes,createHash} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {createClient} from '@/lib/supabase/server';
import {admin,assertWorkspaceAccess} from '@/lib/mcp-oauth';
import {feedInput,parseFeedSource,safeEbayImage,type FeedInput,type FeedItem} from '@/lib/ebay-feed';
import {refreshEbayFeed,type StoredFeed} from '@/lib/ebay-store';
import {z} from 'zod';
async function actor(){const s=await createClient();const {data:{user}}=await s.auth.getUser();if(!user)throw new Error('Sign in to manage feeds.');return user.id;}
export async function saveEbayFeed(raw:FeedInput){
 const input=feedInput.parse(raw);parseFeedSource(input);const user=await actor();await assertWorkspaceAccess(user,input.workspaceId,true);
 const db=admin();const existing=await db.from('ebay_feeds').select('*').eq('id',input.id).maybeSingle();if(existing.error)throw new Error('Feed storage is unavailable.');
 if(existing.data){if(existing.data.workspace_id!==input.workspaceId)throw new Error('Feed not found.');return existing.data as StoredFeed;}
 const {data,error}=await db.from('ebay_feeds').insert({id:input.id,workspace_id:input.workspaceId,name:input.name,config:input,share_token:randomBytes(32).toString('base64url')}).select('*').single();
 if(error)throw new Error('The feed could not be saved. Refresh before trying again.');
 const result=await refreshEbayFeed(data as StoredFeed,true);revalidatePath('/feeds');return result;
}
async function loadFeed(id:string){z.string().uuid().parse(id);const user=await actor();const {data,error}=await admin().from('ebay_feeds').select('*').eq('id',id).maybeSingle();if(error||!data)throw new Error('Feed not found.');await assertWorkspaceAccess(user,data.workspace_id,true);return {feed:data as StoredFeed,user};}
export async function refreshFeed(id:string){const {feed}=await loadFeed(id);const result=await refreshEbayFeed(feed,true);revalidatePath('/feeds');return result;}
export async function removeFeed(id:string){await loadFeed(id);const {error}=await admin().from('ebay_feeds').delete().eq('id',id);if(error)throw new Error('Feed could not be deleted.');revalidatePath('/feeds');}
export async function rotateFeedLink(id:string){await loadFeed(id);const {data,error}=await admin().from('ebay_feeds').update({share_token:randomBytes(32).toString('base64url')}).eq('id',id).select('*').single();if(error)throw new Error('Feed link could not be renewed.');revalidatePath('/feeds');return data as StoredFeed;}
function stableId(value:string){const h=createHash('sha256').update(value).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
export async function prepareEbayPost(id:string,itemId:string){
 const {feed,user}=await loadFeed(id),item=feed.items.find((i:FeedItem)=>i.id===itemId);if(!item)throw new Error('Refresh this feed and choose an available listing.');
 const db=admin(),mediaId=stableId(feed.workspace_id+':ebay-image:'+item.id),draftId=stableId(feed.workspace_id+':ebay-draft:'+item.id);
 const {data:existing}=await db.from('media_assets').select('id').eq('id',mediaId).eq('workspace_id',feed.workspace_id).maybeSingle();
 if(!existing){const r=await fetch(safeEbayImage(item.image),{redirect:'error',signal:AbortSignal.timeout(20000)});const type=(r.headers.get('content-type')||'').split(';')[0];if(!r.ok||!['image/jpeg','image/png','image/webp'].includes(type))throw new Error('The eBay image could not be downloaded.');
 const reader=r.body?.getReader();if(!reader)throw new Error('Empty listing image.');const chunks:Uint8Array[]=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8*1024*1024)throw new Error('Listing image is larger than 8 MB.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 const bytes=Buffer.concat(chunks),key=feed.workspace_id+'/ebay/'+mediaId+'.'+(type==='image/jpeg'?'jpg':type.split('/')[1]);
 const upload=await db.storage.from('channeldesk-media').upload(key,bytes,{contentType:type,upsert:true});if(upload.error)throw new Error('The listing image could not be saved.');
 const saved=await db.from('media_assets').upsert({id:mediaId,workspace_id:feed.workspace_id,storage_key:key,mime_type:type,source_url:item.image},{onConflict:'id',ignoreDuplicates:true});if(saved.error)throw new Error('The listing image could not be registered.');}
 const text=item.description.slice(0,Math.max(0,2198-item.url.length))+'\n\n'+item.url;
 const draft=await db.from('publications').upsert({id:draftId,workspace_id:feed.workspace_id,author_id:user,text,state:'draft'},{onConflict:'id',ignoreDuplicates:true});if(draft.error)throw new Error('The draft could not be saved.');
 const link=await db.from('publication_media').upsert({publication_id:draftId,media_id:mediaId,position:0});if(link.error)throw new Error('The draft image could not be linked.');
 return '/create?draft='+draftId+'&media='+mediaId+'&link='+encodeURIComponent(item.url)+'&title='+encodeURIComponent(item.title.slice(0,100));
}
