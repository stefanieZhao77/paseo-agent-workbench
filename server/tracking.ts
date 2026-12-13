import {resolveLocale} from '../shared/i18n';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,open,rename,unlink,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import type {PluginServerContext} from '@getpaseo/plugin/server';
import {boardSettings} from '../shared/settings';
import {trackingRpc,runView} from '../shared/tracking-rpc';
import {assess,isAlert,trackingSignature,type RunView} from '../shared/run-tracking';
const dir=join(homedir(),'.paseo','handoff-lab-run-tracking');
const key=(task:string,host:string)=>createHash('sha256').update(JSON.stringify([task,host])).digest('hex');
async function readBound(path:string){
 let fd;
 try{
  const info=await lstat(path);if(!info.isFile()||info.size>65536)return null;
  fd=await open(path,'r');const buf=Buffer.alloc(65537),{bytesRead}=await fd.read(buf,0,buf.length,0);
  if(bytesRead>65536)return null;
  return JSON.parse(buf.subarray(0,bytesRead).toString('utf8').replace(/^\uFEFF/,''));
 }catch{return null;}finally{await fd?.close();}
}
export function registerTracking(server:PluginServerContext,settings:ReturnType<typeof server.registerSettings<typeof boardSettings.schema>>,root=dir){
 let views:Record<string,RunView>={},job:Promise<void>|undefined,disposed=false;
 async function loop(){
  const state=await settings.read();
  if(disposed||state.status!=='ready')return;
  const tasks=state.values.board.tasks.filter(t=>t.runTracking&&t.place&&!t.archivedAt&&t.state!=='done'&&t.state!=='failed').slice(0,100);
  const out:Record<string,RunView>=Object.create(null);
  if(!tasks.length){views=out;return;}
  await mkdir(root,{recursive:true});
  if(!(await lstat(root)).isDirectory())return;
  const now=Date.now();
  for(const t of tasks){
   if(disposed)return;
   const hostId=t.place!.serverId,base=key(t.id,hostId);
   const file=base+'.json',memo=join(root,base+'.status.json');
   const raw=await readBound(join(root,file));
   const old=runView.safeParse(await readBound(memo));
   const prev=old.success?old.data:undefined;
   const result=assess(t.runTracking!,raw,{hostId,taskId:t.id},now,resolveLocale(state.values.localePreference??'system'));
   const changed=!!prev&&prev.status!==result.status;
   const next:RunView={...result,signature:trackingSignature(t.runTracking!),file,checkedAt:now,changedAt:changed?now:prev?.changedAt??now,alertAt:isAlert(result.status)?(changed?now:prev?.alertAt):undefined};
   out[t.id]=next;
   if(!prev||changed||JSON.stringify({...prev,checkedAt:0})!==JSON.stringify({...next,checkedAt:0})){
    const temp=memo+'.'+randomUUID()+'.tmp';
    try{await writeFile(temp,JSON.stringify(next),{flag:'wx',mode:0o600});await rename(temp,memo);}
    catch{await unlink(temp).catch(()=>{});}
   }
  }
  if(!disposed)views=out;
 }
 function scan(){
  if(disposed)return Promise.resolve();
  return job??=(loop().catch(()=>{views={};}).finally(()=>{job=undefined;}));
 }
 server.handle(trackingRpc,async()=>{if(!Object.keys(views).length)await scan();return {views};});
 const timer=setInterval(()=>void scan(),30000);
 void scan();
 return ()=>{disposed=true;clearInterval(timer);};
}
