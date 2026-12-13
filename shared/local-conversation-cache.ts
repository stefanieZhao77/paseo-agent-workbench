import {tr} from '../shared/i18n';
import type {ConversationMessage,ConversationPreview} from './conversation-preview';
const key='handoff-lab:conversation-preview:v1';
const ttl=24*60*60*1000,limit=16,messageLimit=8,textLimit=4000;
type Row={scope:string;identity:string;at:number;messages:ConversationMessage[]};
const now=()=>Date.now();
function identityParts(value:string):string[]{
 try{const v=JSON.parse(value);return Array.isArray(v)&&v.length===4&&v.every(x=>typeof x==='string'&&x.length>0&&x.length<=2048)?v:[];}catch{return [];}
}
function safeMessage(m:unknown):m is ConversationMessage{
 if(!m||typeof m!=='object')return false;
 const x=m as ConversationMessage;
 return (x.role==='assistant'||x.role==='user')&&typeof x.text==='string'&&x.text.length>0&&x.text.length<=textLimit;
}
function rows():Row[]{
 try{
  const serialized=globalThis.localStorage?.getItem(key);
  if(!serialized||serialized.length>1_900_000)return [];
  const raw=JSON.parse(serialized),time=now();
  if(!Array.isArray(raw))return [];
  return raw.slice(0,limit).filter(x=>x&&typeof x.scope==='string'&&x.scope.length<=300&&
   typeof x.identity==='string'&&identityParts(x.identity).length===4&&Number.isFinite(x.at)&&x.at<=time&&time-x.at<ttl&&
   Array.isArray(x.messages)&&x.messages.length>0&&x.messages.length<=messageLimit&&x.messages.every(safeMessage));
 }catch{return [];}
}
function write(rows:Row[]){
 try{globalThis.localStorage?.setItem(key,JSON.stringify(rows.slice(0,limit)));}catch{/* caching is optional on restricted clients */}
}
export function readLocalConversation(scope:string|undefined,identity:string):ConversationPreview|undefined{
 if(!scope)return;
 const row=rows().find(x=>x.scope===scope&&x.identity===identity);
 if(row)return {messages:row.messages.map(({role,text,breakBefore})=>({role,text,...(breakBefore?{breakBefore:true}:{})})),hasMore:false};
}
export function rememberLocalConversation(scope:string|undefined,identity:string,page:ConversationPreview){
 if(!scope||scope.length>300||identityParts(identity).length!==4||!page.messages.length)return;
 const messages=page.messages.slice(-messageLimit).map(m=>({role:m.role,
  text:m.text.replace(/data:[a-z0-9.+/-]+(?:;[a-z0-9=+-]+)*,[^\s)>'"]+/gi,tr("[嵌入内容未缓存]")).slice(0,textLimit),
  ...(m.breakBefore?{breakBefore:true}:{})})).filter(safeMessage);
 if(messages.some(m=>m.role==='assistant'))write([{scope,identity,at:now(),messages},...rows().filter(x=>x.scope!==scope||x.identity!==identity)]);
}
export function forgetLocalConversation(scope:string|undefined,host:string,agent:string){
 if(!scope)return;
 const all=rows(),keep=all.filter(x=>{const [h,a]=identityParts(x.identity);return x.scope!==scope||h!==host||a!==agent;});
 if(keep.length!==all.length)write(keep);
}
