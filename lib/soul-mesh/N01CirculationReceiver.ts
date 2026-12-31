import {observeSandhiEffect,sandhiObservationEnabled} from './SandhiObservation';
import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
// Server-local observation subscriber; does not replace existing Mesh, user tools, or provider execution.
export const nativeObservationBus=new EventEmitter();
export const EVENT='soul.event.deliver@1.0.0';
export const CONTROL='soul.vagus.regulate@1.0.0';
const OWNER='N05';
const id=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(s);
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const mac=(key:string,part:string,cap:string,corr:string,p:unknown)=>createHmac('sha256',key).update('soul.n01.circulation/1'+part+'\n'+cap+'\n'+corr+'\n'+JSON.stringify(p)).digest('hex');
const nativeOrigin=(v:string)=>/^N0[1-7]$/.test(v)&&v!==OWNER;
const mediators:Record<string,string>={SARA:'N01',CCRO:'N01',JEV:'N07'};
const origins=[...Array.from({length:7},(_,i)=>'N0'+(i+1)),...Object.keys(mediators)];
const allowedOrigin=(v:string)=>nativeOrigin(v)||(Object.hasOwn(mediators,v)&&process.env.SOUL_ORIGIN_CIRCULATION_V3_ENABLED==='true');
// Mesh ingress authenticates the physical source. Logical authority requires an exact mediator plus its own end-to-end proof below.
const originOf=(m:{source:string;payload:unknown}):string=>{
 const claimed=record(m.payload)?m.payload.origin:undefined;
 if(typeof claimed==='string'&&Object.hasOwn(mediators,claimed)){
  if(!allowedOrigin(claimed)||m.source!==mediators[claimed])throw err('CIRCULATION_IDENTITY');
  return claimed;
 }
 if(!nativeOrigin(m.source))throw err('CIRCULATION_IDENTITY');
 return m.source;
};
const v3=(key:string,part:string,origin:string,target:string,cap:string,corr:string,body:string)=>createHmac('sha256',key).update('soul.circulation/3'+part+'\n'+origin+'\n'+target+'\n'+cap+'\n'+corr+'\n'+body).digest('hex');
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
 constructor(private readonly target:string,private readonly key:string,private readonly clock=Date.now,private readonly origin="N01"){
   if(target!==OWNER||!allowedOrigin(origin)||Buffer.byteLength(key)<32)throw err('CIRCULATION_CONFIG_INVALID',503);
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
 async receive(m:Inbound):Promise<Record<string,unknown>>{
   if(m.protocol!=='soul-mesh/1'||m.contractVersion!=='1.1.0'||originOf(m)!==this.origin||m.target!==this.target||m.kind!=='request'||!(m.capability===EVENT||m.capability===CONTROL)||!id(m.correlationId)||!Number.isFinite(m.timestamp)||Math.abs(Date.now()-m.timestamp)>30000||!record(m.payload))throw err('CIRCULATION_IDENTITY');
   let p:Record<string,unknown>;
   if(this.origin==='N01'){
      const {originProof,...data}=m.payload;p=data;
      if(Buffer.byteLength(JSON.stringify(p))>8192)throw err('CIRCULATION_PAYLOAD_BOUND',413);
      if(!equal(mac(this.key,'',m.capability,m.correlationId,p),originProof))throw err('CIRCULATION_AUTH_REQUIRED',403);
   }else{
      const outer=m.payload;
      if(!exact(outer,['origin','target','body_b64','originProof'])||outer.origin!==this.origin||outer.target!==this.target)throw err('CIRCULATION_IDENTITY');
      const body=outer.body_b64;
      if(typeof body!=='string'||body.length>10924||!equal(v3(this.key,'',this.origin,this.target,m.capability,m.correlationId,body),outer.originProof))throw err('CIRCULATION_AUTH_REQUIRED',403);
      const bytes=Buffer.from(body,'base64');
      if(bytes.length>8192||bytes.toString('base64')!==body)throw err('CIRCULATION_PAYLOAD_BOUND',413);
      try{const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!record(value))throw Error();p=value}catch{throw err('CIRCULATION_PAYLOAD_INVALID')}
   }
   if(p.origin!==this.origin||p.target!==this.target)throw err('CIRCULATION_IDENTITY');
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
      // Native regulated admission was confirmed by the subscribed consumer before generating an observation.
      if(!event&&receipt.state==='APPLIED'&&sandhiObservationEnabled()){
       observeSandhiEffect({
        operation:'soul.vagus.regulate@1.0.0',correlation:m.correlationId,origin:this.origin,
        structuring:'Authenticated admission limit',manifesting:'Changed active observation admission budget',
        input:p,validation:{commandId:identifier,origin:this.origin,target:this.target,subscriber:'nativeObservationBus',confirmed:true},effect:receipt,
        beginMeasure:{factor:p.processingRateFactor,priority:p.priority},middleMeasure:{subscriberConfirmed:true},endMeasure:{before:receipt.before,after:receipt.after,ttlSeconds:receipt.ttlSeconds},
        scope:'PROCESS_LOCAL_FEDERATED_OBSERVATION_ADMISSION_ONLY',
       });
      }
      if(this.origin==='N01')return {...receipt,consumerProof:mac(this.key,'/receipt',m.capability,m.correlationId,receipt)};
      const receipt_b64=Buffer.from(JSON.stringify({...receipt,origin:this.origin})).toString('base64');
      return {receipt_b64,consumerProof:v3(this.key,'/receipt',this.origin,this.target,m.capability,m.correlationId,receipt_b64)};
   }finally{this.inflight--;this.receipts.delete(identifier);this.admitted.delete(identifier)}
 }
 dispose(){this.offEvent();this.offControl()}
}
const receivers=new Map<string,{key:string,receiver:N01CirculationReceiver}>();
const keyFor=(origin:string)=>process.env[origin==='N01'?'SOUL_N01_CIRCULATION_'+OWNER+'_KEY':'SOUL_CIRCULATION_'+origin+'_'+OWNER+'_KEY']||'';
const configured=(origin:string)=>{
 if(!allowedOrigin(origin))return false;
 const key=keyFor(origin);
 return Buffer.byteLength(key)>=32&&![process.env.SOUL_MESH_SECRET,process.env.SOUL_MESH_HMAC_SECRET,process.env.SOUL_MESH_TOKEN,process.env.SOUL_N01_CIRCULATION_KEY,process.env.SOUL_LOGICAL_SARA_GATEWAY_KEY,process.env.SOUL_LOGICAL_CCRO_GATEWAY_KEY,process.env.SOUL_LOGICAL_JEV_GATEWAY_KEY].includes(key)&&!origins.some(peer=>peer!==origin&&allowedOrigin(peer)&&keyFor(peer)===key);
};
export function n01CirculationEnabled(){return process.env.SOUL_N01_CIRCULATION_ENABLED==='true'}
export function n01CirculationReady(){
 return n01CirculationEnabled()&&process.env.SOUL_MESH_HOST==='127.0.0.1'&&Buffer.byteLength(process.env.SOUL_MESH_HMAC_SECRET||'')>=32&&origins.some(configured);
}
export async function receiveN01Circulation(m:Inbound){
 if(!n01CirculationEnabled())throw err('CIRCULATION_DISABLED',503);
 const origin=originOf(m);
 if(!(process.env.SOUL_MESH_HOST==='127.0.0.1'&&Buffer.byteLength(process.env.SOUL_MESH_HMAC_SECRET||'')>=32)||!configured(origin))throw err('CIRCULATION_CONFIG_INVALID',503);
 const key=keyFor(origin);
 let entry=receivers.get(origin);
 // A changed secret requires a controlled process restart; never reset replay state.
 if(entry&&entry.key!==key)throw err('CIRCULATION_CONFIG_INVALID',503);
 if(!entry){entry={key,receiver:new N01CirculationReceiver(OWNER,key,Date.now,origin)};receivers.set(origin,entry);}
 return entry.receiver.receive(m);
}
