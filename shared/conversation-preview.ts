import {tr} from '../shared/i18n';
export type ConversationCursor={epoch:string;seq:number};
type Cursor=ConversationCursor;
type Entry={timestamp?:string;seqStart:number;seqEnd?:number;item:{type:string;text?:string}};
export type ConversationSnapshot={id:string;workspaceId?:string|null;cwd?:string|null;archivedAt?:string|null;status?:string;activeTurn?:{startedAt?:unknown}|null;pendingPermissions?:unknown[];attentionTimestamp?:unknown;attentionReason?:unknown;lastUserMessageAt?:string|null};
type Page={
 agentId:string;agent?:ConversationSnapshot|null;
 epoch?:string;startCursor?:Cursor|null;entries:readonly Entry[];hasOlder?:boolean;hasNewer?:boolean;
 gap?:boolean;staleCursor?:boolean;error?:unknown;
};
type Timeline={refetch:(input:{direction:'tail'|'before';projection:'projected';limit:number;cursor?:Cursor;timeout?:number})=>Promise<Page>};
export type ConversationBinding={agentId:string;workspaceId:string;cwd:string};
export type ConversationMessage={role:'user'|'assistant';text:string;seq?:number;seqEnd?:number;breakBefore?:boolean};
export type ConversationPreview={messages:ConversationMessage[];hasMore:boolean;older?:Cursor;epoch?:string};
export type ConversationTurn={key:string;request?:string;replies:string[]};
export function conversationTurns(messages:readonly ConversationMessage[]):ConversationTurn[]{
 const turns:ConversationTurn[]=[];
 for(const [idx,message] of messages.entries()){
  const key=`${message.role}:${message.seq??idx}`;
  if(message.role==='user')turns.push({key,request:message.text,replies:[]});
  else{
   if(!turns.length||message.breakBefore)turns.push({key,replies:[]});
   turns[turns.length-1].replies.push(message.text);
  }
 }
 return turns.reverse();
}
export function mergeConversation(previous:ConversationPreview|undefined,next:ConversationPreview,older:boolean):ConversationPreview{
 if(!previous)return next;
 if(previous.epoch!==next.epoch){if(older)throw Error(tr("时间线已变化"));return next;}
 if(older)return {...next,messages:[...next.messages,...previous.messages]};
 if(!next.messages.length)return previous.messages.length?previous:next;
 const end=(x:ConversationMessage|undefined)=>x?.seqEnd??x?.seq??-1;
 if(end(previous.messages.at(-1))>end(next.messages.at(-1)))return previous;
 const start=next.messages[0].seq??0;
 const preceding=previous.messages.filter(m=>(m.seq??-1)<start);
 if(!preceding.length)return next;
 const overlaps=previous.messages.some(m=>m.seq===start);
 const messages=overlaps?next.messages:next.messages.map((m,i)=>i===0?{...m,breakBefore:true}:m);
 return {...previous,messages:[...preceding,...messages]};
}
const limit=24, messageLimit=12, textLimit=16000, maxProjectedRows=512, previewTimeout=15000;

