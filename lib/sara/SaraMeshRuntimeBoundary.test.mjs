import assert from 'node:assert/strict';
import {test} from 'node:test';
import {saraCCROMeshRequest,saraMeshRelay,saraMeshRoute} from './SaraMeshRouting.ts';

const cap='sara.ccro.validate@1.0.0';
const correlation='fixture-only-correlation';
function config(fn){
 const keys=['SOUL_SARA_MESH_MODE','SOUL_MESH_N01_URL','SOUL_MESH_HMAC_SECRET'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 process.env.SOUL_SARA_MESH_MODE='active';
 process.env.SOUL_MESH_N01_URL='MESH_FIXTURE_ONLY';
 process.env.SOUL_MESH_HMAC_SECRET='fixture-only-not-an-authenticated-key-32';
 return Promise.resolve().then(fn).finally(()=>{for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}});
}
test('governance rejects unsupported runtime operations before any sender',()=>config(async()=>{
 let calls=0;
 const sender=async()=>{calls++;throw Error('unexpected fixture sender')};
 for(const op of ['unknown','validate@1.0.0','__proto__','constructor','',null,42]){
  await assert.rejects(saraCCROMeshRequest(sender,op,{},correlation),/SARA_CCRO_OPERATION_INVALID/);
 }
 assert.equal(calls,0);
}));
test('prototype properties are not registered route identities',()=>{
 for(const route of ['__proto__','constructor','toString','hasOwnProperty'])assert.equal(saraMeshRoute(route,{}),null);
 assert.deepEqual(saraMeshRoute('/v1/ccro/validate',{}),{capability:cap,payload:{}});
});
test('both public governance and relay reject non-object payloads before any sender',()=>config(async()=>{
 let calls=0;
 const sender=async()=>{calls++;throw Error('unexpected fixture sender')};
 for(const payload of [null,[],42,'bad',undefined]){
  await assert.rejects(saraCCROMeshRequest(sender,'validate',payload,correlation),/SARA_PAYLOAD_MUST_BE_OBJECT/);
  await assert.rejects(saraMeshRelay(sender,cap,payload,correlation),/SARA_PAYLOAD_MUST_BE_OBJECT/);
 }
 assert.equal(calls,0);
}));
