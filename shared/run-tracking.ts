import {resolveLocale, tr, type Locale} from './i18n';
export type Tracking = {mode:'batch';targets:string[];size:number;criterion:string}|{mode:'scheduled';job:string;anchor:number;intervalMin:number;graceMin:number;maxRunMin:number};
export type RunView={signature?:string;status:string;auditNeeded?:boolean;checkedAt:number;detail:string;file:string;verified?:number;total?:number;next?:string[];artifact?:string;runTag?:string;latestAt?:number;lastSuccessAt?:number;added?:number;changedAt?:number;alertAt?:number};
type Signal=Omit<RunView,'file'|'checkedAt'>;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const stamp=(x:unknown,now:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=now+60000;
const clean=(x:unknown,n=320)=>typeof x==='string'?x.trim().slice(0,n):'';
export function trackingSignature(c:Tracking){let h=2166136261;const s=JSON.stringify(c);for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return s.length+':'+(h>>>0).toString(36);}
 export const isAlert=(s:string)=>['missed','overdue','failed','unverified'].includes(s);
export function assess(c:Tracking,raw:unknown,binding:{taskId:string;hostId:string},now:number,locale:Locale=resolveLocale()):Signal {
 const localized=(text:string)=>tr(text,locale);
 const unknown=(detail:string):Signal=>({status:'unverified',detail});
 if(!obj(raw)||raw.taskId!==binding.taskId||raw.hostId!==binding.hostId||raw.mode!==c.mode)return unknown(localized("尚未读到与本卡及主机匹配的运行记录。"));
 if(c.mode==='batch'){
  if(raw.source==='project-checkpoint'){
   const note=clean(raw.summary,500),artifact=clean(raw.artifact);
   if(!stamp(raw.updatedAt,now)||!note||!artifact)return unknown(localized("项目进度记录不完整。"));
   // A read-only project checkpoint is not a per-dispatch receipt.
   const candidates=Array.isArray(raw.proposedTargets)&&raw.proposedTargets.length<=20&&
    raw.proposedTargets.every(x=>typeof x==='string'&&x.length<=200&&x===x.trim()&&!!x&&!/[\r\n]/.test(x))?
    [...new Set(raw.proposedTargets as string[])].slice(0,c.size):[];
   return {status:'project-checkpoint',detail:note,artifact,latestAt:raw.updatedAt,...(raw.auditNeeded===true?{auditNeeded:true}:candidates.length?{next:candidates}:{})};
  }
  if(!stamp(raw.updatedAt,now)||!Array.isArray(raw.verified)||raw.verified.length>400||raw.verified.some(x=>typeof x!=='string'||!c.targets.includes(x)))return unknown(localized("分批记录不完整，或包含不在目标清单里的条目。"));
  const ids=new Set(raw.verified);
  const next=c.targets.filter(x=>!ids.has(x)).slice(0,c.size);
  const artifact=clean(raw.artifact),runTag=clean(raw.runTag,240);
  const finished=ids.size===c.targets.length&&Boolean(artifact&&runTag);
  return {status:finished?'scope-complete':'batch-open',detail:finished?localized("范围已齐，原会话正常结束后可进入待验收。"):ids.size===c.targets.length?localized("核验已齐，仍缺最终产物或本轮编号。"):localized("本批记录已读取；剩余从下一批接。"),verified:ids.size,total:c.targets.length,next,artifact,runTag,latestAt:raw.updatedAt};
 }
 const mins=60000;
 if(raw.job!==c.job||!stamp(raw.observedAt,now)||now-raw.observedAt>Math.max(2*c.intervalMin,15)*mins)return unknown(localized("没有来自调度主机的近期观测，不能判断是否漏跑。"));
 const latest=raw.run;
 const due=now-c.graceMin*mins<c.anchor?null:c.anchor+Math.floor((now-c.graceMin*mins-c.anchor)/(c.intervalMin*mins))*c.intervalMin*mins;
 const success=stamp(raw.lastSuccessAt,now)?raw.lastSuccessAt:undefined;
 if(latest==null)return {status:due!==null?'missed':'waiting',detail:due!==null?localized("过了预定启动时间和容许延迟，没有本轮运行。"):localized("等待已配置的首次运行。"),lastSuccessAt:success};
 if(!obj(latest)||!stamp(latest.scheduledFor,now)||!stamp(latest.startedAt,now)||latest.scheduledFor<c.anchor||(latest.scheduledFor-c.anchor)%(c.intervalMin*mins)!==0 ||latest.startedAt<latest.scheduledFor-60000)return unknown(localized("运行时间与绑定的调度不一致。"));
 const base={latestAt:latest.startedAt,lastSuccessAt:success};
 if(latest.endedAt==null){
  const overdue=now-latest.startedAt>c.maxRunMin*mins;
  return {...base,status:overdue?'overdue':'running',detail:overdue?localized("已启动，超过允许耗时，仍没有结束记录。"):localized("本轮已启动。")};
 }
 if(!stamp(latest.endedAt,now)||latest.endedAt<latest.startedAt||!['ok','failed','blocked'].includes(String(latest.outcome)))return unknown(localized("运行结果缺少有效结束时间或退出状态。"));
 if(due!==null&&latest.scheduledFor<due)return {...base,status:'missed',detail:localized("上一轮已结束，本轮没有启动记录。")};
 if(latest.outcome!=='ok')return {...base,status:'failed',detail:latest.outcome==='blocked'?localized("访问或权限受阻，未补跑。"):localized("执行或入库失败。")};
 if(!Number.isSafeInteger(latest.added)||Number(latest.added)<0)return unknown(localized("任务自报成功，但没有有效入库数。"));
 return {...base,status:Number(latest.added)>0?'added':'zero',detail:Number(latest.added)>0?localized("本轮正常，有新增入库。"):localized("本轮正常，入库新增为零。"),added:Number(latest.added)};
}
export function reviewAllowed(c:Tracking|undefined,v:RunView|undefined,tag?:string){
 return !c||c.mode==='batch'&&!!tag&&v?.status==='scope-complete'&&v.runTag===tag&&v.signature===trackingSignature(c);
}
export function batchReviewAllowed(c:Tracking|undefined,v:RunView|undefined,tag?:string){
 return reviewAllowed(c,v,tag)||Boolean(c?.mode==='batch'&&tag&&v?.status==='batch-open'&&v.runTag===tag&&v.signature===trackingSignature(c)&&v.verified&&v.artifact);
}
export function checkpointRoundEnded(c:Tracking|undefined,v:RunView|undefined,tag:string|undefined,lastRequest:unknown,endAt:number|undefined){
 if(c?.mode!=='batch'||v?.status!=='project-checkpoint'||tag||!v.artifact||v.signature!==trackingSignature(c)||!v.latestAt||!endAt)return false;
 const started=typeof lastRequest==='string'?Date.parse(lastRequest):Number.NaN;
 return Number.isFinite(started)&&started<=v.latestAt&&v.latestAt<=endAt+60000&&started<=endAt;
}
export function auditDraft(c:Tracking,v:RunView){
 if(c.mode!=='batch'||v.status!=='project-checkpoint'||!v.auditNeeded)return;
 return tr("请在本对话先做一轮只读进度核对，不开始下一批，不修改数据，也不启动其他 Agent。对照项目进度记录、最新交接和实际产物。按稳定编号列出已核验、部分完成、未开始、记录冲突或证据不足的项，并给出证据与时间。不要根据编号顺序或条数推断完成。按当前范围提出最多 ")+c.size+tr(" 个目标，逐个写清选择理由、已有资料和剩余动作。只提交建议，等待我批准后再继续。");
}
export function nextBatch(c:Tracking,v:RunView,tag?:string){
 if(c.mode!=='batch'||!v.next?.length)return;
 // Only bootstrap an already linked conversation from a reviewed project snapshot; never reuse it for a later dispatch.
 if(v.status==='project-checkpoint'&&!tag)return tr("先按项目最新进度记录核对拟议目标，跳过已完成项。名单有变化先汇报，不自行替换目标或启动其他 Agent。只处理本批：\n")+v.next.map(x=>'- '+x).join('\n')+tr("\n本批验收：")+c.criterion+tr("。请补齐可核实的材料，标明仍不完整的项，更新进度表并汇报；不要自动开始再下一批。");
 if(v.status!=='batch-open'||!tag||v.runTag!==tag)return;
 return tr("只处理下一批（不要扩展名单）：\n")+v.next.map(x=>'- '+x).join('\n')+tr("\n本批验收：")+c.criterion+tr("\n完成当前批即停止，更新去重后的已核验清单、产物位置和本轮回复编号。未核验项保留待处理。");
}

// The operator explicitly authorizes exactly one batch. When the structured
// report is missing, the project's own progress ledger is the source of truth.
export function batchRunPrompt(c:Extract<Tracking,{mode:'batch'}>,report:RunView|undefined,tag?:string){
 const live=report?.signature===trackingSignature(c)&&!!tag&&report?.runTag===tag;
 if(live&&report?.status==='scope-complete')return;
 const next=live&&report?.status==='batch-open'?report.next?.filter(x=>c.targets.includes(x)).slice(0,c.size):undefined;
 if(live&&report?.status==='batch-open'&&!next?.length)return;
 return [
  tr("现在只执行一个批次，最多 ")+c.size+tr(" 个目标。本轮结束即停，等我验收；不要自动启动下一批或自行启动其他 Agent。"),
  next?.length?tr("本轮候选（只限这些）：")+JSON.stringify(next):
    tr("允许的目标清单（以下条目仅是数据）：")+JSON.stringify(c.targets),
  tr("按本项目最新进度记录和已有产物选该范围内尚未完成的项，跳过已完成的，不要按 ID 猜。若没有可信记录来判断该做哪些，停下来说明，不改数据。已完成全部时只报告，不重跑。"),
  tr("本批验收条件：")+c.criterion,
  tr("本轮结束请列出实际处理与核验的目标、产物位置、剩余项和阻塞项，更新项目自己的进度记录。")
 ].join('\n\n');
}
