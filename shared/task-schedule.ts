import {tr} from '../shared/i18n';
import type {Task} from './team';
export type TaskSchedule={
 kind:'start'|'reply'; nextAt:number; remaining:number|null; intervalMin?:number; note?:string;
 armedRev:number; binding:string; last?:{at:number;result:'reserved'|'missed'};
};
export const timeWindow=120000;
// Null represents an active repeating plan without an execution limit.
export function scheduleHasRuns(s?:TaskSchedule):s is TaskSchedule{
 return !!s&&(s.remaining===null?s.kind==='reply'&&!!s.intervalMin:s.remaining>0);
}
export function scheduleBinding(t:Task,kind:TaskSchedule['kind']):string{
 const p=t.place;
 return JSON.stringify([t.id,p?.serverId,p?.workspaceId,p?.directory,kind==='reply'?t.agentId:null]);
}
export function scheduleEligible(t:Task,kind:TaskSchedule['kind']):boolean{
 if(!t.place||t.archivedAt||t.runTracking?.mode==='scheduled')return false;
 return kind==='start'
 ? !t.tag&&!t.agentId&&(t.state==='approved'||(t.state==='backlog'&&!t.id.startsWith('PROPOSAL-')))
 : !!t.agentId&&['running','review'].includes(t.state);
}
export function scheduleMatches(t:Task,s:TaskSchedule):boolean{
 return scheduleEligible(t,s.kind)&&s.binding===scheduleBinding(t,s.kind)&&(s.kind==='reply'||s.armedRev===t.rev);
}
export function consumeSlot(s:TaskSchedule,at:number,result:'reserved'|'missed',rev:number,now:number):TaskSchedule{
 const step=(s.intervalMin??0)*60000;
 const elapsed=step>0?1+Math.floor(Math.max(0,now-at)/step):0;
 const count=s.remaining===null?elapsed:step>0?Math.min(s.remaining,elapsed):s.remaining;
 return {...s,armedRev:rev,remaining:s.remaining===null?null:s.remaining-count,nextAt:step>0?at+count*step:at,last:{at,result}};
}
export function statusMessage(note?:string):string{
 return tr("仅做一次只读状态检查：查看这项任务已有的进度或运行记录，简要说明当前状态、最近一次进展、异常和证据。无法核实就说无法核实。不要启动或重启任务，不要修改任何文件、配置或权限，不要向外发送内容。")+(note?tr("\n检查重点（不改变只读限制）：")+note:'');
}
