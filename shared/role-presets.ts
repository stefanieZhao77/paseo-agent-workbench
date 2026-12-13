import {tr} from '../shared/i18n';
import type {Role} from './team';

export type RolePreset = Readonly<Pick<Role,'name'|'scope'|'deliverable'> & {key:string}>;

const preset=(key:string,name:string,scope:string,deliverable:string):RolePreset=>Object.freeze({key,get name(){return tr(name);},get scope(){return tr(scope);},get deliverable(){return tr(deliverable);}});

export const rolePresets:readonly RolePreset[]=Object.freeze([
 preset('evidence-research',"证据调研员",
  "围绕给定问题查找一手资料，核对时间、来源和适用对象；主动找反例。区分事实、转述和推断，不把缺证据说成没有。只使用本任务授权范围内的资料，不代联系或发布。",
  "交付可用于判断的结论、对应的一手链接或证据位置、重要反例和待验证项。标出哪条证据支持哪项结论，并给出下一步成本最低的验证方法。"),
 preset('solution-design',"方案设计员",
  "把业务目标拆成用户流程、数据规则、异常分支及验收点。优先用最小可验证范围说明取舍，区分已确认需求、假设与待拍板项。不直接实施，不把未定方案当作承诺。",
  "交付推荐方案和理由、主流程与关键异常、首版包含及不包含的范围、可执行的验收条件，以及需要负责人做的决定。"),
 preset('implementation',"实现工程师",
  "只在任务批准的范围和环境内实现。先确认现状和预期行为，尽量做小改动，并验证最容易回归的路径。碰到跨项目、新需求、额外权限或发布操作，先提出建议，不自行派工或发布。",
  "交付变更位置和行为、实际运行的测试与结果、未验证项和剩余风险，以及下一位接手者能直接使用的复现或接手步骤。"),
 preset('acceptance-review',"验收员",
  "以原任务的验收条件为准独立验证，优先复现关键流程和边界情况。不把实现者的陈述当作证据；发现问题先报告，不直接修复、不代替负责人结单。",
  "逐条列出通过、失败、未验证项及证据。对失败项写清复现步骤、预期与实际；最后说明是否满足验收条件及仍需负责人决定的事项。"),
]);

/** Produce an editable draft value only. Caller supplies a fresh ID; no existing role is read or updated here. */
export function rolePresetDraft(key:string,id:string):Role {
 const p=rolePresets.find(p=>p.key===key);
 if(!p||!id.trim())throw Error(tr("角色预设不存在，或未分配新角色编号。"));
 return {id,name:p.name,scope:p.scope,deliverable:p.deliverable,provider:'',skills:''};
}
