import assert from 'node:assert/strict';
import {N05FederatedCirculation} from './N05FederatedCirculation';
(async()=>{
 const calls:string[]=[];const source=new N05FederatedCirculation(async(kind,msg)=>{calls.push(kind);assert.equal(msg.origin,'N05');return {state:'FIXTURE_ONLY'}});
 const p=await source.publish('N01',{value:17});assert.equal(p.sourceSubscriberInvocations,1);assert.equal(p.state,'FIXTURE_ONLY');
 assert.equal((await source.regulate('N02',.5)).state,'FIXTURE_ONLY');assert.deepEqual(calls,['EVENT_BUS','VAGUS']);
 assert.equal((await source.regulate('N05',.5)).state,'REJECTED');source.dispose();assert.equal((await source.regulate('N01',.5)).state,'REJECTED');
 console.log('PASS N05 source native EventEmitter, distinct control queue, identity and route');
})().catch(e=>{console.error(e);process.exitCode=1});
