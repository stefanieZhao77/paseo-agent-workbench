import assert from 'node:assert/strict';
const {readConversationPreview,conversationTurns,mergeConversation,appendLiveReply}=await import('../shared/conversation-preview.ts');
const binding={agentId:'session',workspaceId:'workspace',cwd:'/example'};
const e=(seq,type,text)=>({seqStart:seq,item:{type,text}});
const page={agentId:binding.agentId,agent:{id:binding.agentId,workspaceId:binding.workspaceId,cwd:binding.cwd},epoch:'one',entries:[]};
const tail={...page,hasOlder:true,startCursor:{epoch:'one',seq:5},entries:[e(5,'reasoning','Do not display'),e(6,'assistant_message',' Result '),e(7,'tool_call','Private tool') ]};
const before={...page,hasNewer:true,entries:[e(1,'user_message','User request'),e(4,'assistant_message','  ')]};
const calls=[];
const result=await readConversationPreview(binding,{refetch:async a=>{calls.push(a);return a.direction==='tail'?tail:before;}});
assert.deepEqual(result,{messages:[{role:'assistant',seq:6,text:'Result'}],hasMore:true,older:{epoch:'one',seq:5},epoch:'one'});
assert.deepEqual(calls.map(a=>a.direction),['tail']);
const earlier=await readConversationPreview(binding,{refetch:async a=>{calls.push(a);return before;}},result.older);
const mergedResult=mergeConversation(result,earlier,true);
assert.deepEqual(mergedResult.messages,[{role:'user',seq:1,text:'User request'},{role:'assistant',seq:6,text:'Result'}]);
assert.deepEqual(calls[1].cursor,{epoch:'one',seq:5});
assert(calls.every(a=>a.limit===24&&a.projection==='projected'&&a.timeout===15000));
const slow=await readConversationPreview(binding,{refetch:async a=>{if(a.direction!=='tail')throw Error('Slow Mac history page');return tail;}});
assert.equal(slow.messages.at(-1).text,'Result');
const toolsOnly={...tail,entries:tail.entries.filter(e=>e.item.type!=='assistant_message')};
const sparse=await readConversationPreview(binding,{refetch:async a=>a.direction==='tail'?toolsOnly:{...before,entries:[e(2,'assistant_message','Earlier reply')]}});
assert.equal(sparse.messages.at(-1).text,'Earlier reply');
const long=e(20,'assistant_message','x'.repeat(16010));
const large=await readConversationPreview(binding,{refetch:async()=>({...page,entries:[...Array.from({length:17},(_,i)=>e(i,'user_message',String(i))),long]})});
assert.equal(large.messages.length,12);
assert.equal(large.messages[0].text,'6');
assert.match(large.messages.at(-1).text,/^x{16000}\n\n（此处只显示前 16,000 字符/);
assert.equal(large.hasMore,true);
assert.deepEqual(large.older,{epoch:'one',seq:6});
const oldest=await readConversationPreview(binding,{refetch:async a=>{
 assert.equal(a.direction,'before');assert.equal(a.cursor.seq,6);
 return {...page,entries:Array.from({length:6},(_,i)=>e(i,'user_message',String(i)))};
}},large.older);
assert.equal(oldest.messages.at(-1).text,'5');
assert.equal(oldest.hasMore,false);
assert.deepEqual(conversationTurns([
 {role:'assistant',text:'prior partial'},{role:'user',text:'First'},{role:'assistant',text:'First reply'},
 {role:'user',text:'Second'},{role:'assistant',text:'Progress'},{role:'assistant',text:'Final'}
]),[{key:'user:3',request:'Second',replies:['Progress','Final']},{key:'user:1',request:'First',replies:['First reply']},{key:'assistant:0',replies:['prior partial']}]);
assert.deepEqual(await readConversationPreview(binding,{refetch:async()=>page}),{messages:[],hasMore:false,epoch:'one'});
const refreshed=mergeConversation(mergedResult,{messages:[{role:'assistant',seq:6,text:'Completed'}],hasMore:true,epoch:'one'},false);
assert.deepEqual(conversationTurns(refreshed.messages),[{key:'user:1',request:'User request',replies:['Completed']}]);
const gap=mergeConversation(mergedResult,{messages:[{role:'assistant',seq:20,text:'Latest only'}],hasMore:true,epoch:'one'},false);
assert.deepEqual(conversationTurns(gap.messages),[{key:'assistant:20',replies:['Latest only']},{key:'user:1',request:'User request',replies:['Result']}]);
assert.equal(gap.messages[2].breakBefore,true);
assert.equal(mergeConversation(result,{messages:[],hasMore:false,epoch:'two'},false).messages.length,0);
for(const bad of [{agentId:'other'},{agent:{...page.agent,workspaceId:'else'}},{agent:{...page.agent,cwd:'/else'}},{agent:{...page.agent,archivedAt:'yesterday'}},{gap:true},{hasNewer:true},{entries:[e(6,'assistant_message','A'),e(6,'assistant_message','B')]}]){
 await assert.rejects(readConversationPreview(binding,{refetch:async()=>({...page,...bad})}));
}
await assert.rejects(readConversationPreview(binding,{refetch:async a=>a.direction==='tail'?toolsOnly:{...before,epoch:'two'}}));
console.log('Conversation preview: identity, pagination, ordering, bounded messages and hidden tool/reasoning content passed (synthetic).');

let snapshot;
await readConversationPreview(binding,{refetch:async()=>tail},undefined,s=>{snapshot=s;});
assert.equal(snapshot.workspaceId,binding.workspaceId);
const updated=appendLiveReply(result,{epoch:'one',seq:15,text:'Fresh live result'});
assert.equal(updated.messages.at(-1).text,'Fresh live result');
assert.equal(mergeConversation(updated,result,false),updated);
assert.equal(appendLiveReply(updated,{epoch:'other',seq:16,text:'Wrong epoch'}),undefined);
assert.equal(appendLiveReply(updated,{epoch:'one',seq:15,text:'Repeated event'}),undefined);

const {readReplyTail}=await import('../shared/conversation-preview.ts');
let sharedPreview, tailRequests=0;
const unreadTail={...tail,entries:tail.entries.map(entry=>({...entry,timestamp:'2026-11-30T07:26:00Z'}))};
const unreadMarker=await readReplyTail(binding,{refetch:async()=>{tailRequests++;return unreadTail;}},value=>{sharedPreview=value;});
assert.equal(tailRequests,1);
assert.equal(unreadMarker.seq,6);
assert.deepEqual(sharedPreview,result);
sharedPreview=undefined;
assert.equal(await readReplyTail(binding,{refetch:async()=>({...unreadTail,agentId:'foreign'})},value=>{sharedPreview=value;}),undefined);
assert.equal(sharedPreview,undefined);
console.log('Unread polling reuses its verified tail as a preview without an extra fetch or cross-session data.');
