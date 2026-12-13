type Choice={label:string;description?:string};
type Question={header:string;prompt:string;options:Choice[];multiple:boolean;allowOther:boolean;allowEmpty:boolean};
export type QuestionRequest={id:string;questions:Question[]};
export type AnswerDraft=Record<string,{choices:string[];text:string}>;

const obj=(x:unknown)=>x&&typeof x==='object'?x as Record<string,unknown>:undefined;
const str=(x:unknown)=>typeof x==='string'&&x.trim()?x:undefined;

// Only structured questions: never treat a plan, tool approval, or plain chat as one.
export function questionRequests(pending:unknown):QuestionRequest[]{
 if(!Array.isArray(pending))return [];
 const out:QuestionRequest[]=[];
 for(const raw of pending){
  const p=obj(raw),id=str(p?.id),items=obj(p?.input)?.questions;
  if(!id||p?.kind!=='question'||!Array.isArray(items)||!items.length||items.length>20)continue;
  const questions:Question[]=[];
  for(const item of items){
   const q=obj(item),header=str(q?.header),prompt=str(q?.question);
   if(!q||!header||!prompt||q.isSecret||!Array.isArray(q.options)||q.options.length>30||questions.some(x=>x.header===header))break;
   const options:Choice[]=[];
   for(const rawOption of q.options){
    const o=obj(rawOption),label=str(o?.label);
    if(!label||options.some(x=>x.label===label)||(q.multiSelect===true&&label.includes(',')))break;
    options.push({label,description:str(o?.description)});
   }
   if(options.length!==q.options.length)break;
   questions.push({header,prompt,options,multiple:q.multiSelect===true,allowOther:!options.length||q.allowOther===true||q.isOther===true,allowEmpty:!options.length&&q.allowEmpty===true});
  }
  if(questions.length===items.length)out.push({id,questions});
 }
 return out;
}

export function encodeAnswers(request:QuestionRequest,draft:AnswerDraft):Record<string,string>|undefined{
 const values:[string,string][]=[];
 for(const q of request.questions){
  const a=Object.hasOwn(draft,q.header)?draft[q.header]:undefined;
  const labels=a?.choices??[],typed=q.allowOther?(a?.text??'').trim():'';
  if(labels.some(l=>!q.options.some(o=>o.label===l))||(!q.multiple&&labels.length>1)||(q.multiple&&typed.includes(',')))return;
  const result=typed?(q.multiple?[...labels,typed].join(', '):typed):labels.join(', ');
  if(!result&&!q.allowEmpty)return;
  values.push([q.header,result]);
 }
 return Object.fromEntries(values);
}
