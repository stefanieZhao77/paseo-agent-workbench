import {tr} from '../shared/i18n';
export type Bead={id:string;title:string;status:string;lane:'ready'|'blocked'|'progress'|'other';priority:number|null};
const rec=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'?x as Record<string,unknown>:{};
export const str=(x:unknown)=>typeof x==='string'?x:'';
export function beadList(input:unknown):Record<string,unknown>[]{
 if(!Array.isArray(input))throw Error(tr("Beads 返回了无法识别的数据。"));
 return input.map(rec);
}
export function queue(raw:unknown,ready:unknown){
 const ids=new Set(beadList(ready).map(x=>str(x.id)));
 const all=beadList(raw);
 const issues:Bead[]=all.slice(0,100).flatMap(x=>{
  const id=str(x.id),status=str(x.status);
  if(!id)return [];
  const lane:Bead['lane']=status==='in_progress'?'progress':status==='blocked'?'blocked':ids.has(id)?'ready':status==='open'?'blocked':'other';
  return [{id,title:str(x.title)||id,status,lane,priority:typeof x.priority==='number'?x.priority:null}];
 });
 return {issues,truncated:all.length>100};
}
export function beadDetail(input:unknown,id:string){
 const rows=beadList(input);
 const x=rows.find(r=>r.id===id);
 if(!x)throw Error(tr("原工作区没有找到这个 Bead。"));
 const edges=(v:unknown)=>Array.isArray(v)?v.slice(0,100).map(rec).flatMap(r=>str(r.id)?[{id:str(r.id),title:str(r.title),status:str(r.status),kind:str(r.dependency_type)}]:[]):[];
 return {id,title:str(x.title)||id,description:str(x.description).slice(0,12000),acceptance:str(x.acceptance_criteria).slice(0,8000),dependencies:edges(x.dependencies),dependents:edges(x.dependents)};
}
