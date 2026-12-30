import {randomUUID} from 'node:crypto';
import {nativeObservationBus} from './N01CirculationReceiver';
export type CirculationReceipt={state:string;detail?:string;evidence?:unknown};
type Outbound={origin:'N05';target:string;eventId?:string;commandId?:string;correlationId?:string;causationId?:string;type?:string;data?:Record<string,unknown>;command?:string;processingRateFactor?:number;priority?:number};
type Dispatch=(mechanism:'EVENT_BUS'|'VAGUS',message:Outbound)=>Promise<CirculationReceipt>;
const validTargets=new Set(['N01','N02','N03','N04','N06','N07','SARA','CCRO','JEV']);
type Pending={message:Outbound;resolve:(r:CirculationReceipt)=>void;queuedAt:number};
/** Explicit source facade. Existing native server EventEmitter supplies observation pub/sub;
 * remote regulation has a distinct bounded priority queue, not anonymous events.
 */
export class N05FederatedCirculation{
 private readonly pending=new Map<string,{receipt?:CirculationReceipt;invoked:number}>();
 private readonly commands:Pending[]=[];private active=0;private scheduled=false;private closed=false;
 private readonly off:()=>void;
 constructor(private readonly dispatch:Dispatch){
  const subscriber=(signal:{payload:Outbound;source:string;target:string;complete:(work:Promise<void>)=>void})=>{
   const msg=signal.payload;const state=this.pending.get(msg.eventId??'');
   if(!state||state.invoked||signal.source!=='N05'||signal.target!==msg.target)return;
   state.invoked++;
   signal.complete((async()=>{try{state.receipt=await this.dispatch('EVENT_BUS',msg)}catch(e){state.receipt={state:'FAILED',detail:String((e as Error)?.message??e)}}})());
  };
  nativeObservationBus.on('soul.observation.outbound',subscriber);
  this.off=()=>{nativeObservationBus.off('soul.observation.outbound',subscriber)};

 }
 async publish(target:string,data:Record<string,unknown>){
  if(this.closed||!validTargets.has(target)||this.pending.size>=32)throw new Error('N05_EVENT_ROUTE_OR_CAPACITY');
  const copy=structuredClone(data);if(Buffer.byteLength(JSON.stringify(copy))>4096)throw new Error('N05_EVENT_BOUND');
  const eventId=randomUUID(),correlationId=randomUUID();
  const message:Outbound={origin:'N05',target,eventId,correlationId,type:'soul.observation',data:copy};
  const state:{receipt?:CirculationReceipt;invoked:number}={invoked:0};this.pending.set(eventId,state);
  try{let work:Promise<void>|undefined;nativeObservationBus.emit('soul.observation.outbound',{source:'N05',target,payload:structuredClone(message),complete:(p:Promise<void>)=>{work=p}});if(work)await work;if(state.invoked!==1||!state.receipt)throw new Error('N05_EVENT_SOURCE_SUBSCRIBER_UNCONFIRMED');return {eventId,correlationId,sourceSubscriberInvocations:state.invoked,...state.receipt};}
  finally{this.pending.delete(eventId);}
 }
 regulate(target:string,factor:number,priority=.85):Promise<CirculationReceipt>{
  if(this.closed||!validTargets.has(target)||!Number.isFinite(factor)||factor<.1||factor>1||!Number.isFinite(priority)||priority<0||priority>1||this.commands.length>=32)return Promise.resolve({state:'REJECTED',detail:'N05_VAGUS_ROUTE_OR_CAPACITY'});
  const message:Outbound={origin:'N05',target,commandId:randomUUID(),causationId:randomUUID(),command:'calm',processingRateFactor:factor,priority};
  return new Promise(resolve=>{this.commands.push({message,resolve,queuedAt:Date.now()});this.schedule()});
 }
 private schedule(){if(this.scheduled||this.closed)return;this.scheduled=true;setTimeout(()=>{this.scheduled=false;this.drain()},0)}
 private drain(){
  this.commands.sort((a,b)=>(b.message.priority??0)-(a.message.priority??0));
  while(this.active<3&&this.commands.length&&!this.closed){
    const item=this.commands.shift()!;
    if(Date.now()-item.queuedAt>30000){item.resolve({state:'REJECTED',detail:'N05_VAGUS_EXPIRED'});continue}
    this.active++;let timer:ReturnType<typeof setTimeout>;
    const work=Promise.resolve().then(()=>this.dispatch('VAGUS',item.message));
    void work.then(()=>{this.active--;this.schedule()},()=>{this.active--;this.schedule()});
    const timeout=new Promise<CirculationReceipt>(resolve=>{timer=setTimeout(()=>resolve({state:'UNCONFIRMED',detail:'N05_VAGUS_EFFECT_TIMEOUT'}),15000)});
    void Promise.race([work,timeout]).then(item.resolve,e=>item.resolve({state:'UNCONFIRMED',detail:String(e)})).finally(()=>clearTimeout(timer));
  }
 }
 dispose(){this.closed=true;this.off();for(const item of this.commands.splice(0))item.resolve({state:'REJECTED',detail:'N05_VAGUS_STOPPED_BEFORE_DISPATCH'})}
}
