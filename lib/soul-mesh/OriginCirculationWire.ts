// Protocol v3 inherited from N02 #70, same wire contract with own origin/target.
import {createHmac,timingSafeEqual} from 'node:crypto';
const ops=new Set(['soul.event.deliver@1.0.0','soul.vagus.regulate@1.0.0']);
const id=(s:string)=>/^[A-Za-z0-9._:-]{1,128}$/.test(s);
const domains=new Set(['N01','N02','N03','N04','N05','N06','N07','SARA','CCRO','JEV']);
const mac=(key:string,part:string,origin:string,target:string,cap:string,corr:string,body:string)=>createHmac('sha256',key).update('soul.circulation/3'+part+'\n'+origin+'\n'+target+'\n'+cap+'\n'+corr+'\n'+body).digest('hex');
function context(origin:string,target:string,cap:string,corr:string,key:string){if(!domains.has(origin)||!domains.has(target)||origin===target||!ops.has(cap)||!id(corr)||Buffer.byteLength(key)<32)throw Error('CIRCULATION_CONTEXT_INVALID')}
export function signOrigin(origin:string,target:string,cap:string,corr:string,payload:{origin:string,target:string},key:string){
 context(origin,target,cap,corr,key);
 if(payload.origin!==origin||payload.target!==target)throw Error('CIRCULATION_IDENTITY');
 const body=Buffer.from(JSON.stringify(payload));if(body.length>8192)throw Error('CIRCULATION_PAYLOAD_BOUND');
 const body_b64=body.toString('base64');
 return {origin,target,body_b64,originProof:mac(key,'',origin,target,cap,corr,body_b64)};
}
export function verifyOwnerReceipt(origin:string,target:string,cap:string,corr:string,payload:unknown,key:string):Record<string,unknown>{
 context(origin,target,cap,corr,key);
 if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==2)throw Error('CIRCULATION_RECEIPT_INVALID');
 const {receipt_b64,consumerProof}=payload as Record<string,unknown>;
 if(typeof receipt_b64!=='string'||receipt_b64.length>10924||typeof consumerProof!=='string'||!/^[a-f0-9]{64}$/.test(consumerProof)||!timingSafeEqual(Buffer.from(consumerProof,'hex'),Buffer.from(mac(key,'/receipt',origin,target,cap,corr,receipt_b64),'hex')))throw Error('CIRCULATION_RECEIPT_AUTH_INVALID');
 const bytes=Buffer.from(receipt_b64,'base64');if(bytes.length>8192||bytes.toString('base64')!==receipt_b64)throw Error('CIRCULATION_RECEIPT_INVALID');
 const receipt=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!receipt||receipt.origin!==origin||!(receipt.target===target||receipt.consumer===target)||!(receipt.correlationId===corr||receipt.causationId===corr))throw Error('CIRCULATION_RECEIPT_IDENTITY');
 return receipt;
}
