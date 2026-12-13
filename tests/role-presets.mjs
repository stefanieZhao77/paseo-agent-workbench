import assert from 'node:assert/strict';
import { rolePresets, rolePresetDraft } from '../shared/role-presets.ts';

assert.deepEqual(rolePresets.map(p=>p.name),['证据调研员','方案设计员','实现工程师','验收员']);
assert.equal(new Set(rolePresets.map(p=>p.key)).size,4);
for(const p of rolePresets){
 assert.ok(p.scope.trim()&&p.deliverable.trim());
 const draft=rolePresetDraft(p.key,'role-new');
 assert.deepEqual(draft,{id:'role-new',name:p.name,scope:p.scope,deliverable:p.deliverable,provider:'',skills:''});
 const existing={...draft,id:'role-existing',scope:'自己的工作范围'};
 draft.name='自己改的预设名称';
 assert.equal(rolePresetDraft(p.key,'role-another').name,p.name);
 assert.equal(existing.name,p.name);
 assert.equal(existing.scope,'自己的工作范围');
}
assert.throws(()=>rolePresetDraft('missing','role-new'));
assert.throws(()=>rolePresetDraft('implementation',' '));
console.log('Role preset drafts passed');
