import {createHash,createPublicKey,timingSafeEqual} from 'node:crypto';
import * as z from 'zod/v4';
const b64=/^[A-Za-z0-9+/]+={0,2}$/;
export const setupUserCommand=z.discriminatedUnion('action',[
 z.object({action:z.literal('config'),workspaceId:z.string().uuid()}).strict(),
 z.object({action:z.literal('current'),workspaceId:z.string().uuid()}).strict(),
 z.object({action:z.literal('start'),workspaceId:z.string().uuid(),id:z.string().uuid(),wrappedKey:z.string().length(512).regex(b64)}).strict(),
 z.object({action:z.literal('status'),workspaceId:z.string().uuid(),id:z.string().uuid()}).strict(),
 z.object({action:z.literal('step'),workspaceId:z.string().uuid(),id:z.string().uuid(),seq:z.number().int().min(1).max(500),kind:z.enum(['step','save']),command:z.string().min(24).max(16000).regex(b64)}).strict(),
 z.object({action:z.literal('revoke'),workspaceId:z.string().uuid(),id:z.string().uuid()}).strict()
]);
export const setupHostCommand=z.discriminatedUnion('action',[
 z.object({action:z.literal('claim')}).strict(),
 z.object({action:z.literal('finish'),id:z.string().uuid(),lease:z.string().uuid(),seq:z.number().int().min(0).max(500),state:z.enum(['ready','saved','failed']),frame:z.string().max(1200000).regex(b64).nullable()}).strict()
]);
export function setupPublicKey(){
 const key=process.env.FACEBOOK_SETUP_PUBLIC_KEY||'';
 if(!/^[a-f0-9]{64}$/.test(process.env.FACEBOOK_SETUP_RELAY_SHA256||'')||!b64.test(key)||key.length>1024)return null;
 try{const parsed=createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'});return parsed.asymmetricKeyType==='rsa'&&parsed.asymmetricKeyDetails?.modulusLength===3072?key:null;}catch{return null;}
}
export function authenticateSetupHost(header:string|null){
 const expected=process.env.FACEBOOK_SETUP_RELAY_SHA256||'';
 const token=header?.startsWith('Bearer ')?header.slice(7):'';
 return /^[a-f0-9]{64}$/.test(expected)&&/^[A-Za-z0-9_-]{43}$/.test(token)&&timingSafeEqual(createHash('sha256').update(token,'ascii').digest(),Buffer.from(expected,'hex'));
}
