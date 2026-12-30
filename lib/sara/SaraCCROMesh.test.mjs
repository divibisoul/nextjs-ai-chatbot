import assert from 'node:assert/strict';
import {test} from 'node:test';
import {saraMeshRoute} from './SaraMeshRouting.ts';
import * as client from './SARAClient.ts';
test('versioned governance routes preserve all four distinct identities and omit private continuity',()=>{
 const evidence={identity:'x'};
 for(const [path,id,body] of [
  ['/v1/ccro/state','describe',undefined],
  ['/v1/ccro/validate','validate',{}],
  ['/v1/ccro/transition','transition',{current_state:'IDENTIFIED',next_state:'INVESTIGATED',evidence}],
  ['/v1/ccro/reopen','reopen',{current_state:'VALIDATED',target_state:'INVESTIGATED',reason:'new evidence',provenance_refs:['fixture']}],
 ])assert.deepEqual(saraMeshRoute(path,body),{capability:'sara.ccro.'+id+'@1.0.0',payload:body??{}});
 assert.equal(saraMeshRoute('/v1/continuity/recover',{}),null);
 for(const name of ['saraDescribeCCRO','saraValidateCCRO','saraTransitionCCRO','saraReopenCCRO'])assert.equal(typeof client[name],'function');
});
test('new governance operations never silently invoke a direct SARA path',async()=>{
 const previous=process.env.SOUL_SARA_MESH_MODE; process.env.SOUL_SARA_MESH_MODE='direct';
 try{await assert.rejects(client.saraDescribeCCRO('fixture-direct'),/SARA_CCRO_MESH_NOT_SELECTED/);}
 finally{if(previous===undefined)delete process.env.SOUL_SARA_MESH_MODE;else process.env.SOUL_SARA_MESH_MODE=previous;}
});
