import {randomUUID} from 'node:crypto';
import {admin,assertWorkspaceAccess} from './mcp-oauth';
import {appOrigin} from './config';
import {MAX_MP4_BYTES,validateMp4} from './mp4';
import {downloadAttachment,fetchImageAttachment,type ImageMimeType} from './image-attachment';
type RightsBasis='user_uploaded'|'licensed'|'public_domain'|'ai_generated';

export const MAX_IMAGE_UPLOAD_BYTES=1024*1024;
export function decodeImageUpload(base64:string,mimeType:string){
 if(!base64||base64.length>4*Math.ceil(MAX_IMAGE_UPLOAD_BYTES/3)||base64.length%4!==0||! /^[A-Za-z0-9+/]*={0,2}$/.test(base64))throw new Error('Use standard base64 image bytes, up to 1 MiB.');
 const bytes=Buffer.from(base64,'base64');
 if(!bytes.length||bytes.length>MAX_IMAGE_UPLOAD_BYTES||bytes.toString('base64')!==base64)throw new Error('Invalid image data or image too large.');
 const png=bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR';
 const jpeg=bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217;
 const webp=bytes.length>=16&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length;
 if(!(mimeType==='image/png'&&png||mimeType==='image/jpeg'&&jpeg||mimeType==='image/webp'&&webp))throw new Error('Image signature does not match its declared JPEG, PNG or WebP type.');
 return bytes;
}
export async function uploadImage(input:{imageBase64:string;mimeType:'image/png'|'image/jpeg'|'image/webp';rightsBasis:'user_uploaded'|'licensed'|'public_domain'|'ai_generated'},workspaceId:string,actorId:string){
 await assertWorkspaceAccess(actorId,workspaceId,true);
 return storeAttachment(decodeImageUpload(input.imageBase64,input.mimeType),input.mimeType,input.rightsBasis,workspaceId);
}
export async function uploadImageFile(input:{file:{download_url:string;file_id:string;mime_type?:string;file_name?:string};rightsBasis:RightsBasis},workspaceId:string,actorId:string){
 await assertWorkspaceAccess(actorId,workspaceId,true);
 const {bytes,mimeType}=await fetchImageAttachment(input.file.download_url,input.file.mime_type);
 return storeAttachment(bytes,mimeType,input.rightsBasis,workspaceId);
}
export async function uploadVideoFile(input:Parameters<typeof uploadImageFile>[0],workspaceId:string,actorId:string){
 await assertWorkspaceAccess(actorId,workspaceId,true);
 const {bytes,mimeType}=await downloadAttachment(input.file.download_url,input.file.mime_type,['video/mp4'],MAX_MP4_BYTES,90000,validateMp4);
 return storeAttachment(bytes,mimeType,input.rightsBasis,workspaceId);
}
async function storeAttachment(bytes:Buffer,mimeType:ImageMimeType|'video/mp4',rightsBasis:RightsBasis,workspaceId:string){
 const id=randomUUID(),ext=mimeType==='image/jpeg'?'jpg':mimeType.split('/')[1];
 const key=workspaceId+'/'+id+(mimeType==='video/mp4'?'/video.':'/image.')+ext,db=admin(),sourceUrl=appOrigin()+'/media/'+id;
 const {error:uploadError}=await db.storage.from('channeldesk-media').upload(key,bytes,{contentType:mimeType,upsert:false,cacheControl:'3600'});
 if(uploadError)throw new Error('Media upload failed.');
 const {error:rowError}=await db.from('media_assets').insert({id,workspace_id:workspaceId,storage_key:key,mime_type:mimeType,source_url:sourceUrl,rights_basis:rightsBasis});
 if(rowError){await db.storage.from('channeldesk-media').remove([key]);throw new Error('Media metadata could not be saved.');}
 return {mediaId:id,mimeType,sourceUrl,bytes:bytes.length};
}
