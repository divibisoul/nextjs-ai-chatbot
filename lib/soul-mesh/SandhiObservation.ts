import {createHash} from 'node:crypto';
import {N05FederatedCirculation} from './N05FederatedCirculation';
import {signOrigin,verifyOwnerReceipt} from './OriginCirculationWire';
import {sendTo} from './peer-client';

/** Candidate producer only. CCRO evaluates; SARA owns durability. Legacy CONSUMED is not a fruit. */
const N05='N05';
const cap='soul.event.deliver@1.0.0';
type Facts={operation:string;correlation:string;origin:string;structuring:string;manifesting:string;input:unknown;validation:unknown;effect:unknown;beginMeasure:Record<string,unknown>;middleMeasure:Record<string,unknown>;endMeasure:Record<string,unknown>;scope:string};
type Status={cycle_id:string;state:'PENDING'|'TRANSPORT_ONLY'|'SANDHI_RESULT_RECEIVED'|'UNCONFIRMED'|'CAPACITY';sandhi?:unknown};
const statuses=new Map<string,Status>(),working=new Set<Promise<void>>();
const sha=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const enabled=()=>process.env.SOUL_SANDHI_OBSERVATION_ENABLED==='true';
export const sandhiObservationEnabled=enabled;
export const sandhiStatuses=()=>[...statuses.values()].map(s=>structuredClone(s));
export async function waitForSandhiIdle(){await Promise.allSettled([...working])}
async function publish(data:Record<string,unknown>){
 const circulation=new N05FederatedCirculation(async(kind,msg)=>{
  if(kind!=='EVENT_BUS'||msg.target!=='CCRO'||!msg.correlationId||!msg.eventId)throw new Error('SANDHI_ROUTE_INVALID');
  const corr=msg.correlationId;
  const key=process.env.SOUL_CIRCULATION_N05_CCRO_KEY??'';
  const packet=signOrigin(N05,'CCRO',cap,corr,msg,key);
  const response=await sendTo('N01','sara.origin.circulation@1.0.0',{capability:cap,packet},8000,0,corr);
  const receipt=verifyOwnerReceipt(N05,'CCRO',cap,corr,response.payload,key);
  const expected=createHash('sha256').update(Buffer.from(packet.body_b64,'base64')).digest('hex');
  if(receipt.state!=='CONSUMED'||receipt.eventId!==msg.eventId||receipt.bodySha256!==expected||receipt.ccro_validation!==true)throw new Error('SANDHI_N05_RECEIPT_INVALID');
  return {state:'CONSUMED',evidence:receipt};
 });
 try{return await circulation.publish('CCRO',data)}
 finally{circulation.dispose()}
}
/** Schedules one observation AFTER actual effect, without coupling the original response to delivery.
 * The bounded process-local set deliberately never evicts IDs: uncertain delivery is not retried.
 * Once full, new observations are not started. This is not restart-safe durability. */
export function observeSandhiEffect(f:Facts):void {
 if(!enabled())return;
 try{
  if(!/^[A-Za-z0-9._:-]{1,128}$/.test(f.correlation)||!f.operation||f.operation.length>128)return;
  const cycle_id=sha([N05,f.origin,f.operation,f.correlation]);
  if(statuses.has(cycle_id)||statuses.size>=4096)return;
  if(working.size>=4){statuses.set(cycle_id,{cycle_id,state:'CAPACITY'});return}
  const next_cycle_id=sha(['next',cycle_id]);
  const phase=(phase:string,state:string,value:unknown,measure:Record<string,unknown>)=>({phase,outcome:'OBSERVED',evidence:{artifact_sha256:sha(value),scope:f.scope,state,measure}});
  const data={kind:'ccro.sandhi.observation@1.0.0',cycle_id,next_cycle_id,prior_fruit_id:null,operation:f.operation,operation_correlation_id:f.correlation,fruit_poles:{structuring:f.structuring,manifesting:f.manifesting},phases:[phase('BEGINNING','INPUT_RECEIVED',f.input,f.beginMeasure),phase('MIDDLE','VALIDATED_AND_ROUTED',f.validation,f.middleMeasure),phase('END','EFFECT_APPLIED',f.effect,f.endMeasure)]};
  if(Buffer.byteLength(JSON.stringify(data))>4096||new Set(data.phases.map(p=>p.evidence.artifact_sha256)).size!==3)return;
  statuses.set(cycle_id,{cycle_id,state:'PENDING'});
  const task=(async()=>{
   try{
    const response=await publish(data);
    if(response.state!=='CONSUMED')throw new Error('SANDHI_DELIVERY_UNCONFIRMED');
    const receipt=response.evidence as Record<string,unknown>;
    const sandhi=receipt?.sandhi;
    statuses.set(cycle_id,sandhi&&typeof sandhi==='object'?{cycle_id,state:'SANDHI_RESULT_RECEIVED',sandhi:structuredClone(sandhi)}:{cycle_id,state:'TRANSPORT_ONLY'});
   }catch{statuses.set(cycle_id,{cycle_id,state:'UNCONFIRMED'})}
   const status=statuses.get(cycle_id)!;
   console.info('SANDHI_OBSERVATION_STATUS',JSON.stringify(status));
  })();
  working.add(task);void task.finally(()=>working.delete(task)).catch(()=>{});
 }catch{/* Observation cannot alter or repeat the completed native effect. */}
}
