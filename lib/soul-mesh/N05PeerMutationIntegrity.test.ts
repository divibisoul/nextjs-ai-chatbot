import test from 'node:test';
import assert from 'node:assert/strict';
test('a mutating N05 peer request is dispatched once if the transport returns ambiguous failure',async()=>{
 const priorUrl=process.env.SOUL_MESH_N07_URL,priorSecret=process.env.SOUL_MESH_HMAC_SECRET,priorFetch=globalThis.fetch;
 process.env.SOUL_MESH_N07_URL='http://127.0.0.1:19007';process.env.SOUL_MESH_HMAC_SECRET='0123456789abcdef0123456789abcdef';
 let calls=0;
 globalThis.fetch=async(_url,init)=>{calls++;const m=JSON.parse(String(init?.body));const h=new Headers(init?.headers);
  assert.equal(m.nonce,h.get('x-soul-mesh-nonce'));assert.equal(m.meta.nonce,m.nonce);throw new TypeError('fetch failed');};
 try{const {sendTo}=await import('./peer-client');await assert.rejects(sendTo('N07','neural.learn',{},1000,3),/fetch failed/);assert.equal(calls,1)}
 finally{globalThis.fetch=priorFetch;if(priorUrl===undefined)delete process.env.SOUL_MESH_N07_URL;else process.env.SOUL_MESH_N07_URL=priorUrl;if(priorSecret===undefined)delete process.env.SOUL_MESH_HMAC_SECRET;else process.env.SOUL_MESH_HMAC_SECRET=priorSecret}
});
