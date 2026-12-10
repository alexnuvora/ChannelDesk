import * as z from 'zod/v4';
import {authenticateBrowserRelay,claimBrowserInspection,finishBrowserInspection,browserResultSchema} from '@/lib/oracle-browser';
import {readBoundedBody} from '@/lib/read-bounded-body';
import {logFailure} from '@/lib/config';
export const runtime='nodejs';
const headers={'Cache-Control':'no-store'};
const command=z.discriminatedUnion('action',[
 z.object({action:z.literal('claim')}).strict(),
 z.object({action:z.literal('finish'),id:z.string().uuid(),leaseToken:z.string().uuid(),result:browserResultSchema}).strict()
]);
export async function POST(request:Request){
 if(!authenticateBrowserRelay(request.headers.get('authorization')))return Response.json({error:'unauthorized'},{status:401,headers});
 let parsed;
 try{parsed=command.parse(JSON.parse(await readBoundedBody(request,1300000)));}catch{return Response.json({error:'invalid_request'},{status:400,headers});}
 try{
  if(parsed.action==='claim')return Response.json({job:await claimBrowserInspection()},{headers});
  const accepted=await finishBrowserInspection(parsed.id,parsed.leaseToken,parsed.result);
  return Response.json({accepted},{status:accepted?200:409,headers});
 }catch(e){logFailure('oracle_browser.relay.failed',e);return Response.json({error:'temporarily_unavailable'},{status:503,headers});}
}
