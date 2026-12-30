import assert from 'node:assert/strict';
import {saraCapabilities,saraState,saraCycle,saraTrace,saraConfigured} from './lib/sara/SARAClient.ts';
const scenario=process.env.SCENARIO,owner=process.env.NUCLEUS;
if(scenario==='active'){
 assert.ok(saraConfigured());
 const cap=await saraCapabilities(owner+'-active-cap');assert.equal(cap.service,'SARA');
 const cycle=await saraCycle('preservar autonomia e validar resultado',owner+'-active-cycle',{client:owner});
 assert.equal(cycle.cycle_id,owner+'-active-cycle');
 const a=await saraTrace(owner+'-active-cycle');assert.equal(a.integrity,true);
 console.log(owner.toUpperCase()+'_ACTIVE_REAL_MESH '+JSON.stringify({cycle:cycle.cycle_id,trace:a.integrity}));
}else if(['shadow','canary','direct'].includes(scenario)){
 assert.ok(saraConfigured());
 assert.equal((await saraCapabilities(owner+'-'+scenario+'-caps')).service,'SARA');
 assert.equal((await saraState(owner+'-'+scenario+'-state')).trace_valid,true);
 console.log(owner.toUpperCase()+'_'+scenario.toUpperCase()+'_REAL PASS');
}else if(scenario==='unavailable'){
 await assert.rejects(saraCapabilities(owner+'-no-fallback'));
 console.log(owner.toUpperCase()+'_ACTIVE_NO_DIRECT_FALLBACK PASS');
}else throw new Error('unknown scenario');
