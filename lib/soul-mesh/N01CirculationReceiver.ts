import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
// Server-local observation subscriber; does not replace existing Mesh, user tools, or provider execution.
const nativeObservationBus=new EventEmitter();
export const EVENT='soul.event.deliver@1.0.0';
export const CONTROL='soul.vagus.regulate@1.0.0';
const OWNER='N05';
const id=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(s);
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const mac=(key:string,part:string,cap:string,corr:string,p:unknown)=>createHmac('sha256',key).update('soul.n01.circulation/1'+part+'\n'+cap+'\n'+corr+'\n'+JSON.stringify(p)).digest('hex');
const equal=(a:string,b:unknown)=>typeof b==='string'&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const err=(code:string,status=422)=>Object.assign(new Error(code),{status});
type Inbound={protocol:string;contractVersion:string;source:string;target:string;kind:string;capability?:string;correlationId:string;timestamp:number;payload:unknown};
type Delivery={payload:Record<string,unknown>;correlationId:string;admissionToken:string};
type Receipt=Record<string,unknown>&{state:string};
export class N01CirculationReceiver {
 private readonly seen=new Map<string,number>();
 private readonly receipts=new Map<string,Receipt>();
 private readonly admitted=new Map<string,{token:string;correlation:string}>();
 private readonly history:Receipt[]=[];
 private readonly offEvent:()=>void;private readonly offControl:()=>void;
 private state={limit:8,used:0,expires:0};private inflight=0;
 constructor(private readonly target:string,private readonly key:string,private readonly clock=Date.now){
   if(target!==OWNER||Buffer.byteLength(key)<32)throw err('CIRCULATION_CONFIG_INVALID',503);
   const onEvent=(message:Delivery)=>this.consume(message),onControl=(message:Delivery)=>this.regulate(message);
   nativeObservationBus.on('soul.observation.received',onEvent);nativeObservationBus.on('soul.vagus.control',onControl);
   this.offEvent=()=>{nativeObservationBus.off('soul.observation.received',onEvent)};
   this.offControl=()=>{nativeObservationBus.off('soul.vagus.control',onControl)};
 }
 private window(){if(this.clock()>=this.state.expires)this.state={limit:8,used:0,expires:this.clock()+10000};return this.state}
 private consume(message:Delivery){
   const p=message.payload;const allowed=this.admitted.get(String(p.eventId));if(!allowed||allowed.token!==message.admissionToken||allowed.correlation!==message.correlationId)return;
   const receipt={state:'CONSUMED',consumer:this.target,eventId:p.eventId,correlationId:message.correlationId,scope:'PROCESS_LOCAL_OBSERVATION_SUBSCRIBER',dataSha256:digest(p.data)};
   this.history.push(structuredClone(receipt));if(this.history.length>100)this.history.shift();
   this.receipts.set(String(p.eventId),receipt);
 }
 private regulate(message:Delivery){
   const p=message.payload;const allowed=this.admitted.get(String(p.commandId));if(!allowed||allowed.token!==message.admissionToken||allowed.correlation!==message.correlationId)return;const state=this.window(),before=state.limit,after=Math.max(1,Math.floor(8*Number(p.processingRateFactor)));
   // Repeated same-tone commands cannot refresh the admission budget or TTL.
   if(before!==after)this.state={limit:after,used:0,expires:this.clock()+10000};
   const r={state:before===after?'NO_EFFECT':'APPLIED',target:this.target,commandId:p.commandId,causationId:message.correlationId,effect:'OBSERVATION_ADMISSION_LIMIT',before,after,ttlSeconds:10,scope:'PROCESS_LOCAL_FEDERATED_OBSERVATION_ADMISSION_ONLY'};
   this.history.push(structuredClone(r));if(this.history.length>100)this.history.shift();this.receipts.set(String(p.commandId),r);
 }
 async receive(m:Inbound):Promise<Receipt>{
   if(m.protocol!=='soul-mesh/1'||m.contractVersion!=='1.1.0'||m.source!=='N01'||m.target!==this.target||m.kind!=='request'||!(m.capability===EVENT||m.capability===CONTROL)||!id(m.correlationId)||!Number.isFinite(m.timestamp)||Math.abs(Date.now()-m.timestamp)>30000||!record(m.payload))throw err('CIRCULATION_IDENTITY');
   const {originProof,...p}=m.payload;
   if(Buffer.byteLength(JSON.stringify(p))>8192)throw err('CIRCULATION_PAYLOAD_BOUND',413);
   if(!equal(mac(this.key,'',m.capability,m.correlationId,p),originProof))throw err('CIRCULATION_AUTH_REQUIRED',403);
   if(p.origin!=='N01'||p.target!==this.target)throw err('CIRCULATION_IDENTITY');
   const event=m.capability===EVENT;
   let identifier:string;
   if(event){
      if(!exact(p,['origin','target','eventId','correlationId','type','data'])||!id(p.eventId)||p.correlationId!==m.correlationId||p.type!=='soul.observation'||!record(p.data)||Buffer.byteLength(JSON.stringify(p.data))>4096)throw err('CIRCULATION_EVENT_INVALID');
      identifier=p.eventId;
   }else{
      if(!exact(p,['origin','target','commandId','causationId','command','processingRateFactor','priority'])||!id(p.commandId)||p.causationId!==m.correlationId||p.command!=='calm'||typeof p.processingRateFactor!=='number'||!Number.isFinite(p.processingRateFactor)||p.processingRateFactor<.1||p.processingRateFactor>1||typeof p.priority!=='number'||!Number.isFinite(p.priority)||p.priority<0||p.priority>1)throw err('CIRCULATION_CONTROL_INVALID');
      identifier=p.commandId;
   }
   for(const [k,t] of this.seen)if(this.clock()-t>=120000)this.seen.delete(k);
   if(this.seen.has(identifier))throw err('CIRCULATION_DUPLICATE',409);
   if(this.seen.size>=4096||this.inflight>=3)throw err('CIRCULATION_CAPACITY',429);
   this.seen.set(identifier,this.clock());
   if(event){const state=this.window();if(state.used>=state.limit)throw err('CIRCULATION_RATE_LIMIT',429);state.used++;}
   this.inflight++;const admissionToken=randomUUID();this.admitted.set(identifier,{token:admissionToken,correlation:m.correlationId});
   try{
      nativeObservationBus.emit(event?'soul.observation.received':'soul.vagus.control',{payload:structuredClone(p),correlationId:m.correlationId,admissionToken});
      const receipt=this.receipts.get(identifier);if(!receipt)throw err('CIRCULATION_SUBSCRIBER_UNCONFIRMED',502);
      return {...receipt,consumerProof:mac(this.key,'/receipt',m.capability,m.correlationId,receipt)};
   }finally{this.inflight--;this.receipts.delete(identifier);this.admitted.delete(identifier)}
 }
 dispose(){this.offEvent();this.offControl()}
}
let receiver:N01CirculationReceiver|undefined;
export function n01CirculationEnabled(){return process.env.SOUL_N01_CIRCULATION_ENABLED==='true'}
export function n01CirculationReady(){
 const key=process.env['SOUL_N01_CIRCULATION_'+OWNER+'_KEY']||'';
 return n01CirculationEnabled()&&process.env.SOUL_MESH_HOST==='127.0.0.1'&&Buffer.byteLength(process.env.SOUL_MESH_HMAC_SECRET||'')>=32&&Buffer.byteLength(key)>=32&&![process.env.SOUL_MESH_SECRET,process.env.SOUL_MESH_HMAC_SECRET,process.env.SOUL_MESH_TOKEN,process.env.SOUL_N01_CIRCULATION_KEY].includes(key);
}
export async function receiveN01Circulation(m:Inbound){
 if(!n01CirculationEnabled())throw err('CIRCULATION_DISABLED',503);
 const key=process.env['SOUL_N01_CIRCULATION_'+OWNER+'_KEY']||'';
 if(process.env.SOUL_MESH_HOST!=='127.0.0.1'||Buffer.byteLength(process.env.SOUL_MESH_HMAC_SECRET||'')<32||Buffer.byteLength(key)<32||[process.env.SOUL_MESH_SECRET,process.env.SOUL_MESH_HMAC_SECRET,process.env.SOUL_MESH_TOKEN,process.env.SOUL_N01_CIRCULATION_KEY].includes(key))throw err('CIRCULATION_CONFIG_INVALID',503);
 receiver??=new N01CirculationReceiver(OWNER,key);
 return receiver.receive(m);
}
