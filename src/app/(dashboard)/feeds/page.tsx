import {createClient} from '@/lib/supabase/server';
import {ebayConfigured} from '@/lib/ebay-import';
import {appOrigin} from '@/lib/config';
import {FeedManager} from './feed-manager';
export default async function Feeds(){const s=await createClient();const {data:{user}}=await s.auth.getUser();if(!user)return null;
 const {data:members,error:me}=await s.from('workspace_members').select('workspace_id,role,workspaces(name)').eq('user_id',user.id);
 const {data:feeds,error}=await s.from('ebay_feeds').select('*').order('created_at',{ascending:false});
 if(me||error)return <section className="panel"><h1>eBay feeds</h1><p className="notice error">Feed storage could not be loaded. Please try again shortly.</p></section>;
 return <FeedManager initialFeeds={feeds||[]} origin={appOrigin()} configured={ebayConfigured()} workspaces={(members||[]).filter(m=>['owner','admin','editor'].includes(m.role)).map(m=>({id:m.workspace_id,name:(m.workspaces as unknown as {name:string})?.name||'Workspace'}))}/>;
}
