import {agentPrompt,type Task} from './team';

type Entry={turnMetrics?:readonly unknown[];turnId?:string;timestamp:string;seqStart:number;seqEnd:number;item:{type:string;text?:string;messageId?:string;clientMessageId?:string}};
type Cursor={epoch:string;seq:number};
type Page={agentId:string;agent?:{id:string;workspaceId?:string|null;cwd?:string|null;archivedAt?:string|null}|null;entries:readonly Entry[];gap?:boolean;staleCursor?:boolean;hasNewer?:boolean;hasOlder?:boolean;epoch?:string;startCursor?:Cursor|null;endCursor?:Cursor|null;error?:unknown};
type Timeline={refetch:(input:{direction:'tail'|'before'|'after';projection:'projected';limit:number;cursor?:Cursor;timeout?:number})=>Promise<Page>};
export type ReviewOutput={text:string;truncated:boolean};
export const reviewOutputReadLimit=80;
const maxChars=12000;
const isMessage=(e:Entry)=>e.item.type==='user_message'||e.item.type==='assistant_message';
const maxProjectedRows=512;

async function readFirstDispatch(task:Task,timeline:Timeline):Promise<ReviewOutput|null>{
 const p=task.place;
 let cursor:Cursor|undefined,entries:Entry[]=[];
 for(let i=0;i<6;i++){
  const page=await timeline.refetch({direction:'after',projection:'projected',limit:64,timeout:5000,...(cursor?{cursor}:{})});
  const a=page.agent;
  if(!p||page.agentId!==task.agentId||!a||a.id!==task.agentId||a.workspaceId!==p.workspaceId||a.cwd!==p.directory||
   a.archivedAt||page.error||page.gap||page.staleCursor||page.entries.length>maxProjectedRows||
   (cursor&&page.epoch!==cursor.epoch))return null;
  const messages=page.entries.filter(isMessage);
  if(cursor&&messages.some(e=>e.seqStart<=cursor!.seq))return null;
  entries=[...entries,...messages];
  const firstUser=entries.findIndex(e=>e.item.type==='user_message');
  const firstTurn=firstUser>=0?entries[firstUser].turnId:undefined;
  const boundary=firstUser>=0?entries.findIndex((e,index)=>index>firstUser&&e.item.type==='user_message'&&(!firstTurn||e.turnId!==firstTurn)):-1;
  if(!page.hasNewer||boundary>=0){
   const firstRound=boundary>=0?entries.slice(0,boundary):entries;
   if(firstRound.length>reviewOutputReadLimit)return null;
   return selectReviewOutput(task,{...page,hasNewer:false,entries:firstRound})??null;
  }
  const next=page.endCursor;
  if(entries.length>reviewOutputReadLimit||!next||next.epoch!==page.epoch||(cursor&&next.seq<=cursor.seq))return null;
  cursor=next;
 }
 return null;
}

export async function readReviewOutput(task:Task,timeline:Timeline):Promise<ReviewOutput|null>{
 const limit=20;
 // A new task starts at the beginning of its original session. Do not search
 // through many later user turns before fetching that first dispatch.
 if(!task.rework&&task.sessionMode!=='continue'){
  try{const first=await readFirstDispatch(task,timeline);if(first)return first;}catch{/* fall back to tail for older hosts */}
 }
 try{
  const tail=await timeline.refetch({direction:'tail',projection:'projected',limit,timeout:5000});
  if(tail.entries.length>maxProjectedRows||tail.agentId!==task.agentId||tail.gap||tail.staleCursor||tail.hasNewer||tail.error||!tail.agent)return null;
  // A projected agent timeline can include tool/reasoning spans that begin before
  // the requested tail and extend over independent user/assistant messages.
  let entries=tail.entries.filter(isMessage).slice(-reviewOutputReadLimit);
  let page=tail;
  for(let i=0;i<reviewOutputReadLimit/limit;i++){
   const result=selectReviewOutput(task,{...tail,entries});
   if(result)return result;
   const cursor=page.startCursor;
   if(i+1>=reviewOutputReadLimit/limit||entries.length>=reviewOutputReadLimit||!page.hasOlder||!cursor||page.epoch!==cursor.epoch)break;
   page=await timeline.refetch({direction:'before',cursor,projection:'projected',limit,timeout:5000});
   if(page.entries.length>maxProjectedRows||page.agentId!==tail.agentId||page.epoch!==tail.epoch||page.gap||page.staleCursor||page.error||
    !page.entries.length||page.entries.some(e=>e.seqStart>=cursor.seq)||
    (page.startCursor&&page.startCursor.seq>=cursor.seq))return null;
   entries=[...page.entries.filter(isMessage),...entries].slice(-reviewOutputReadLimit);
  }
 }catch{/* A missing/corrupt/changed timeline is not evidence of a task reply. */}
 return null;
}

