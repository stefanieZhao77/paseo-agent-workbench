import {tr} from '../shared/i18n';
import type {Task,Place} from './team';
export type LiveSession={serverId:string;id:string;title:string;status:string;workspaceId:string;projectId?:string;projectName?:string;workspaceName?:string;cwd:string;needsInput:boolean;lastUserMessageAt?:string|null;activeTurnStartedAt?:unknown};
export function sessionKey(serverId:string,id:string){return JSON.stringify([serverId,id]);}
export type TurnEnd={session:LiveSession;kind:'completed'|'failed'|'canceled';seenAt:number};
export const recentEndMax=40, recentEndTtlMs=24*60*60*1000;
type EndMarker={kind:TurnEnd['kind'];seenAt:number};
const endStorage='paseo-team-relay.seen-turn-ends.v1';
export function readEndMarkers(now:number):Record<string,EndMarker>{
 try{
  const raw=JSON.parse(globalThis.localStorage?.getItem(endStorage)??'{}') as Record<string,EndMarker>;
  return Object.fromEntries(Object.entries(raw).filter(([key,m])=>key.startsWith('[')&&m&&
   ['completed','failed','canceled'].includes(m.kind)&&Number.isFinite(m.seenAt)&&m.seenAt>now-recentEndTtlMs&&m.seenAt<=now+300000)
   .sort(([,a],[,b])=>b.seenAt-a.seenAt).slice(0,recentEndMax));
 }catch{return {};}
}
export function rememberEnd(key:string,marker?:EndMarker){
 try{
  const data=readEndMarkers(Date.now());
  if(marker)data[key]=marker;else delete data[key];
  globalThis.localStorage?.setItem(endStorage,JSON.stringify(Object.fromEntries(Object.entries(data).sort(([,a],[,b])=>b.seenAt-a.seenAt).slice(0,recentEndMax))));
 }catch{/* storage may be unavailable */}
}
function parsedTime(x:unknown){const n=typeof x==='string'?Date.parse(x):typeof x==='number'?x:NaN;return Number.isFinite(n)?n:undefined;}
export function nativeFollowup(task:Task,a:LiveSession|undefined,tasks:readonly Task[]):Task|undefined{
 const p=task.place;
 if(task.state!=='review'||task.archivedAt||!p||!task.agentId||!a||a.serverId!==p.serverId||a.id!==task.agentId||
  a.workspaceId!==p.workspaceId||a.cwd!==p.directory)return;
 const start=parsedTime(a.activeTurnStartedAt),last=parsedTime(a.lastUserMessageAt);
 if(a.status==='error'||(a.status!=='running'&&!start))return;
 const at=Math.max(start??0,last??0);
 if(!Number.isSafeInteger(at)||at<1e12||at<=Math.max(task.reviewTurnAt??0,task.nativeFollowupAt??0))return;
 if(tasks.some(other=>other.id!==task.id&&!other.archivedAt&&['starting','running','review'].includes(other.state)&&
  (taskOwnsSession(other,a)||(other.place?.serverId===a.serverId&&other.resumeId===a.id))))return;
 return {...task,state:'running',rev:task.rev+1,nativeFollowupAt:at,completedAt:undefined};
}
export function flagForReview(task:Task,at=Date.now()):Task {
 return {...task,state:'review',reviewTurnAt:Math.max(at,task.nativeFollowupAt??0,task.reviewTurnAt??0),nativeFollowupAt:undefined};
}
export function snapshotEnd(a:{status:unknown;attentionReason?:unknown;attentionTimestamp?:unknown;lastUserMessageAt?:unknown;activeTurn?:unknown;pendingPermissions?:readonly unknown[]|null}):EndMarker|undefined{
 if(isActive(a))return;
 const seenAt=parsedTime(a.attentionTimestamp),last=parsedTime(a.lastUserMessageAt);
 if(!seenAt||(last&&last>seenAt))return;
 if(a.status==='idle'&&a.attentionReason==='finished')return {kind:'completed',seenAt};
 if(a.status==='error'&&a.attentionReason==='error')return {kind:'failed',seenAt};
}
export function markerIsStale(a:{lastUserMessageAt?:unknown;activeTurn?:{startedAt?:unknown}|null},marker:EndMarker){
 return (parsedTime(a.lastUserMessageAt)??0)>marker.seenAt||(parsedTime(a.activeTurn?.startedAt)??0)>marker.seenAt;
}
// A completed round in an unrelated session or before this dispatch is not task evidence.
export function readyForReview(task:Task,a:LiveSession|undefined,end:EndMarker|undefined){
 const p=task.place;
 if(task.state!=='running'||!p||!task.agentId||
 !a||a.id!==task.agentId||a.serverId!==p.serverId||a.workspaceId!==p.workspaceId||a.cwd!==p.directory||
 a.status!=='idle'||a.needsInput||end?.kind!=='completed')return false;
 if(task.nativeFollowupAt){const last=parsedTime(a.lastUserMessageAt);return end.seenAt>=task.nativeFollowupAt&&(!last||end.seenAt>=last);}
 if(!task.tag?.startsWith(task.id+'-'))return false;
 const timePart=task.tag.slice(task.id.length+1).split('-')[0];
 if(!/^[0-9a-z]+$/.test(timePart))return false;
 const launched=Number.parseInt(timePart,36),last=parsedTime(a.lastUserMessageAt);
 if(!Number.isFinite(launched)||launched<1e12||end.seenAt<launched||(last&&last>end.seenAt))return false;
 return (!task.rework&&task.sessionMode!=='continue')||Boolean(last&&last>=launched);
}
export function endKind(event:unknown):TurnEnd['kind']|undefined{
 if(!event||typeof event!=='object')return;
 switch((event as {type?:unknown}).type){
  case 'turn_completed':return 'completed';
  case 'turn_failed':return 'failed';
  case 'turn_canceled':return 'canceled';
 }
}
export function retainEnds(ends:Record<string,TurnEnd>,now:number){
 return Object.fromEntries(Object.entries(ends).filter(([,v])=>v.seenAt>now-recentEndTtlMs)
  .sort(([,a],[,b])=>b.seenAt-a.seenAt).slice(0,recentEndMax));
}
export function trackEnded(a:LiveSession,tasks:readonly Task[],taskId:string):Task{
 const t=trackExisting(a,tasks,taskId);
 return {...t,state:'backlog',goal:tr("记录已结束的一轮 Paseo 会话；需要时检查原会话。"),agentId:undefined,links:[{serverId:a.serverId,id:a.id,title:a.title}]};
}
export function needsUserAction(a:{pendingPermissions?:readonly unknown[]|null}){
 return Boolean(a.pendingPermissions?.length);
}
export function isAssistantReply(event:unknown){
 if(typeof event!=='object'||event===null)return false;
 const e=event as {type?:unknown;item?:{type?:unknown;text?:unknown}};
 return e.type==='timeline'&&e.item?.type==='assistant_message'&&typeof e.item.text==='string'&&Boolean(e.item.text.trim());
}
export function trackedSessions(tasks:readonly Task[]){
 return new Set(tasks.flatMap(t=>[...(t.agentId&&t.place?[sessionKey(t.place.serverId,t.agentId)]:[]),...(t.links??[]).map(a=>sessionKey(a.serverId,a.id))]));
}
export function isActive(a:{status:unknown;activeTurn?:unknown;pendingPermissions?:readonly unknown[]|null;archivedAt?:unknown}){
 return !a.archivedAt&&(Boolean(a.pendingPermissions?.length)||a.status==='running'||a.status==='initializing'||a.status==='starting'||Boolean(a.activeTurn&&a.status!=='error'));
}
export function trackExisting(a:LiveSession,tasks:readonly Task[],taskId:string):Task{
 if(!a.workspaceId||!a.cwd||!a.id||!a.serverId)throw Error(tr("原会话未提供工作区，不能关联。"));
 if(trackedSessions(tasks).has(sessionKey(a.serverId,a.id)))throw Error(tr("这个会话已经关联到任务。"));
 return {id:taskId,rev:1,state:'running',title:a.title,goal:tr("跟踪已存在的 Paseo 会话；原任务范围以会话为准。"),handoff:'',due:'',sourceId:'',agentId:a.id,place:{serverId:a.serverId,workspaceId:a.workspaceId,directory:a.cwd,projectId:a.projectId,label:a.cwd.split(/[\\/]/).filter(Boolean).at(-1)??a.workspaceId}};
}


