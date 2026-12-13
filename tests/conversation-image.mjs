import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {transformSync}=require(process.env.CHECK_ESBUILD);
const source=readFileSync(new URL('../index.server.ts',import.meta.url),'utf8');
const mod={exports:{}},dir=mkdtempSync(join(tmpdir(),'paseo-image-test-'));
const descriptor={name:'conversation.image'};
const refs={'node:os':{homedir:()=>dir},'@getpaseo/plugin/server':{},'zod':{},'./shared/conversation-image':{conversationImage:descriptor},'./shared/settings':{},'./shared/i18n':{tr:(text)=>text},'./shared/proposals':{},'./server/tracking':{registerTracking:()=>()=>{}}};
new Function('module','exports','require',transformSync(source,{format:'cjs',loader:'ts'}).code)(mod,mod.exports,key=>refs[key]??require(key));
const input={serverId:'s',agentId:'a',workspaceId:'w',cwd:'/repo',href:'file:///tmp/display.png'};
const task={agentId:'a',place:{serverId:'s',workspaceId:'w',directory:'/repo'}};
let handler;
mod.exports.default({registerSettings:()=>({read:async()=>({status:'ready',values:{board:{tasks:[task]}}})}),handle:(desc,fn)=>{assert.equal(desc,descriptor);handler=fn;}});
const cached=join(dir,'.paseo','handoff-lab-conversation-images');
mkdirSync(cached,{recursive:true});
const digest=createHash('sha256').update(JSON.stringify(Object.values(input))).digest('hex');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqioAAAAASUVORK5CYII=','base64');
try {
 assert.deepEqual(await handler(input),{base64:null});
 writeFileSync(join(cached,digest+'.png'),pixel);
 assert.equal((await handler(input)).base64,pixel.toString('base64'));
 for(const other of [{...input,agentId:'bad'},{...input,workspaceId:'bad'},{...input,serverId:'bad'},{...input,href:'file:///etc/passwd'}])assert.deepEqual(await handler(other),{base64:null});
 writeFileSync(join(cached,digest+'.png'),'not a picture');
 assert.deepEqual(await handler(input),{base64:null});
} finally {
 // Remove only the files created by this test, without recursive deletion.
 for(const p of [join(cached,digest+'.png'),cached,join(dir,'.paseo'),dir]){
  if(p.endsWith('.png'))rmSync(p,{force:true});
  else require('node:fs').rmdirSync(p);
 }
}
console.log('Conversation image server: correct card permits a scoped cached PNG; cross-card, arbitrary paths and invalid content are rejected.');
