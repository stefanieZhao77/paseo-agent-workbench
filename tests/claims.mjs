import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){return n(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)?s+'.ts':s,c);}});
const {buildClaim,claimCandidates,releaseClaim}=await import('../shared/claims.ts');
const role={id:'role',name:'QA',scope:'Check inputs',deliverable:'Report',skills:'',provider:''};
const place={serverId:'host',workspaceId:'workspace',directory:'/project/worktree',projectId:'project',label:'Demo'};
const base={rev:1,due:'',sourceId:'',handoff:'',goal:'Verify',role,place};
const source={...base,id:'source',title:'Verified previous run',state:'done',agentId:'session',tag:'origin-tag'};
const target={...base,id:'target',title:'New task',state:'backlog'};
const proof={id:'session',workspaceId:'workspace',cwd:place.directory,status:'idle',pendingPermissions:[],labels:{'handoff-task':'source','handoff-run':'origin-tag'}};
const tasks=[target,source];
const result=buildClaim(tasks,target,source,proof);
assert.equal(result.claim.agentId,'session');assert.equal(result.state,'backlog');assert.equal(result.rev,2);
assert.equal(result.agentId,undefined);assert.equal(result.approval,undefined);assert.equal(result.tag,undefined);
assert.equal(buildClaim([result,source],target,source,proof),undefined);
const second={...target,id:'second'};
assert.equal(buildClaim([result,second,source],second,source,proof),undefined);
const released=releaseClaim([result,source],result);
assert.equal(released.claim,undefined);assert.equal(released.claimSuppressed,true);
assert.equal(buildClaim([released,source],released,source,proof),undefined);
assert.throws(()=>releaseClaim([released,source],result));
for(const fields of [{status:'running'},{activeTurn:{}},{pendingPermissions:[{}]},{pendingPermissions:undefined},{cwd:'/other'},{workspaceId:'other'},{id:'unrelated'},{archivedAt:'2026-11-24'},{labels:{}},{labels:{...proof.labels,'handoff-run':'old'}}])assert.equal(buildClaim(tasks,target,source,{...proof,...fields}),undefined);
for(const fields of [{role:undefined},{role:{...role,scope:'broader'}},{place:{...place,serverId:'other'}},{place:{...place,directory:'/project/other'}},{place:{...place,workspaceId:'other'}},{sourceId:'missing'},{archivedAt:'2026-11-24'},{state:'pending'},{links:[{agentId:'other'}]}]){
 const t={...target,...fields};assert.equal(claimCandidates([t,source]).length,0);
}
const busy={...target,id:'other',state:'running',agentId:'session'};
assert.equal(claimCandidates([target,source,busy]).length,0);
console.log('Claim permissions: no launches or approvals, exact idle/identity/worktree/role/dependency, stale/duplicate/released refusal.');
