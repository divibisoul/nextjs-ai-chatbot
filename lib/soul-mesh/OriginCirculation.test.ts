import assert from 'node:assert/strict';
import {createHmac,createHash} from 'node:crypto';
import {receiveN01Circulation,EVENT,CONTROL,n01CirculationReady} from './N01CirculationReceiver';
const target=process.env.TEST_NUCLEUS!;
const key='local-test-N02-pair-key-0000000000000000';
const legacy='local-test-N01-pair-key-0000000000000000';
process.env.SOUL_N01_CIRCULATION_ENABLED='true';
process.env.SOUL_MESH_HOST='127.0.0.1';
process.env.SOUL_MESH_HMAC_SECRET='transport-test-key-0000000000000000000000';
process.env['SOUL_N01_CIRCULATION_'+target+'_KEY']=legacy;
process.env['SOUL_CIRCULATION_N02_'+target+'_KEY']=key;
const mac=(secret:string,part:string,origin:string,cap:string,corr:string,body:string)=>createHmac('sha256',secret).update('soul.circulation/3'+part+'\n'+origin+'\n'+target+'\n'+cap+'\n'+corr+'\n'+body).digest('hex');
let i=0;
function message(cap:string,origin='N02',secret=key) {
 const corr='origin-corr-'+(++i);
 const p=cap===EVENT?{origin,target,eventId:'event-'+i,correlationId:corr,type:'soul.observation',data:{value:i}}:{origin,target,commandId:'cmd-'+i,causationId:corr,command:'calm',processingRateFactor:.5,priority:.85};
 const body_b64=Buffer.from(JSON.stringify(p)).toString('base64');
 return {protocol:'soul-mesh/1',contractVersion:'1.1.0',source:origin,target,kind:'request',timestamp:Date.now(),capability:cap,correlationId:corr,payload:{origin,target,body_b64,originProof:mac(secret,'',origin,cap,corr,body_b64)}};
}
async function receive(m:ReturnType<typeof message>){
 const r=await receiveN01Circulation(m), b=String(r.receipt_b64);
 assert.equal(r.consumerProof,mac(key,'/receipt','N02',m.capability,m.correlationId,b));
 const p=JSON.parse(Buffer.from(b,'base64').toString());
 assert.equal(p.origin,'N02');return p;
}
(async()=>{
 assert.ok(n01CirculationReady());
 const e=message(EVENT);const p=await receive(e);assert.equal(p.state,'CONSUMED');assert.equal(p.consumer,target);
 assert.equal(p.dataSha256,createHash('sha256').update(JSON.stringify(JSON.parse(Buffer.from(e.payload.body_b64,'base64').toString()).data)).digest('hex'));
 await assert.rejects(receiveN01Circulation(e),/CIRCULATION_DUPLICATE/);
 const bad=message(EVENT,'N02',legacy);await assert.rejects(receiveN01Circulation(bad),/CIRCULATION_AUTH_REQUIRED/);
 const forg=message(EVENT);forg.source='N03';await assert.rejects(receiveN01Circulation(forg),/CIRCULATION_IDENTITY|CIRCULATION_CONFIG_INVALID/);
 const r=await receive(message(CONTROL));assert.deepEqual([r.state,r.before,r.after],['APPLIED',8,4]);
 for(let j=0;j<4;j++)assert.equal((await receive(message(EVENT))).state,'CONSUMED');
 await assert.rejects(receiveN01Circulation(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 assert.equal((await receive(message(CONTROL))).state,'NO_EFFECT');
 await assert.rejects(receiveN01Circulation(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 // N01's old relation retains its own independent quota and wire protocol.
 const corr='legacy-corr',p1={origin:'N01',target,eventId:'legacy',correlationId:corr,type:'soul.observation',data:{value:3}};
 const sig=createHmac('sha256',legacy).update('soul.n01.circulation/1\n'+EVENT+'\n'+corr+'\n'+JSON.stringify(p1)).digest('hex');
 const old=await receiveN01Circulation({...message(EVENT),source:'N01',correlationId:corr,payload:{...p1,originProof:sig}} as any);
 assert.equal(old.state,'CONSUMED');
 console.log('PASS explicit N02 identity, signed receipt, per-origin independent gate and legacy');
})().catch(e=>{console.error(e);process.exitCode=1});
