import {createHash,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {sendTo,type N05Peer} from '../lib/soul-mesh/peer-client';
import {N05FederatedCirculation} from '../lib/soul-mesh/N05FederatedCirculation';
import {signOrigin,verifyOwnerReceipt} from '../lib/soul-mesh/OriginCirculationWire';
const targets=(process.env.N05_V3_TARGETS??'N01,N02,N03,N04,N06,N07,SARA,CCRO,JEV').split(',');
const rows:Record<string,unknown>[]=[];
const output=process.env.N05_THREE_PROOF_OUTPUT!;
const save=async(target:string,mechanism:string,result:Record<string,unknown>)=>{rows.push({origin:'N05',target,mechanism,...result});await writeFile(output,JSON.stringify(rows,null,2));console.log(target,mechanism,result.state)};
const pair={request:{state:{fixture:'N05 local contract'},model:'fixture',questions:{route:{type:'choice',instructions:'route',criteria:{one:'first',two:null}}}},response:{model:'fixture',answers:{route:{type:'choice',choice:'one',probabilities:{one:.9,two:.1}}}}};
const sara=async(cap:string,p:unknown,corr:string)=>{const r=(await sendTo('N01',cap,p,8000,0,corr)).payload as any;if(r.owner!=='SARA'||r.gateway!=='N01'||r.correlationId!==corr||r.upstreamCorrelationVerified!==true)throw Error('SARA_MESH_RECEIPT_INVALID');return r.payload};
const source=new N05FederatedCirculation(async(kind,msg)=>{
 const corr=msg.correlationId??msg.causationId!,cap=kind==='EVENT_BUS'?'soul.event.deliver@1.0.0':'soul.vagus.regulate@1.0.0',key=process.env['SOUL_CIRCULATION_N05_'+msg.target+'_KEY']!;
 const packet=signOrigin('N05',msg.target,cap,corr,msg,key);
 const mediated=msg.target==='SARA'||msg.target==='CCRO';
 const response=await sendTo((mediated?'N01':msg.target==='JEV'?'N07':msg.target) as N05Peer,mediated?'sara.origin.circulation@1.0.0':cap,mediated?{capability:cap,packet}:packet,8000,0,corr);
 const r=verifyOwnerReceipt('N05',msg.target,cap,corr,response.payload,key);
 if(['N07','JEV','SARA','CCRO'].includes(msg.target))assert.equal(r.bodySha256,createHash('sha256').update(Buffer.from(packet.body_b64,'base64')).digest('hex'));
 if(msg.target==='CCRO'&&kind==='EVENT_BUS')assert.equal(r.ccro_validation,true);
 if(msg.target==='JEV')assert.equal(r.provider_executed,false);
 if(kind==='EVENT_BUS'){assert.equal(r.eventId,msg.eventId);assert.equal(r.state,'CONSUMED');if(!['N07','JEV','SARA','CCRO'].includes(msg.target))assert.equal(r.dataSha256,createHash('sha256').update(JSON.stringify(msg.data)).digest('hex'))}
 else{assert.equal(r.commandId,msg.commandId);assert.equal(r.after,Math.max(1,Math.floor(8*msg.processingRateFactor!)));assert.ok(r.state==='APPLIED'||r.state==='NO_EFFECT');}
 return {state:String(r.state),evidence:r};
});
(async()=>{try{
 for(const target of targets){
  const corr=randomUUID();
  let p:any;
  if(target==='SARA'){p=await sara('sara.audit@1.0.0',{input:'autonomia transparência consentimento integridade'},corr);assert.equal(p.operation,'audit')}
  else if(target==='CCRO'){p=await sara('sara.ccro.validate@1.0.0',{},corr);assert.equal(p.result?.valid,true)}
  else if(target==='JEV'){p=(await sendTo('N07','jev.guardrail.validate@1.0.0',pair,8000,0,corr)).payload;const j=JSON.parse(p.metadata.jev_evidence_json);assert.equal(j.valid,true);assert.equal(j.provider_executed,false)}
  else{p=(await sendTo(target as N05Peer,'mesh.ping',{source:'N05',purpose:'v3-native'},8000,0,corr)).payload;assert.ok(p.ok===true&&(p.nucleus===target||target==='N03'&&p.handler==='N03.mesh.ping'))}
  await save(target,'MESH',{state:target.startsWith('N0')?'AUTHENTICATED_TRANSPORT_RECEIVED':'BOUNDED_NATIVE_OPERATION_VERIFIED',correlationId:corr,evidence:p});
  const e=await source.publish(target,{origin:'N05',fixture:true,value:17});assert.equal(e.state,'CONSUMED');await save(target,'EVENT_BUS',e);
  const c=await source.regulate(target,.5);assert.equal(c.state,'APPLIED');assert.equal((c.evidence as any).before,8);
  const admitted=[];for(let i=0;i<4;i++){const r=await source.publish(target,{index:i});assert.equal(r.state,'CONSUMED');admitted.push(r.eventId)}
  const refused=await source.publish(target,{index:4});assert.equal(refused.state,'FAILED');assert.match(refused.detail??'',/MESH_REMOTE_ERROR/);
  const repeat=await source.regulate(target,.5);assert.equal(repeat.state,'NO_EFFECT');
  const again=await source.publish(target,{index:5});assert.equal(again.state,'FAILED');assert.match(again.detail??'',/MESH_REMOTE_ERROR/);
  await save(target,'VAGUS',{...c,admitted,refused,repeat,again});
 }
}finally{source.dispose()}})().catch(e=>{console.error(e);process.exitCode=1});
