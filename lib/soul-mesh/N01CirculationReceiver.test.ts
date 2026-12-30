import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {N01CirculationReceiver, EVENT, CONTROL} from './N01CirculationReceiver';
const target=process.env.TEST_NUCLEUS!;
const key='distinct-local-origin-key-xxxxxxxxxxxxxxxx';
let now=10000;const r=new N01CirculationReceiver(target,key,()=>now);
let id=0;
function message(cap:string, data:Record<string,unknown>={}){
 const corr='corr-'+(++id);
 const p=cap===EVENT?{origin:'N01',target,eventId:'evt-'+id,correlationId:corr,type:'soul.observation',data:{value:id},...data}:{origin:'N01',target,commandId:'cmd-'+id,causationId:corr,command:'calm',processingRateFactor:.5,priority:.85,...data};
 const sig=createHmac('sha256',key).update('soul.n01.circulation/1\n'+cap+'\n'+corr+'\n'+JSON.stringify(p)).digest('hex');
 return {protocol:'soul-mesh/1',contractVersion:'1.1.0',source:'N01',target,kind:'request',capability:cap,correlationId:corr,timestamp:Date.now(),payload:{...p,originProof:sig}};
}
(async()=>{
 const e=message(EVENT);const received=await r.receive(e);assert.equal(received.state,'CONSUMED');assert.equal(received.consumer,target);assert.ok(received.consumerProof);
 const command=await r.receive(message(CONTROL));assert.equal(command.state,'APPLIED');assert.equal(command.before,8);assert.equal(command.after,4);
 for(let i=0;i<4;i++)assert.equal((await r.receive(message(EVENT))).state,'CONSUMED');
 await assert.rejects(r.receive(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 const same=await r.receive(message(CONTROL));assert.equal(same.state,'NO_EFFECT');
 await assert.rejects(r.receive(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 await assert.rejects(r.receive(e),/CIRCULATION_DUPLICATE/);
 const forged=message(EVENT);forged.source='N07';await assert.rejects(r.receive(forged),/CIRCULATION_IDENTITY/);
 const bad=message(EVENT);bad.payload.originProof='0'.repeat(64);await assert.rejects(r.receive(bad),/CIRCULATION_AUTH_REQUIRED/);
 now+=10001;for(let i=0;i<8;i++)assert.equal((await r.receive(message(EVENT))).state,'CONSUMED');
 await assert.rejects(r.receive(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 r.dispose();console.log('PASS receiver subscriber, signed receipt, actual gate, auth + replay');
})().catch(e=>{console.error(e);process.exitCode=1});
