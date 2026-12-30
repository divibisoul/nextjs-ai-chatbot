import assert from 'node:assert/strict';
import {createHash,createHmac,randomUUID} from 'node:crypto';
(async()=>{
process.env.SOUL_SANDHI_OBSERVATION_ENABLED='true';
process.env.SOUL_MESH_N01_URL='http://127.0.0.1:12345/api/soul-mesh';
const key='local-pair-key-exact-32-chars-minimum';
const meshKey='local-mesh-key-exact-32-chars-minimum';
process.env.SOUL_CIRCULATION_N05_CCRO_KEY=key;
process.env.SOUL_MESH_HMAC_SECRET=meshKey;
const dig=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
const mac=(k:string,s:string)=>createHmac('sha256',k).update(s).digest('hex');
let fail=false,forge=false,compact=false;const packets:any[]=[];
globalThis.fetch=async(_url,init)=>{
 const request=JSON.parse(String(init?.body));
 assert.equal(request.target,'N01');
 assert.equal(request.capability,'sara.origin.circulation@1.0.0');
 const cap=request.payload.capability;const packet=request.payload.packet;
 assert.equal(cap,'soul.event.deliver@1.0.0');
 assert.equal(packet.origin,'N05');
 assert.equal(packet.target,'CCRO');
 const corr=request.correlationId;
 assert.equal(packet.originProof,mac(key,'soul.circulation/3\nN05\nCCRO\n'+cap+'\n'+corr+'\n'+packet.body_b64));
 const body=JSON.parse(Buffer.from(packet.body_b64,'base64').toString());
 packets.push(body);
 if(fail)throw new Error('uncertain');
 const receipt={origin:'N05',consumer:'CCRO',state:'CONSUMED',eventId:body.eventId,correlationId:corr,bodySha256:dig(Buffer.from(packet.body_b64,'base64')),ccro_validation:true,...(compact?{sandhi:{state:'TEST_SIGNED_RESULT'}}:{})};
 const receipt_b64=Buffer.from(JSON.stringify(receipt)).toString('base64');
 const payload={receipt_b64,consumerProof:forge?'0'.repeat(64):mac(key,'soul.circulation/3/receipt\nN05\nCCRO\n'+cap+'\n'+corr+'\n'+receipt_b64)};
 const response={protocol:'soul-mesh/1',contractVersion:'1.1.0',id:randomUUID(),correlationId:corr,source:'N01',target:'N05',kind:'response',capability:request.capability,payload,timestamp:Date.now(),nonce:randomUUID().replaceAll('-','')};
 const hmac=mac(meshKey,JSON.stringify({version:'1.0',contractVersion:response.contractVersion,messageId:response.id,source:response.source,target:response.target,timestamp:response.timestamp,nonce:response.nonce,correlationId:response.correlationId,type:'TASK_RESULT',payload:{capability:response.capability,payload}}));
 const signer=await import('./SoulMeshHmac');
 return new Response(JSON.stringify(signer.signCanonicalSoulMeshResponse(request,payload,'response',meshKey).message),{status:200});
};
const {sandhiStatuses,waitForSandhiIdle}=await import('./SandhiObservation');
function verify(data:any){
 assert.equal(data.kind,'ccro.sandhi.observation@1.0.0');
 assert.equal(data.cycle_id.length,64);assert.notEqual(data.cycle_id,data.next_cycle_id);
 assert.equal(data.prior_fruit_id,null);
 assert.deepEqual(data.phases.map((x:any)=>x.phase),['BEGINNING','MIDDLE','END']);
 assert.deepEqual(data.phases.map((x:any)=>x.evidence.state),['INPUT_RECEIVED','VALIDATED_AND_ROUTED','EFFECT_APPLIED']);
 assert.equal(new Set(data.phases.map((x:any)=>x.evidence.artifact_sha256)).size,3);
 assert.equal(data.phases.every((x:any)=>/^[0-9a-f]{64}$/.test(x.evidence.artifact_sha256)),true);
 assert.ok(Buffer.byteLength(JSON.stringify(data))<=4096);
}
const {N01CirculationReceiver,CONTROL,EVENT}=await import('./N01CirculationReceiver');
 const receiver=new N01CirculationReceiver('N05',key);
 function command(corr:string,factor:number){
  const p={origin:'N01',target:'N05',commandId:'cmd-'+corr,causationId:corr,command:'calm',processingRateFactor:factor,priority:.85};
  return {protocol:'soul-mesh/1',contractVersion:'1.1.0',source:'N01',target:'N05',kind:'request',capability:CONTROL,correlationId:corr,timestamp:Date.now(),payload:{...p,originProof:mac(key,'soul.n01.circulation/1\n'+CONTROL+'\n'+corr+'\n'+JSON.stringify(p))}};
 }
 const first=await receiver.receive(command('a',.5));
 assert.equal(first.state,'APPLIED');assert.equal(first.before,8);assert.equal(first.after,4);
 await waitForSandhiIdle();assert.equal(packets.length,1);verify(packets[0].data);
 assert.equal(sandhiStatuses()[0].state,'TRANSPORT_ONLY');
 assert.deepEqual(packets[0].data.phases[2].evidence.measure,{before:8,after:4,ttlSeconds:10});
 function event(corr:string){
  const p={origin:'N01',target:'N05',eventId:'event-'+corr,correlationId:corr,type:'soul.observation',data:{fixture:true}};
  return {protocol:'soul-mesh/1',contractVersion:'1.1.0',source:'N01',target:'N05',kind:'request',capability:EVENT,correlationId:corr,timestamp:Date.now(),payload:{...p,originProof:mac(key,'soul.n01.circulation/1\n'+EVENT+'\n'+corr+'\n'+JSON.stringify(p))}};
 }
 for(let i=0;i<4;i++)assert.equal((await receiver.receive(event('gate-'+i))).state,'CONSUMED');
 await assert.rejects(receiver.receive(event('gate-excess')),/CIRCULATION_RATE_LIMIT/);
 await waitForSandhiIdle();assert.equal(packets.length,1);

 await assert.rejects(receiver.receive(command('a',.5)),/CIRCULATION_DUPLICATE/);
 assert.equal((await receiver.receive(command('b',.5))).state,'NO_EFFECT');
 await waitForSandhiIdle();assert.equal(packets.length,1);
 fail=true;const effect=await receiver.receive(command('c',.25));assert.equal(effect.state,'APPLIED');assert.equal(effect.after,2);
 await waitForSandhiIdle();assert.equal(packets.length,2);assert.equal(sandhiStatuses()[1].state,'UNCONFIRMED');
 assert.equal((await receiver.receive(command('d',.25))).state,'NO_EFFECT');
 fail=false;forge=true;assert.equal((await receiver.receive(command('e',.75))).state,'APPLIED');
 await waitForSandhiIdle();assert.equal(packets.length,3);assert.equal(sandhiStatuses()[2].state,'UNCONFIRMED');
 forge=false;compact=true;assert.equal((await receiver.receive(command('f',.5))).state,'APPLIED');
 await waitForSandhiIdle();assert.equal(packets.length,4);assert.equal(sandhiStatuses()[3].state,'SANDHI_RESULT_RECEIVED');
 process.env.SOUL_SANDHI_OBSERVATION_ENABLED='false';
 assert.equal((await receiver.receive(command('g',.75))).state,'APPLIED');
 await waitForSandhiIdle();assert.equal(packets.length,4);
 receiver.dispose();console.log('PASS real Vagus effect, signed pair transport, no effect/no flag/no retry');

})().catch(e=>{console.error(e);process.exitCode=1});