// No bare "last assistant message" fallback: the prompt is the boundary for this card.
export function selectReviewOutput(task:Task,page:Page):ReviewOutput|undefined {
 const p=task.place,tag=task.tag,a=page.agent;
 if(!['review','done'].includes(task.state)||!p||!task.agentId||!tag?.startsWith(task.id+'-')||
  page.agentId!==task.agentId||!a||a.id!==task.agentId||a.workspaceId!==p.workspaceId||a.cwd!==p.directory||
  a.archivedAt||page.error||page.gap||page.staleCursor||page.hasNewer||!page.entries.length||page.entries.length>maxProjectedRows)return;
 const encoded=tag.slice(task.id.length+1).split('-')[0];
 if(!/^[a-z0-9]+$/.test(encoded))return;
 const launched=Number.parseInt(encoded,36);
 if(!Number.isSafeInteger(launched)||launched<1e12)return;
 let exactLegacy: string|undefined;
 if(!task.rework&&task.sessionMode!=='continue'){
  try{exactLegacy=agentPrompt({...task,state:'starting'});}catch{/* old unverified task */}
 }
 const ordered=page.entries.filter(isMessage).sort((x,y)=>x.seqStart-y.seqStart).slice(-reviewOutputReadLimit);
 if(ordered.some((e,i)=>!Number.isSafeInteger(e.seqStart)||!Number.isSafeInteger(e.seqEnd)||e.seqEnd<e.seqStart||
  (i>0&&ordered[i-1].seqStart>=e.seqStart)))return;
 const anchor=ordered.filter(e=>e.item.type==='user_message'&&typeof e.item.text==='string'&&
  Date.parse(e.timestamp)>=launched&&(e.item.text.startsWith('['+tag+']\n')||e.item.text===exactLegacy));
 if(anchor.length!==1)return;
 const start=anchor[0], turn=start.turnId;
 const after=ordered.slice(ordered.indexOf(start)+1);
 const nextUser=after.findIndex(e=>e.item.type==='user_message'&&(!turn||e.turnId!==turn));
 const within=nextUser<0?after:after.slice(0,nextUser);
 const candidates=within.filter(e=>e.item.type==='assistant_message'&&Boolean(e.item.text?.trim())&&
  (!turn?!e.turnId:e.turnId===turn));
 // Older provider history may omit turn IDs. A bounded, single answer between
 // the exact prompt and the next user message is the only unambiguous fallback.
 if(!turn&&(candidates.length!==1||within.some(e=>Boolean(e.turnId))))return;
 const reply=candidates.at(-1)?.item.text?.trim();
 if(!reply)return;
 return {text:reply.slice(0,maxChars),truncated:reply.length>maxChars};
}