/** Only render ordinary messages from the selected session. Nothing is sent or saved. */
export async function readConversationPreview(binding:ConversationBinding,timeline:Timeline,older?:Cursor,onSnapshot?:(agent:ConversationSnapshot)=>void,onPage?:(page:Page)=>void):Promise<ConversationPreview>{
 const {agentId,workspaceId,cwd}=binding;
 if(!agentId||!workspaceId||!cwd)throw Error(tr("原会话或工作区不完整，未读取对话。"));
 const matches=(a:Page['agent'])=>a?.id===agentId&&a.workspaceId===workspaceId&&a.cwd===cwd&&!a.archivedAt;
 const checked=async(direction:'tail'|'before',cursor?:Cursor)=>{
  const request={direction,projection:'projected' as const,...(cursor?{cursor}:{})};
  let page:Page;
  try{page=await timeline.refetch({...request,limit,timeout:previewTimeout});}
  catch(error){
   // The native chat can still be usable when a long projected page cannot be transferred.
   if(direction!=='tail'||!/tim(?:e|ed)[ -]?out|timeout/i.test(error instanceof Error?error.message:String(error)))throw error;
   page=await timeline.refetch({...request,limit:6,timeout:previewTimeout});
  }
  if(page.agentId!==agentId||!matches(page.agent)||page.error||page.gap||page.staleCursor||
    (direction==='tail'&&page.hasNewer)||(cursor&&(page.epoch!==cursor.epoch||page.entries.some(e=>e.seqStart>=cursor.seq)))||
    page.entries.length>maxProjectedRows)throw Error(tr("原会话未能核对，或时间线已变化，请打开原对话查看。"));
  if(direction==='tail')onPage?.(page);
  return page;
 };
 const pick=(p:Page)=>p.entries.filter(e=>(e.item.type==='user_message'||e.item.type==='assistant_message')&&
  typeof e.item.text==='string'&&Boolean(e.item.text.trim()));
 let page=older?await checked('before',older):await checked('tail');
 const epoch=page.epoch;
 if(!older&&page.agent)onSnapshot?.(page.agent);
 let entries=pick(page);
 // A verified reply on the tail is usable immediately. Older tool-heavy
 // pages must not block it, especially when the remote host is slow.
 for(let i=1;i<4&&entries.length<messageLimit&&(older||!entries.some(e=>e.item.type==='assistant_message'))&&
  page.hasOlder&&page.startCursor&&page.startCursor.epoch===epoch;i++){
  page=await checked('before',page.startCursor);
  entries=[...pick(page),...entries];
 }
 entries.sort((a,b)=>a.seqStart-b.seqStart);
 if(entries.some((e,i)=>!Number.isSafeInteger(e.seqStart)||e.seqStart<0||(i>0&&entries[i-1].seqStart>=e.seqStart)))
  throw Error(tr("时间线顺序无法核对，请打开原对话查看。"));
 return summarize(entries,page,epoch,older);
}
function summarize(entries:Entry[],page:Page,epoch?:string,older?:Cursor):ConversationPreview{
 const retained=entries.slice(-messageLimit);
 const messages=retained.map(({item,seqStart,seqEnd})=>{
  const text=item.text!.trim();
  return {role:item.type==='user_message'?'user' as const:'assistant' as const,seq:seqStart,...(Number.isSafeInteger(seqEnd)&&seqEnd!>=seqStart?{seqEnd}:{}),text:text.length>textLimit?text.slice(0,textLimit)+tr("\n\n（此处只显示前 16,000 字符，全文见原会话。）"):text};
 });
 const hasMore=Boolean(page.hasOlder)||entries.length>messageLimit;
 const next=entries.length>messageLimit&&epoch?{epoch,seq:retained[0].seqStart}:page.startCursor;
 return {messages,hasMore,...(epoch?{epoch}:{}),...(hasMore&&next&&next.epoch===epoch&&(!older||next.seq<older.seq)?{older:next}:{})};
}

/** The projected live event must carry a committed message ID and sequence. */
export function appendLiveReply(page:ConversationPreview|undefined,event:{epoch:string;seq:number;text:string}):ConversationPreview|undefined{
 if(!event.epoch||!Number.isSafeInteger(event.seq)||event.seq<0||!event.text.trim()||(page?.epoch&&page.epoch!==event.epoch))return;
 const last=page?.messages.at(-1);
 if(last&&(last.seqEnd??last.seq??-1)>=event.seq)return;
 const text=event.text.trim();
 const message:ConversationMessage={role:'assistant',seq:event.seq,breakBefore:Boolean(last),text:text.length>textLimit?text.slice(0,textLimit)+tr("\n\n（此处只显示前 16,000 字符，全文见原会话。）"):text};
 const messages=[...(page?.messages??[]),message];
 return {epoch:event.epoch,messages:messages.slice(-36),hasMore:page?.hasMore??false,older:page?.older};
}
export type ReplyCursor={seq:number;epoch:string;at:number};
export async function readReplyTail(binding:ConversationBinding,timeline:Timeline,onPreview?:(preview:ConversationPreview)=>void):Promise<ReplyCursor|undefined>{
 const p=await timeline.refetch({direction:'tail',projection:'projected',limit:16,timeout:5000});
 const a=p.agent;
 if(p.agentId!==binding.agentId||a?.id!==binding.agentId||a.workspaceId!==binding.workspaceId||a.cwd!==binding.cwd||
  a.archivedAt||p.error||p.gap||p.staleCursor||p.hasNewer||!p.epoch||p.entries.length>maxProjectedRows)return;
 const messages=p.entries.filter(e=>['assistant_message','user_message'].includes(e.item.type)&&e.item.text?.trim()).sort((x,y)=>x.seqStart-y.seqStart);
 if(messages.every((e,i)=>Number.isSafeInteger(e.seqStart)&&e.seqStart>=0&&(!i||messages[i-1].seqStart<e.seqStart)))
  onPreview?.(summarize(messages,p,p.epoch));
 const e=messages.at(-1),at=Date.parse(e?.timestamp??'');
 if(e?.item.type!=='assistant_message'||!Number.isSafeInteger(e.seqStart)||e.seqStart<0||!Number.isFinite(at))return;
 const seq=Number.isSafeInteger(e.seqEnd)&&e.seqEnd!>=e.seqStart?e.seqEnd!:e.seqStart;
 return {seq,epoch:p.epoch,at};
}
