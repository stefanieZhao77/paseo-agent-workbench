import {localizedDiagnostic,resolveLocale,tr as translate} from './shared/i18n';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import type {PluginServerContext} from '@getpaseo/plugin/server';
import {conversationImage} from './shared/conversation-image';
import {boardSettings} from './shared/settings';
 import {registerTracking} from './server/tracking';

export function registerConversationImages(server:PluginServerContext,settings:ReturnType<typeof server.registerSettings<typeof boardSettings.schema>>){
 server.handle(conversationImage,async ({serverId,agentId,workspaceId,cwd,href})=>{
  const config=await settings.read();
  if(config.status!=='ready'||!config.values.board.tasks.some(t=>t.agentId===agentId&&t.place?.serverId===serverId&&
    t.place.workspaceId===workspaceId&&t.place.directory===cwd))return {base64:null};
  // Only pre-approved/copied images; never open the path supplied by a transcript.
  const name=createHash('sha256').update(JSON.stringify([serverId,agentId,workspaceId,cwd,href])).digest('hex')+'.png';
  const path=join(homedir(),'.paseo','handoff-lab-conversation-images',name);
  try{
   const stat=await lstat(path);
   if(!stat.isFile()||stat.size<24||stat.size>512000)return {base64:null};
   const bytes=await readFile(path);
   if(bytes.length!==stat.size||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
    bytes.toString('ascii',12,16)!=='IHDR')return {base64:null};
   const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
   if(!width||!height||width>8192||height>8192||width*height>20000000)return {base64:null};
   return {base64:bytes.toString('base64')};
  }catch{return {base64:null};}
 });
}

import * as sdk from '@getpaseo/plugin/server';
import {z} from 'zod';
import {allowProposalTools,makeProposal,proposalKey,proposalOrigin} from './shared/proposals';

export default function contribute(server:PluginServerContext) {
 const settings=server.registerSettings(boardSettings);
 if(typeof server.handle==='function')registerConversationImages(server,settings);
 const stopTracking=typeof server.handle==='function'?registerTracking(server,settings):()=>{};
 // On older hosts keep the existing archive and Kanban available without this integration.
 if(typeof server.addHook!=='function'||typeof sdk.defineAgentTool!=='function')return stopTracking;
 const claimTool=(locale:ReturnType<typeof resolveLocale>)=>sdk.defineAgentTool({
  name:'handoff_lab_propose_claim',
  description:translate("请求认领同一工作区中尚未启动的现有看板任务，仅提交建议，不启动任务。必须知道准确的任务编号。",locale),
  input:z.object({taskId:z.string().trim().min(1).max(128),reason:z.string().trim().min(1).max(500)}).strict(),
  async execute(input,{agent,paseo,signal}){
   const current=await settings.read();
   const locale=resolveLocale(current.status==='ready'?current.values.localePreference??'system':'system');
   const tr=(text:string)=>translate(text,locale);
   if(signal.aborted||current.status!=='ready')throw Error(tr("试用不可用，未写入。"));
   const origin=await paseo.agents.ref(agent.id).refresh();
   if(signal.aborted||!origin||origin.id!==agent.id||origin.workspaceId!==agent.workspaceId||origin.cwd!==agent.cwd||origin.archivedAt||agent.background)throw Error(tr("原会话不可核实，未写入。"));
   const localScope=!!current.values.proposalPilotHost&&proposalOrigin(current.values.board.tasks,origin)?.place?.serverId===current.values.proposalPilotHost;
   const p=(()=>{try{return makeProposal(current.values.board.tasks,localScope,origin,'claim',input,randomUUID(),new Date());}catch(error){throw error instanceof Error?new Error(localizedDiagnostic(error.message,locale)):error;}})();
   await paseo.agents.ref(agent.id).setMetadata({[proposalKey('claim')]:p});
   return {text:tr("已提交认领申请，尚未认领或开工。请等待用户处理。")};
  },
 });
 const createTool=(locale:ReturnType<typeof resolveLocale>)=>sdk.defineAgentTool({
  name:'handoff_lab_propose_new',
  description:translate("提出新看板任务供人工审核，仅提交建议，不创建、批准或启动任务。",locale),
  input:z.object({title:z.string().trim().min(1).max(120),goal:z.string().trim().min(1).max(1200),acceptance:z.string().trim().min(1).max(800),reason:z.string().trim().min(1).max(500)}).strict(),
  async execute(input,{agent,paseo,signal}){
   const current=await settings.read();
   const locale=resolveLocale(current.status==='ready'?current.values.localePreference??'system':'system');
   const tr=(text:string)=>translate(text,locale);
   if(signal.aborted||current.status!=='ready')throw Error(tr("试用不可用，未写入。"));
   const origin=await paseo.agents.ref(agent.id).refresh();
   if(signal.aborted||!origin||origin.id!==agent.id||origin.workspaceId!==agent.workspaceId||origin.cwd!==agent.cwd||origin.archivedAt||agent.background)throw Error(tr("原会话不可核实，未写入。"));
   const localScope=!!current.values.proposalPilotHost&&proposalOrigin(current.values.board.tasks,origin)?.place?.serverId===current.values.proposalPilotHost;
   const p=(()=>{try{return makeProposal(current.values.board.tasks,localScope,origin,'new',input,randomUUID(),new Date());}catch(error){throw error instanceof Error?new Error(localizedDiagnostic(error.message,locale)):error;}})();
   await paseo.agents.ref(agent.id).setMetadata({[proposalKey('new')]:p});
   return {text:tr("已提交新任务提案，未创建卡片、未批准、未开工。")};
  },
 });
 const toolsByLocale={en:[claimTool('en'),createTool('en')],'zh-CN':[claimTool('zh-CN'),createTool('zh-CN')]};
 const remove=server.addHook('agent.open.before',async ({request})=>{
  const current=await settings.read().catch(()=>undefined);
  if(!current||current.status!=='ready'||!current.values.proposalPilotHost)return;
  const task=proposalOrigin(current.values.board.tasks,{id:request.agentId,...request});
  if(task?.place?.serverId!==current.values.proposalPilotHost||!allowProposalTools(true,current.values.board.tasks,request))return;
  return {...request,tools:[...request.tools,...toolsByLocale[resolveLocale(current.values.localePreference??'system')]]};
 });
 return ()=>{stopTracking();remove();};
}