export function taskOwnsSession(t:Task,a:{serverId:string;id:string}){
 return Boolean(t.agentId===a.id&&t.place?.serverId===a.serverId||t.links?.some(x=>x.serverId===a.serverId&&x.id===a.id));
}
export function projectSessions(place:Place,sessions:readonly LiveSession[]){
 return sessions.filter(a=>a.serverId===place.serverId&&(a.workspaceId===place.workspaceId||Boolean(a.projectId&&place.projectId&&a.projectId===place.projectId)));
}
export function linkSession(t:Task,a:LiveSession,tasks:readonly Task[]):Task{
 if(!t.place||t.state==='done'||!projectSessions(t.place,[a]).length)throw Error(tr("只能关联同项目的工作区会话。"));
 if(tasks.some(x=>taskOwnsSession(x,a)))throw Error(tr("会话已关联任务，未重复关联。"));
 return {...t,links:[...(t.links??[]),{serverId:a.serverId,id:a.id,title:a.title}]};
}


export type KeptSession={session:LiveSession;kind:TurnEnd['kind'];seenAt:number;archivedAt?:number;reviewedAt?:number;superseded?:boolean;discarded?:boolean};
export const completionStorage='paseo-team-relay.kept-session-completions.v1';
function validCompletion(x:KeptSession){
 const a=x?.session;
 return a&&typeof a.serverId==='string'&&a.serverId&&typeof a.id==='string'&&a.id&&
 typeof a.workspaceId==='string'&&a.workspaceId&&typeof a.cwd==='string'&&a.cwd&&
 typeof a.title==='string'&&['completed','failed','canceled'].includes(x.kind)&&Number.isFinite(x.seenAt)&&x.seenAt>0&&
 (x.archivedAt===undefined||Number.isFinite(x.archivedAt))&&(x.reviewedAt===undefined||Number.isFinite(x.reviewedAt));
}
export function readCompletions(storage=globalThis.localStorage):Record<string,KeptSession>{
 const raw=storage?.getItem(completionStorage);
 if(!raw)return {};
 const rows=JSON.parse(raw) as KeptSession[];
 if(!Array.isArray(rows))throw Error(tr("无法读取已完成会话记录。"));
 return Object.fromEntries(rows.filter(validCompletion).map(e=>[sessionKey(e.session.serverId,e.session.id),e]));
}
export function completedRead(){
 try{return readCompletions();}catch{return {};}
}
export function keepCompletion(before:Record<string,KeptSession>,e:TurnEnd){
 if(!validCompletion(e))return before;
 const a=e.session,key=sessionKey(a.serverId,a.id),prev=before[key];
 if(prev&&(prev.seenAt>=e.seenAt||prev.session.cwd!==a.cwd||prev.session.workspaceId!==a.workspaceId))return before;
 // Never store messages, credentials, transient permissions or model payloads.
 const session:LiveSession={serverId:a.serverId,id:a.id,workspaceId:a.workspaceId,cwd:a.cwd,title:a.title,projectId:a.projectId,status:'',needsInput:false};
 return {...before,[key]:{session,kind:e.kind,seenAt:e.seenAt,archivedAt:prev?.superseded?undefined:prev?.archivedAt}};
}
export function saveCompletions(rows:Record<string,KeptSession>,storage=globalThis.localStorage){
 if(!storage)throw Error(tr("当前客户端不能保存会话归档。"));
 storage.setItem(completionStorage,JSON.stringify(Object.values(rows)));
}
export function changeCompletionArchive(rows:Record<string,KeptSession>,shown:KeptSession,archive:boolean,now=Date.now()){
 const a=shown.session,key=sessionKey(a.serverId,a.id),row=rows[key];
 if(!row||row.seenAt!==shown.seenAt||row.archivedAt!==shown.archivedAt||row.session.workspaceId!==a.workspaceId||row.session.cwd!==a.cwd)
  throw Error(tr("会话记录已变化，请重新打开核对。"));
 if(row.discarded)throw Error(tr("此会话归档已删除。"));
 if(archive&&row.superseded)throw Error(tr("会话已开始新一轮，暂不能归档。"));
 return {...rows,[key]:{...row,archivedAt:archive?now:undefined,reviewedAt:row.reviewedAt??(!archive?row.archivedAt:undefined)}};
}
export function reviewCompletion(rows:Record<string,KeptSession>,shown:KeptSession,now=Date.now()){
 const a=shown.session,key=sessionKey(a.serverId,a.id),row=rows[key];
 if(!row||row.discarded||row.archivedAt||row.superseded||row.reviewedAt||row.seenAt!==shown.seenAt||
  row.session.cwd!==a.cwd||row.session.workspaceId!==a.workspaceId||row.kind!==shown.kind)
  throw Error(tr("会话状态已变化，请重新打开核对。"));
 return {...rows,[key]:{...row,reviewedAt:now}};
}
export function deleteArchivedCompletion(rows:Record<string,KeptSession>,shown:KeptSession){
 const a=shown.session,key=sessionKey(a.serverId,a.id),row=rows[key];
 if(!row?.archivedAt||row.discarded||row.archivedAt!==shown.archivedAt||row.seenAt!==shown.seenAt||
  row.session.cwd!==a.cwd||row.session.workspaceId!==a.workspaceId)throw Error(tr("会话归档已变化，请重新打开核对。"));
 // Keep only the event identity and time as a deduplication watermark. No title or conversation is retained.
 return {...rows,[key]:{session:{id:a.id,serverId:a.serverId,workspaceId:a.workspaceId,cwd:a.cwd,title:'',status:'',needsInput:false},
  kind:row.kind,seenAt:row.seenAt,superseded:true,discarded:true}};
}
