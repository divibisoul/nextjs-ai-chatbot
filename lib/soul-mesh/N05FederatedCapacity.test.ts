import assert from 'node:assert/strict';
import {N05FederatedCirculation} from './N05FederatedCirculation';
(async()=>{
 let active=0,max=0,started=0;const release:Array<()=>void>=[];
 const source=new N05FederatedCirculation(async(kind,msg)=>{
  assert.equal(kind,'VAGUS');assert.equal(msg.origin,'N05');
  started++;active++;max=Math.max(max,active);
  await new Promise<void>(resolve=>release.push(resolve));active--;return {state:'FIXTURE_ONLY'};
 });
 const jobs=Array.from({length:32},()=>source.regulate('N01',.5));
 assert.equal((await source.regulate('N01',.5)).state,'REJECTED');
 for(let i=0;i<120&&started<32;i++){
  await new Promise(resolve=>setTimeout(resolve,1));
  release.splice(0).forEach(f=>f());
 }
 release.splice(0).forEach(f=>f());
 assert.equal(started,32);assert.equal(max,3);
 const results=await Promise.all(jobs);assert.equal(results.filter(x=>x.state==='FIXTURE_ONLY').length,32);
 source.dispose();console.log('PASS bounded queue 32, no admission overflow, max 3 active');
})().catch(e=>{console.error(e);process.exitCode=1});
