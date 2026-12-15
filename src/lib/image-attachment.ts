import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import {isPublicAddress,validateMediaUrl} from './media-fetch';

export const MAX_ATTACHMENT_IMAGE_BYTES=10*1024*1024;
export const IMAGE_MIME_TYPES=['image/jpeg','image/png','image/webp'] as const;
export type ImageMimeType=typeof IMAGE_MIME_TYPES[number];
export function detectImageMime(bytes:Buffer):ImageMimeType{
 if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR')return 'image/png';
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217)return 'image/jpeg';
 if(bytes.length>=16&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length)return 'image/webp';
 throw new Error('Choose a JPEG, PNG or WebP image with a valid signature.');
}
export function validateAttachmentImage(bytes:Buffer,declared?:string,responseType?:string){
 if(!bytes.length||bytes.length>MAX_ATTACHMENT_IMAGE_BYTES)throw new Error('Image must be between 1 byte and 10 MiB.');
 const mimeType=detectImageMime(bytes);
 for(const raw of [declared,responseType]){
  const type=raw?.split(';')[0].trim().toLowerCase();
  if(type&&type!=='application/octet-stream'&&type!==mimeType)throw new Error('Image signature does not match its declared type.');
 }
 return {bytes,mimeType};
}
export async function fetchImageAttachment(raw:string,declared?:string){
 return downloadAttachment(raw,declared,IMAGE_MIME_TYPES,MAX_ATTACHMENT_IMAGE_BYTES,30000,validateAttachmentImage);
}
export async function downloadAttachment<T>(raw:string,declared:string|undefined,types:readonly string[],limit:number,timeout:number,validate:(bytes:Buffer,declared?:string,responseType?:string)=>T){
 // Never log or return the temporary download URL, which may contain credentials.
 const signal=AbortSignal.timeout(timeout);
 async function download(value:string,remaining:number):Promise<T>{
  let url:URL;try{url=validateMediaUrl(value);}catch{throw new Error('A valid public HTTPS attachment download URL is required.');}
  if(signal.aborted)throw new Error('Attachment download timed out.');
  const addresses=await lookup(url.hostname,{all:true,verbatim:true}).catch(()=>[]);
  if(!addresses.length||addresses.some(a=>!isPublicAddress(a.address)))throw new Error('Attachment must resolve only to public internet addresses.');
  const pinned=addresses[0];
  const res=await new Promise<import('node:http').IncomingMessage>((resolve,reject)=>{
   const req=request(url,{method:'GET',agent:false,signal,headers:{Accept:[...types,'application/octet-stream'].join(','),'Accept-Encoding':'identity'},lookup:(_host,options,callback)=>{if(options.all)callback(null,[pinned]);else callback(null,pinned.address,pinned.family);}},resolve);
   req.on('error',()=>reject(new Error('Attachment download failed or expired.')));req.end();
  });
  if(res.statusCode&&[301,302,303,307,308].includes(res.statusCode)){
   const location=res.headers.location;res.destroy();if(!location||remaining<=0)throw new Error('Attachment redirects exceeded the limit.');
   let next:string;try{next=new URL(location,url).href;}catch{throw new Error('Invalid attachment redirect.');}
   return download(next,remaining-1);
  }
  const declaredLength=res.headers['content-length'],size=declaredLength===undefined?undefined:Number(declaredLength);
  const encoding=res.headers['content-encoding'];
  const responseType=(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
  if(res.statusCode!==200||(encoding&&encoding!=='identity')||(size!==undefined&&(!Number.isSafeInteger(size)||size<1||size>limit))||(responseType&&!types.some(t=>t===responseType)&&responseType!=='application/octet-stream')){
   res.destroy();throw new Error('Attachment is unavailable, unsupported, or too large.');
  }
  const chunks:Buffer[]=[];let total=0;
  try{
   for await(const chunk of res){const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);total+=part.length;if(total>limit)throw new Error('Attachment too large.');chunks.push(part);}
  }catch{res.destroy();throw new Error('Attachment download interrupted or exceeded the size limit.');}
  if(size!==undefined&&size!==total)throw new Error('Attachment length did not match.');
  return validate(Buffer.concat(chunks,total),declared,responseType);
 }
 return download(raw,3);
}
