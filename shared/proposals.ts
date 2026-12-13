import {tr} from '../shared/i18n';
import type {Task} from './team';

export const proposalKinds=['claim','new'] as const;
export type ProposalKind=typeof proposalKinds[number];
export const proposalKey=(kind:ProposalKind)=>'handoff-lab.proposal.'+kind;
type Origin={agentId:string;workspaceId:string;sourceTaskId:string;createdAt:string;id:string};
type ClaimInput={taskId:string;reason:string};
type NewInput={title:string;goal:string;acceptance:string;reason:string};
export type Proposal=Origin&({kind:'claim'}&ClaimInput|{kind:'new'}&NewInput);
type Source={id:string;workspaceId?:string|null;cwd?:string|null;labels?:Record<string,string>|null};
type Opening={agentId:string;workspaceId?:string|null;cwd?:string;labels?:Record<string,string>|null;purpose?:string;background?:boolean};

const readText=(value:unknown,max:number)=>typeof value==='string'&&value.trim()&&value.length<=max?value.trim():'';
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
export function proposalOrigin(tasks:Task[],a:Source){
 const task=tasks.find(t=>t.id===a.labels?.['handoff-task']);
 return task?.place&&task.agentId===a.id&&task.tag&&!!a.labels?.['handoff-run']&&task.place.workspaceId===a.workspaceId&&task.place.directory===a.cwd?task:undefined;
}
export function allowProposalTools(enabled:boolean,tasks:Task[],request:Opening){
 return enabled&&request.purpose==='interactive'&&!request.background&&!!proposalOrigin(tasks,{id:request.agentId,...request});
}
export function claimable(tasks:Task[],targetId:string,source:Task){
 if(!source.place)return;
 return tasks.find(t=>t.id===targetId&&t.id!==source.id&&t.place?.serverId===source.place!.serverId&&t.place.workspaceId===source.place!.workspaceId&&t.place.directory===source.place!.directory&&
  (t.state==='backlog'||t.state==='pending')&&!t.agentId&&!t.tag&&!t.archivedAt&&!t.links?.length);
}
export function makeProposal(tasks:Task[],enabled:boolean,a:Source,kind:'claim',input:ClaimInput,id:string,now:Date):Proposal;
export function makeProposal(tasks:Task[],enabled:boolean,a:Source,kind:'new',input:NewInput,id:string,now:Date):Proposal;
export function makeProposal(tasks:Task[],enabled:boolean,a:Source,kind:ProposalKind,input:ClaimInput|NewInput,id:string,now:Date):Proposal{
 const source=proposalOrigin(tasks,a);
 if(!enabled||!source||!a.workspaceId)throw Error(tr("本主机试用未开启，或无法验证当前会话属于本看板。"));
 const p=parseProposal({kind,...input,id,createdAt:now.toISOString(),agentId:a.id,workspaceId:a.workspaceId,sourceTaskId:source.id},a,kind);
 if(!p)throw Error(tr("申请内容超出边界或缺字段。"));
 if(p.kind==='claim'&&!claimable(tasks,p.taskId,source))throw Error(tr("只可申请认领同一主机、同一工作区内仍未启动的其他任务。"));
 return p;
}
export function parseProposal(value:unknown,agent:Pick<Source,'id'|'workspaceId'>,kind:ProposalKind):Proposal|undefined{
 const p=record(value),id=readText(p.id,96),sourceTaskId=readText(p.sourceTaskId,128),createdAt=readText(p.createdAt,32),reason=readText(p.reason,500);
 if(p.kind!==kind||p.agentId!==agent.id||!agent.workspaceId||p.workspaceId!==agent.workspaceId||
  !id||!sourceTaskId||!reason||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt)||!Number.isFinite(Date.parse(createdAt)))return;
 const o={id,agentId:agent.id,workspaceId:agent.workspaceId,sourceTaskId,createdAt,reason};
 if(kind==='claim'){
  const taskId=readText(p.taskId,128);if(taskId)return {...o,kind,taskId};
 }else{
  const title=readText(p.title,120),goal=readText(p.goal,1200),acceptance=readText(p.acceptance,800);
  if(title&&goal&&acceptance)return {...o,kind,title,goal,acceptance};
 }
}
export function proposalsFromAgent(tasks:Task[],hostId:string,agent:Source&{metadata?:unknown,archivedAt?:unknown}){
 const source=proposalOrigin(tasks,agent);
 if(source?.place?.serverId!==hostId||agent.archivedAt)return [];
 const md=record(agent.metadata);
 return proposalKinds.flatMap(kind=>{
  const p=parseProposal(md[proposalKey(kind)],agent,kind);
  return p&&p.sourceTaskId===source.id?[p]:[];
 });
}
export function proposalDraft(p:Extract<Proposal,{kind:'new'}>){
 return {title:p.title,goal:tr("目标与范围：")+p.goal+tr("\n\n交付与验收：")+p.acceptance};
}