// Successful Paseo turns can carry durable metrics on the projected turn footer.
// A plain assistant message, question answer, idle snapshot, or old round is not proof.
export async function readCompletedDispatch(task:Task,timeline:Timeline,nativeEndAt?:number,allowIdleReply=false):Promise<boolean>{
 const p=task.place,tag=task.tag;
 if(task.state!=='running'||!p||!task.agentId||!tag?.startsWith(task.id+'-'))return false;
 const encoded=tag.slice(task.id.length+1).split('-')[0];
 if(!/^[a-z0-9]+$/.test(encoded))return false;
 const dispatchedAt=Number.parseInt(encoded,36);
 if(!Number.isSafeInteger(dispatchedAt)||dispatchedAt<1e12)return false;
 let legacy: string|undefined;
 if(!task.rework&&task.sessionMode!=='continue'){
  try{legacy=agentPrompt({...task,state:'starting'});}catch{/* unverified legacy */}
 }
 try{
  let cursor:Cursor|undefined;
  const collected:Entry[]=[];
  // Long tool-heavy turns can place the dispatch well outside the short tail.
  // Keep per-card lookback bounded and never cross a different user turn.
  for(let i=0;i<8;i++){
   const page=await timeline.refetch({direction:cursor?'before':'tail',projection:'projected',limit:48,timeout:5000,...(cursor?{cursor}:{})});
   const a=page.agent;
   if(page.agentId!==task.agentId||!a||a.id!==task.agentId||a.cwd!==p.directory||a.workspaceId!==p.workspaceId||
    a.archivedAt||page.error||page.gap||page.staleCursor||(!cursor&&page.hasNewer)||page.entries.length>maxProjectedRows||
    page.entries.some(e=>!Number.isSafeInteger(e.seqStart)||(cursor&&e.seqStart>=cursor.seq))||(cursor&&page.epoch!==cursor.epoch))return false;
   collected.push(...page.entries);
   const users=collected.filter(e=>e.item.type==='user_message').sort((x,y)=>x.seqStart-y.seqStart);
   if(users.some((e,j)=>j>0&&users[j-1].seqStart===e.seqStart))return false;
   const anchors=users.filter(e=>e.item.text?.startsWith('['+tag+']\n')||(legacy&&e.item.text===legacy));
   if(anchors.length>1)return false;
   const anchor=anchors[0];
   if(anchor){
    const at=Date.parse(anchor.timestamp);
    if(!Number.isFinite(at)||at<dispatchedAt)return false;
    const rest=collected.filter(e=>e.seqStart>anchor.seqStart);
    if(rest.some(e=>e.item.type==='user_message'?(!anchor.turnId||e.turnId!==anchor.turnId):e.turnId&&e.turnId!==anchor.turnId))return false;
    const last=users.at(-1)!;
    const lastAt=Date.parse(last.timestamp);
    if(!Number.isFinite(lastAt)||lastAt<at)return false;
    if(anchor.turnId&&((nativeEndAt&&nativeEndAt>=lastAt)||rest.some(e=>e.seqStart>last.seqStart&&e.turnId===anchor.turnId&&Boolean(e.turnMetrics?.length))))return true;
    // In a verified idle snapshot some providers omit the end signal. An exact,
    // most recent dispatch and a persisted final reply warrant user review, not acceptance.
    if(!allowIdleReply||last!==anchor||!anchor.item.clientMessageId)return false;
    const newest=rest.slice().sort((a,b)=>b.seqStart-a.seqStart)[0];
    const answeredAt=Date.parse(newest?.timestamp??'');
    return newest?.item.type==='assistant_message'&&newest.turnId===anchor.turnId&&Boolean(newest.item.messageId&&newest.item.text?.trim())&&
      Number.isFinite(answeredAt)&&answeredAt>=at;
   }
   // A later native steer can be in the same foreground turn as the dispatch.
   // Search preceding pages only if the visible user inputs could all be steers.
   if(users.some(e=>!e.turnId||e.turnId!==users.at(-1)?.turnId||!(Date.parse(e.timestamp)>=dispatchedAt)))return false;
   const next:Cursor|null|undefined=page.startCursor;
   if(!page.hasOlder||!next||next.epoch!==page.epoch||(cursor&&next.seq>=cursor.seq))return false;
   cursor=next;
  }
 }catch{/* unauthenticated, lost host or unsupported older timeline: leave pending */}
 return false;
}


// Repair a lost transport receipt only from the exact persisted user message.
// This is read-only; callers must never resend based on a missing match.
type ReceiptPage=Omit<Page,'entries'>&{entries:readonly {seqStart:number;timestamp?:string;item:{type:string;text?:string}}[]};
export function dispatchReceiptOnPage(task:Task,page:ReceiptPage):boolean{
 const p=task.place,tag=task.tag,agentId=task.agentId;
 if(task.state!=='starting'||!task.rework||!p||!agentId||!tag?.startsWith(task.id+'-'))return false;
 const encoded=tag.slice(task.id.length+1).split('-')[0];
 if(!/^[a-z0-9]+$/.test(encoded))return false;
 const at=Number.parseInt(encoded,36), a=page.agent;
 if(!Number.isSafeInteger(at)||at<1e12||page.agentId!==agentId||a?.id!==agentId||a.workspaceId!==p.workspaceId||a.cwd!==p.directory||
    a.archivedAt||page.error||page.gap||page.staleCursor||page.hasNewer||page.entries.length>maxProjectedRows)return false;
 const exact=page.entries.filter(e=>e.item.type==='user_message'&&e.item.text?.startsWith('['+tag+']\n'));
 return exact.length===1&&Number.isSafeInteger(exact[0].seqStart)&&exact[0].seqStart>=0&&Date.parse(exact[0].timestamp??'')>=at;
}

export async function readDispatchReceipt(task:Task,timeline:Timeline):Promise<boolean>{
 const page=await timeline.refetch({direction:'tail',projection:'projected',limit:24,timeout:15000});
 return dispatchReceiptOnPage(task,page);
}
