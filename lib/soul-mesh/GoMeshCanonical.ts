/** Protocol compatibility — derived from CC–RO verified N01 98c6ceb and N06
 * 1411e340, not a new transport/authority. Go encoding/json sorts nested map
 * keys and escapes HTML characters. Do not fall back after a failed signature.
 */
import { createHmac,timingSafeEqual } from 'node:crypto';
type Wire = {protocol:string;contractVersion:string;id:string;correlationId:string;source:string;target:string;kind:string;capability?:string;payload:unknown;timestamp:number;nonce?:string;hmac?:string;meta?:{transport?:string;nonce?:string}};
function val(v:unknown):string{
 if(v==null)return 'null';
 if(typeof v==='string')return JSON.stringify(v).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 if(typeof v==='number'){if(!Number.isFinite(v))throw new Error('MESH_NONFINITE_NUMBER');return JSON.stringify(v);}
 if(typeof v==='boolean')return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(val).join(',')+']';
 if(typeof v==='object'){const record=v as Record<string,unknown>;return '{'+Object.keys(record).filter(k=>record[k]!==undefined).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))).map(k=>val(k)+':'+val(record[k])).join(',')+'}';}
 throw new Error('MESH_UNSUPPORTED_WIRE_VALUE');
}
function struct(fields:ReadonlyArray<readonly[string,unknown]>):string{return '{'+fields.map(([k,v])=>val(k)+':'+val(v)).join(',')+'}'}
function digest(v:string,key:string):string{if(Buffer.byteLength(key,'utf8')<32)throw new Error('MESH_HMAC_SECRET_TOO_SHORT');return createHmac('sha256',key).update(v,'utf8').digest('hex')}
export function signGoRequest(m:Wire,key:string,nonce:string):string{return digest(struct([
 ['protocol',m.protocol],['contractVersion',m.contractVersion],['id',m.id],['correlationId',m.correlationId],['source',m.source],['target',m.target],
 ['kind',m.kind],['capability',m.capability??''],['payload',m.payload],['timestamp',m.timestamp],['transport',m.meta?.transport??null],['meta',m.meta??null],['nonce',nonce]
]),key)}
export function signGoLegacyResponse(m:Wire,key:string,nonce:string):string{return digest(struct([
 ['version','1.0'],['contractVersion',m.contractVersion],['messageId',m.id],['source',m.source],['target',m.target],['timestamp',m.timestamp],['nonce',nonce],
 ['correlationId',m.correlationId],['type',m.kind==='error'?'ERROR':'TASK_RESULT'],['payload',{capability:m.capability??'',payload:m.payload??{}}]
]),key)}
export function verifyGoLegacyResponse(request:Wire,m:Wire,key:string,now=Date.now()):boolean{
 if(request.target!=='N07'||m.source!=='N07'||m.target!==request.source||m.protocol!==request.protocol||m.contractVersion!==request.contractVersion||m.correlationId!==request.correlationId||m.capability!==request.capability||!['response','error'].includes(m.kind)||!Number.isFinite(m.timestamp)||Math.abs(now-m.timestamp)>30000)return false;
 const nonce=String(m.nonce??m.meta?.nonce??'').trim(),hmac=String(m.hmac??'').trim();
 if(!nonce||!/^[a-f0-9]{64}$/i.test(hmac))return false;
 try{return timingSafeEqual(Buffer.from(hmac,'hex'),Buffer.from(signGoLegacyResponse(m,key,nonce),'hex'))}catch{return false}
}
