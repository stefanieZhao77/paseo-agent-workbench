type Cursor={seq:number;epoch:string};
const id='handoff-lab:visible-reply-cursors:v1';
type Saved=Cursor&{savedAt:number};
function all():Record<string,Saved>{
 try{const value=JSON.parse(globalThis.localStorage.getItem(id)??'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}
}
export function hasReplyReadCursor(key:string){return Boolean(all()[key]);}
export function replyWasSeen(key:string,cursor:Cursor){
 const old=all()[key];return old?.epoch===cursor.epoch&&old.seq>=cursor.seq;
}
export function rememberReplyRead(key:string,cursor:Cursor){
 if(!Number.isSafeInteger(cursor.seq)||cursor.seq<0||!cursor.epoch||replyWasSeen(key,cursor))return;
 try{const rows={...all(),[key]:{...cursor,savedAt:Date.now()}};
 globalThis.localStorage.setItem(id,JSON.stringify(Object.fromEntries(Object.entries(rows).sort(([,a],[,b])=>b.savedAt-a.savedAt).slice(0,500))));}catch{/* keep real-time behavior in restricted runtimes */}
}
