import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {receiveN01Circulation,EVENT,CONTROL} from './N01CirculationReceiver';
const target=process.env.TEST_NUCLEUS!;
const key='sara-owner-test-pair-xxxxxxxxxxxxxxxxxxxxxxxx';const transport='mesh-transport-test-xxxxxxxxxxxxxxxxxxxxxxxx';
process.env.SOUL_N01_CIRCULATION_ENABLED='true';process.env.SOUL_ORIGIN_CIRCULATION_V3_ENABLED='true';
process.env.SOUL_MESH_HOST='127.0.0.1';process.env.SOUL_MESH_N01_HOST='127.0.0.1';process.env.SOUL_MESH_HMAC_SECRET=transport;
process.env['SOUL_CIRCULATION_SARA_'+target+'_KEY']=key;
const mac=(part:string,cap:string,corr:string,b:string)=>createHmac('sha256',key).update('soul.circulation/3'+part+'\nSARA\n'+target+'\n'+cap+'\n'+corr+'\n'+b).digest('hex');
let i=0;
const message=(cap:string,source='N01')=>{
 const corr='sara-logical-'+(++i);const p=cap===EVENT?{origin:'SARA',target,eventId:corr,correlationId:corr,type:'soul.observation',data:{value:i}}:{origin:'SARA',target,commandId:corr,causationId:corr,command:'calm',processingRateFactor:.5,priority:.85};
 const body_b64=Buffer.from(JSON.stringify(p)).toString('base64');
 return {protocol:'soul-mesh/1',contractVersion:'1.1.0',source,target,kind:'request',capability:cap,correlationId:corr,timestamp:Date.now(),payload:{origin:'SARA',target,body_b64,originProof:mac('',cap,corr,body_b64)}};
};
const verify=async(m:ReturnType<typeof message>)=>{const r=await receiveN01Circulation(m);const body=String(r.receipt_b64);assert.equal(r.consumerProof,mac('/receipt',m.capability,m.correlationId,body));const p=JSON.parse(Buffer.from(body,'base64').toString());assert.equal(p.origin,'SARA');return p};
(async()=>{
 await assert.rejects(receiveN01Circulation(message(EVENT,'N02')),/CIRCULATION_IDENTITY/);
 const forged=message(EVENT);forged.payload.originProof='0'.repeat(64);await assert.rejects(receiveN01Circulation(forged),/CIRCULATION_AUTH_REQUIRED/);
 const event=message(EVENT);assert.equal((await verify(event)).consumer,target);await assert.rejects(receiveN01Circulation(event),/CIRCULATION_DUPLICATE/);
 const c=await verify(message(CONTROL));assert.deepEqual([c.before,c.after,c.state],[8,4,'APPLIED']);
 for(let i=0;i<4;i++)assert.equal((await verify(message(EVENT))).state,'CONSUMED');await assert.rejects(receiveN01Circulation(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 assert.equal((await verify(message(CONTROL))).state,'NO_EFFECT');await assert.rejects(receiveN01Circulation(message(EVENT)),/CIRCULATION_RATE_LIMIT/);
 console.log('PASS SARA logical origin, exact N01 mediator, owner HMAC, receipt, gate, replay');
})().catch(e=>{console.error(e);process.exitCode=1});
