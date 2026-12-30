/** Same contract consumer in N04/N05/N06. Transport remains the native signed
 * peer client of each nucleus; this helper cannot dispatch or own SARA itself. */
import { createHash } from 'node:crypto';
export type SaraMeshMode='direct'|'shadow'|'canary'|'active';
export type SaraMeshSender=(capability:string,payload:Record<string,unknown>,correlationId:string)=>Promise<unknown>;
export const saraMeshMode=():SaraMeshMode=>{
 const value=(process.env.SOUL_SARA_MESH_MODE??'direct').trim();
 if(!['direct','shadow','canary','active'].includes(value))throw new Error('SARA_MESH_MODE_INVALID');
 return value as SaraMeshMode;
};
export const saraMeshReady=()=>Boolean((process.env.SOUL_MESH_N01_URL??'').trim()&&Buffer.byteLength((process.env.SOUL_MESH_HMAC_SECRET??'').trim(),'utf8')>=32);
export function saraMeshConfigured(direct:boolean):boolean{
 try{return saraMeshMode()==='active'?saraMeshReady():saraMeshMode()==='canary'?Boolean(saraMeshReady()&&direct):direct;}catch{return false}
}
export function selectSaraMesh(capability:string):boolean{
 const m=saraMeshMode();
 return m==='active'||(m==='canary'&&(process.env.SOUL_SARA_MESH_CANARY??'').split(',').map(x=>x.trim()).includes(capability));
}
function object(v:unknown):v is Record<string,unknown>{return Boolean(v)&&typeof v==='object'&&!Array.isArray(v)}
export async function saraMeshRelay(send:SaraMeshSender,capability:string,payload:Record<string,unknown>,correlationId:string):Promise<Record<string,unknown>>{
 if(!saraMeshReady())throw new Error('SARA_MESH_NOT_CONFIGURED');
 if(!object(payload))throw new Error('SARA_PAYLOAD_MUST_BE_OBJECT');
 const reply=await send(capability,payload,correlationId);
 if(!object(reply)||reply.contract!=='soul.sara.mesh-relay/1'||reply.owner!=='SARA'||reply.provider!=='SARA'||reply.gateway!=='N01'||reply.capability!==capability||reply.correlationId!==correlationId||reply.upstreamCorrelationVerified!==true||!object(reply.payload))throw new Error('SARA_MESH_RECEIPT_INVALID');
 return reply.payload;
}
export function saraMeshRoute(path:string,body:unknown):{capability:string,payload:Record<string,unknown>}|null{
 const routes:Record<string,string>={'/health':'sara.health','/v1/capabilities':'sara.capabilities','/v1/state':'sara.state','/v1/audit':'sara.audit','/v1/regenerate':'sara.regenerate','/v1/ccro/validate':'sara.ccro.validate','/v1/ccro/state':'sara.ccro.describe','/v1/ccro/transition':'sara.ccro.transition','/v1/ccro/reopen':'sara.ccro.reopen'};
 const base=Object.prototype.hasOwnProperty.call(routes,path)?routes[path]:undefined;
 if(base)return{capability:base+'@1.0.0',payload:object(body)?body:{}};
 if(path.startsWith('/v1/trace/'))return{capability:'sara.trace@1.0.0',payload:{cycle_id:decodeURIComponent(path.slice('/v1/trace/'.length))}};
 return null;
}
export async function saraShadowRead(send:SaraMeshSender,cap:string,payload:Record<string,unknown>,correlation:string,primary:Record<string,unknown>){
 if(saraMeshMode()!=='shadow'||!saraMeshReady())return;
 const start=Date.now(),correlationSha256=createHash('sha256').update(correlation).digest('hex');
 try{
  const secondary=await saraMeshRelay(send,cap,payload,correlation);
  const same=JSON.stringify(Object.keys(primary).sort())===JSON.stringify(Object.keys(secondary).sort());
  console.info(JSON.stringify({event:'sara.mesh.shadow',capability:cap,correlationSha256,status:same?'MATCHED_SHAPE':'DIVERGED_SHAPE',latencyMs:Date.now()-start,scope:'READ_ONLY_SHAPE_ONLY'}));
 }catch{console.info(JSON.stringify({event:'sara.mesh.shadow',capability:cap,correlationSha256,status:'UNCONFIRMED',latencyMs:Date.now()-start}));}
}

// New governance routes have no legacy direct authority. Canary must select
// the exact versioned capability; active mode uses the existing native Mesh.
export async function saraCCROMeshRequest(send:SaraMeshSender,operation:'describe'|'validate'|'transition'|'reopen',payload:Record<string,unknown>,correlationId:string):Promise<Record<string,unknown>>{
 if(!['describe','validate','transition','reopen'].includes(operation))throw new Error('SARA_CCRO_OPERATION_INVALID');
 const capability='sara.ccro.'+operation+'@1.0.0';
 if(!selectSaraMesh(capability))throw new Error('SARA_CCRO_MESH_NOT_SELECTED');
 if(!correlationId.trim())throw new Error('SARA_CORRELATION_ID_REQUIRED');
 return saraMeshRelay(send,capability,payload,correlationId);
}
