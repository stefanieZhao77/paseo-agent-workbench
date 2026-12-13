import {tr} from '../shared/i18n';
import {stamp,upstreamReady,type Task} from './team';

export type IdleProof={
 id:string;workspaceId?:string|null;cwd?:string|null;status?:string;archivedAt?:unknown;
 activeTurn?:unknown;pendingPermissions?:readonly unknown[]|null;
 labels?:Record<string,string>|null;
};
function samePlace(a:Task,b:Task){
 return !!a.place&&!!b.place&&a.place.serverId===b.place.serverId&&a.place.workspaceId===b.place.workspaceId&&
  a.place.directory===b.place.directory&&a.place.projectId===b.place.projectId;
}
function sameRole(a:Task,b:Task){
 return !!a.role&&!!b.role&&!!a.role.id&&a.role.id===b.role.id&&a.role.name===b.role.name&&
  a.role.scope===b.role.scope&&a.role.deliverable===b.role.deliverable&&a.role.skills===b.role.skills;
}
export function claimCandidates(tasks:readonly Task[]){
 const agents=tasks.filter(t=>t.state==='done'&&!t.archivedAt&&t.place&&t.agentId&&t.tag&&t.role?.id);
 return agents.flatMap(source=>{
  const a=source.agentId!,host=source.place!.serverId;
  if(tasks.some(t=>(t.claim?.agentId===a&&t.claim.serverId===host)||
   (t.id!==source.id&&['starting','running','review'].includes(t.state)&&
   ((t.place?.serverId===host&&(t.agentId===a||t.resumeId===a))||t.links?.some(l=>l.serverId===host&&l.id===a)))))return [];
  return tasks.filter(t=>t.state==='backlog'&&!t.archivedAt&&!t.claim&&!t.claimSuppressed&&!t.agentId&&!t.approval&&!t.tag&&!t.links?.length&&
   t.title.trim()&&t.goal.trim()&&!t.sourceSession&&upstreamReady([...tasks],t)&&
   samePlace(t,source)&&sameRole(t,source)).map(task=>({task,source}));
 });
}
/** Durable candidate only: there is intentionally no provider launch/send function here. */
export function buildClaim(tasks:readonly Task[],task:Task,source:Task,proof:IdleProof,now=new Date()):Task|undefined{
 const exact=claimCandidates(tasks).find(x=>x.task.id===task.id&&stamp(x.task)===stamp(task)&&
  x.source.id===source.id&&stamp(x.source)===stamp(source)&&x.source.tag===source.tag&&x.source.agentId===source.agentId);
 if(!exact||!source.place||!source.agentId||proof.id!==source.agentId||proof.workspaceId!==source.place.workspaceId||
  proof.cwd!==source.place.directory||proof.archivedAt||proof.status!=='idle'||proof.activeTurn||
  !Array.isArray(proof.pendingPermissions)||proof.pendingPermissions.length||
  proof.labels?.['handoff-task']!==source.id||proof.labels?.['handoff-run']!==source.tag)return;
 return {...exact.task,rev:exact.task.rev+1,claim:{serverId:source.place.serverId,workspaceId:source.place.workspaceId,
  sourceTaskId:source.id,agentId:source.agentId,claimedAt:now.toISOString()}};
}
export function releaseClaim(tasks:readonly Task[],shown:Task):Task{
 const task=tasks.find(t=>t.id===shown.id);
 if(!task||task.state!=='backlog'||!shown.claim||!task.claim||stamp(task)!==stamp(shown)||
  JSON.stringify(task.claim)!==JSON.stringify(shown.claim))throw Error(tr("领任务记录已变化，请重新核对。"));
 // Avoid immediately claiming the exact same untouched task again. A later
 // intentional edit clears suppression through the ordinary revision path.
 return {...task,rev:task.rev+1,claim:undefined,claimSuppressed:true};
}
