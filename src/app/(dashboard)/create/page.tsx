import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {CreateWizard} from './create-wizard';
export default async function Create({searchParams}:{searchParams:Promise<{error?:string;success?:string;date?:string;media?:string;draft?:string;link?:string;title?:string}>}){
 const p=await searchParams;
 const supabase=await createClient();
 let draftCaption="";if(p.draft){const {data:draft}=await supabase.from("publications").select("text,state").eq("id",p.draft).in("state",["draft","rejected"]).maybeSingle();draftCaption=draft?.text||"";}
 const [{data:accounts,error:accountsError},{data:assets,error:mediaError}]=await Promise.all([
  supabase.from('social_connections').select('id,network,display_name,workspace_id,scopes').in('network',['facebook','instagram','pinterest','tiktok','youtube']).eq('active',true).order('network'),
  supabase.from('media_assets').select('id,mime_type,source_url,storage_key,duration_ms,workspace_id').order('created_at',{ascending:false}).limit(100)
 ]);
 return <><div className="page-title"><div><h1>Create a post</h1><p className="muted">Choose your channels and prepare your next post.</p></div><Link className="button secondary-button" href="/media">Media library</Link></div>
 {p.error&&<p className="notice error" role="alert">{p.error}</p>}
 {p.success&&<p className="notice" role="status">{p.success}</p>}
 {accountsError&&<p className="notice error">Unable to load connected accounts.</p>}
 {mediaError&&<p className="notice error">Unable to load your media library.</p>}
 {!accountsError&&!mediaError&&!(accounts||[]).length?<section className="panel cd-quiet-empty"><h2>Connect a social account first</h2><p>Add an account to start creating posts.</p><Link className="button" href="/connections">Connect account</Link></section>:null}
 {!accountsError&&!mediaError&&!!(accounts||[]).length&&<CreateWizard initialCaption={draftCaption} initialLink={p.link} initialTitle={p.title} accounts={accounts||[]} assets={assets||[]} initialMediaId={p.media} initialDate={p.date}/>}
 </>;
}