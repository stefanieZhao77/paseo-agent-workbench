import {tr} from '../shared/i18n';
export type EffortOption={id:string;label:string};
export type ModelOption={id:string;label:string;provider:string;model:string;aliases:readonly string[];efforts:EffortOption[]};
type Entry={status:string;enabled?:boolean;provider:string;models?:readonly {id:string;label?:string;aliases?:readonly string[];isSelectable?:boolean;thinkingOptions?:readonly EffortOption[]|null}[]|null};
export function modelOptions(entries:readonly Entry[]):ModelOption[]{
 const options=new Map<string,ModelOption>();
 for(const entry of entries){
  if(entry.status!=='ready'||entry.enabled===false||!entry.provider)continue;
  for(const model of entry.models??[]){
   if(!model.id||model.isSelectable===false)continue;
   const id=entry.provider+'/'+model.id;
   if(!options.has(id))options.set(id,{id,provider:entry.provider,model:model.id,label:entry.provider+'  /  '+(model.label||model.id),aliases:model.aliases??[],
    efforts:[...new Map((model.thinkingOptions??[]).filter(o=>o.id).map(o=>[o.id,{id:o.id,label:o.label||o.id}])).values()]});
  }
 }
 return [...options.values()];
}
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase();
const match=(text:string,token:string)=>{
 if(text.includes(token))return true;
 let pos=0;
 for(const ch of token){const found=text.indexOf(ch,pos);if(found===-1)return false;pos=found+1;}
 return true;
};
export function modelGroups(options:ModelOption[],query:string){
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
 const groups=new Map<string,ModelOption[]>();
 for(const m of options){
  const haystack=normalize([m.label,m.id,...m.aliases].join(' '));
  if(!terms.every(t=>match(haystack,t)))continue;
  if(!groups.has(m.provider))groups.set(m.provider,[]);
  groups.get(m.provider)!.push(m);
 }
 return [...groups].sort(([a],[b])=>a.localeCompare(b));
}
export function launchModel(m:ModelOption,effort?:string){
 if(effort&&!m.efforts.some(o=>o.id===effort))throw Error(tr("目标工作区不支持所选推理强度，请核对后重新提交。"));
 return {provider:m.id,...(effort?{thinkingOptionId:effort}:{})};
}
