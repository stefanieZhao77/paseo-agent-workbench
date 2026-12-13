import {localizedDiagnostic,resolveLocale,sessionStatusLabel,setLanguage,tr,type LocalePreference} from '../shared/i18n';
import {useWorkbenchLanguage} from './language';
import {clampDialog,updateDialog,type DialogEdge,type DialogMode,type DialogRect,type DialogViewport} from '../shared/dialog-geometry';
import {CardDragSurface,FloatingCardMenu,DropLaneArea,ResizeDivider,clampLaneWidth,type BoardDragToken,type DropLane} from './board-dnd';
import {VisibleReply} from './reply-visibility';
import {buildClaim,claimCandidates,releaseClaim,type IdleProof} from '../shared/claims';
import {dispatchReceiptOnPage,readCompletedDispatch,readDispatchReceipt} from '../shared/review-output';
import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {Modal as WindowModal,Pressable,ScrollView,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {Modal} from '@getpaseo/plugin/client/ui';
import {getPaseoClient,useHosts,useSettings,type PluginScreenProps} from '@getpaseo/plugin/client';
import {agentPrompt,approveAndReserve,archiveDeletionBlock,archiveFailedTask,deleteArchivedTask,blankRole,blankTask,changeTaskArchive,columns,deletionBlock,deleteUnstarted,handoffDraft,hasTaskBrief,linkedExecution,receipt,replace,reserveRework,resumeUpstream,revision,settingsPayload,stamp,standaloneSourceAvailable,taskModel,taskEffort,taskStats,upstreamReady,upstreamState,validUpstream,validRole,type Board,type Place,type Role,type Task} from '../shared/team';
import {launchModel,modelGroups,modelOptions,type ModelOption} from '../shared/models';
import {changeCompletionArchive,reviewCompletion,deleteArchivedCompletion,completedRead,keepCompletion,readCompletions,saveCompletions,endKind,isActive,isAssistantReply,markerIsStale,needsUserAction,readEndMarkers,readyForReview,rememberEnd,retainEnds,sessionKey,snapshotEnd,trackedSessions,trackEnded,trackExisting,projectSessions,linkSession,taskOwnsSession,nativeFollowup,flagForReview,type KeptSession,type LiveSession,type TurnEnd} from '../shared/sessions';
import {boardSettings} from '../shared/settings';
import {laneColors,projectAccent,signalColors,tintSurface,type SignalTone} from '../shared/card-colors';
import {encodeAnswers,questionRequests,type AnswerDraft,type QuestionRequest} from '../shared/questions';
import {forgetLocalConversation,readLocalConversation,rememberLocalConversation} from '../shared/local-conversation-cache';
import {appendLiveReply,conversationTurns,mergeConversation,readConversationPreview,readReplyTail,type ConversationPreview,type ConversationCursor,type ConversationSnapshot} from '../shared/conversation-preview';
import {hasReplyReadCursor,replyWasSeen,rememberReplyRead} from '../shared/reply-markers';
import {MessageMarkdown} from './message-markdown';
import {claimable,proposalDraft,proposalsFromAgent,type Proposal} from '../shared/proposals';
import {rolePresetDraft,rolePresets} from '../shared/role-presets';
import {attachmentAccept,maxInputFiles} from '../shared/task-attachments';
import {cacheTaskFiles,canPickTaskFiles,readTaskOptions} from './task-attachments';
import {useRpc} from '@getpaseo/plugin/client';
import {trackingRpc} from '../shared/tracking-rpc';
import {batchReviewAllowed,batchRunPrompt,checkpointRoundEnded,reviewAllowed,trackingSignature,type RunView,type Tracking} from '../shared/run-tracking';
import {TrackingPanel,trackingLabel} from './run-tracking';
import {ScheduleCheckbox,ScheduleTime,TaskSchedulePanel} from './task-schedule';
import {parseLocalMinute} from '../shared/schedule-anchor';
import {consumeSlot,scheduleBinding,scheduleEligible,scheduleHasRuns,scheduleMatches,statusMessage,timeWindow,type TaskSchedule} from '../shared/task-schedule';

function workspaceDirectory(w:unknown){const x=w as {directory?:string;workspaceDirectory?:string}|null;return x?.directory??x?.workspaceDirectory;}
const sameSchedule=(a?:TaskSchedule,b?:TaskSchedule)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const uid=(prefix:string)=>prefix+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
type CardLocation={projectId?:string;projectColor?:string;projectName?:string;workspaceName?:string};
type WarmOverview={checks:Map<string,number>;sessions:LiveSession[];active:Set<string>;locations:Record<string,CardLocation>};
const warmOverviews=new Map<string,WarmOverview>();
const warmReplies=new Map<string,Map<string,ConversationPreview>>();
const overviewTtl=90000;
function repliesFor(scope:string){
 let rows=warmReplies.get(scope);
 if(!rows){rows=new Map();warmReplies.set(scope,rows);while(warmReplies.size>4)warmReplies.delete(warmReplies.keys().next().value!);}
 return rows;
}
export function TeamBoard({theme,navigation,host:proposalHost}:PluginScreenProps){
 const settings=useSettings(boardSettings), hosts=useHosts();
 const language=useWorkbenchLanguage(settings.status==='ready'?settings.values.localePreference:undefined);
 const [languageOpen,setLanguageOpen]=useState(false);
 const boardScope=proposalHost?.id??'default';
 const priorOverview=warmOverviews.get(boardScope);
 const warmHosts=new Set([...(priorOverview?.checks??[])].filter(([,at])=>Date.now()-at<overviewTtl).map(([host])=>host));
 const warmSessions=priorOverview?.sessions.filter(row=>warmHosts.has(row.serverId))??[];
 const [trackingOpen,setTrackingOpen]=useState(false);
 const [trackingViews,setTrackingViews]=useState<Record<string,RunView>>({});
 const readTracking=useRpc(trackingRpc), readTrackingRef=useRef(readTracking);
 readTrackingRef.current=readTracking;
 const hasTracking=settings.status==='ready'&&settings.values.board.tasks.some(t=>t.runTracking&&!t.archivedAt&&t.state!=='done'&&t.state!=='failed');
 useEffect(()=>{
  if(!hasTracking)return;
  let stop=false,flight=false;
  const load=async()=>{if(stop||flight)return;flight=true;try{const r=await readTrackingRef.current({});if(!stop)setTrackingViews(r.views??{});}catch{if(!stop)setTrackingViews({});}finally{flight=false;}};
  void load();
  const timer=setInterval(()=>void load(),15000);
  return ()=>{stop=true;clearInterval(timer);};
 },[hasTracking,settings.status==='ready'?settings.revision:null]);
 function trackingView(t:Task){
  const v=trackingViews[t.id];
  return t.runTracking&&v&&v.signature===trackingSignature(t.runTracking)&&Date.now()-v.checkedAt<75000?v:undefined;
 }
 function canFinishTracked(t:Task){return batchReviewAllowed(t.runTracking,trackingView(t),t.tag)||Boolean(t.runTracking?.mode==='batch'&&(t.tag||t.nativeFollowupAt));}
 function canAcceptWhole(t:Task){return t.runTracking?.mode!=='batch'||reviewAllowed(t.runTracking,trackingView(t),t.tag);}
 function checkpointEnded(t:Task,a:LiveSession|undefined,end:TurnEnd|undefined){
  return !!a&&t.state==='running'&&a.id===t.agentId&&a.serverId===t.place?.serverId&&a.cwd===t.place?.directory&&a.workspaceId===t.place?.workspaceId&&
   a.status==='idle'&&!a.needsInput&&end?.kind==='completed'&&checkpointRoundEnded(t.runTracking,trackingView(t),t.tag,a.lastUserMessageAt,end.seenAt);
 }
 const {width:windowWidth,height:windowHeight}=useWindowDimensions();
 const [boardWidth,setBoardWidth]=useState(0);
 const [laneWidths,setLaneWidths]=useState<Record<string,number>>(()=>{
  try{
   const saved=JSON.parse(globalThis.localStorage?.getItem('handoff-lab:lane-widths:v1')??'{}');
   return Object.fromEntries(Object.entries(saved??{}).filter(([key,n])=>columns.some(c=>c.label===key)&&typeof n==='number'&&Number.isFinite(n)).map(([key,n])=>[key,clampLaneWidth(n as number)]));
  }catch{return {};}
 });
 useEffect(()=>{try{globalThis.localStorage?.setItem('handoff-lab:lane-widths:v1',JSON.stringify(laneWidths));}catch{/* resize remains available in memory */}},[laneWidths]);
 const [screen,setScreen]=useState<'board'|'roles'|'archive'>('board');
 const [proposalRows,setProposalRows]=useState<{proposal:Proposal;title:string}[]>([]);
 const [proposalIncomplete,setProposalIncomplete]=useState(false);
 const proposalRead=useRef(0);
 const [proposalReadIssue,setProposalReadIssue]=useState(false);
 const [proposalDetail,setProposalDetail]=useState('');
 const [popup,setPopup]=useState<{key:string;x:number;y:number;width:number;height:number}>();
 const anchors=useRef<Record<string,View|null>>({});
 const popupRequest=useRef(0);
 const [search,setSearch]=useState('');
 const [presetDeleteConfirm,setPresetDeleteConfirm]=useState('');
 const [upstreamQuery,setUpstreamQuery]=useState('');
 const [upstreamOpen,setUpstreamOpen]=useState(false);
 const [upstreamSections,setUpstreamSections]=useState<Record<string,boolean>>({});
 const [archiveSearch,setArchiveSearch]=useState('');
 const [batchArchive,setBatchArchive]=useState(false);
 const [batchKeys,setBatchKeys]=useState<Record<string,boolean>>({});
 const [archiveFilter,setArchiveFilter]=useState<'all'|'today'|'active'|'done'|'tasks'|'sessions'>('all');
 const [archiveGroups,setArchiveGroups]=useState({tasks:false,sessions:false});
 const [purge,setPurge]=useState<{kind:'task';value:Task}|{kind:'session';value:KeptSession}>();
 const [deleteConfirm,setDeleteConfirm]=useState<Task>();

 const [modelHost,setModelHost]=useState('');
 const [models,setModels]=useState<ModelOption[]>([]);
 const [modelQuery,setModelQuery]=useState('');
 const [modelMessage,setModelMessage]=useState('');
 const [sessions,setSessions]=useState<LiveSession[]>(warmSessions);
 const [locations,setLocations]=useState<Record<string,CardLocation>>(priorOverview?.locations??{});
 const [unread,setUnread]=useState<Record<string,LiveSession>>({});
 const unreadEvents=useRef(new Map<string,{seq?:number;epoch?:string}>());
 const replyOffset=useRef(0),replyFlight=useRef(false);
 const [ends,setEnds]=useState<Record<string,TurnEnd>>({});
 const [kept,setKept]=useState<Record<string,KeptSession>>({});
 const [keptStorageIssue,setKeptStorageIssue]=useState(false);
 const keptRef=useRef<Record<string,KeptSession>>({});
 function putKept(next:Record<string,KeptSession>,strict=false){
  try{saveCompletions(next);}catch(e){
   setKeptStorageIssue(true);
   if(strict)throw e;
  }
  keptRef.current=next;setKept(next);
 }
 useEffect(()=>{const rows=completedRead();keptRef.current=rows;setKept(rows);},[]);
 function supersedeStandalone(key:string,explicit=false){
  let rows=keptRef.current;
  try{rows={...rows,...readCompletions()};}catch{/* report on write */}
  const prev=rows[key];
  if(!prev||(prev.superseded&&!explicit))return;
  putKept({...rows,[key]:{...prev,superseded:true,archivedAt:explicit?undefined:prev.archivedAt}});
 }

 const [signalWarnings,setSignalWarnings]=useState<Record<string,boolean>>({});
 const activeKeys=useRef(new Set(warmSessions.filter(row=>priorOverview?.active.has(sessionKey(row.serverId,row.id))).map(row=>sessionKey(row.serverId,row.id))));
 const recentStarts=useRef(new Map<string,{session:LiveSession;at:number}>());
 const observers=useRef(new Map<string,()=>void>());
 const sessionMeta=useRef(new Map((warmSessions).map(a=>[sessionKey(a.serverId,a.id),a])));
 const [sessionIssues,setSessionIssues]=useState<string[]>([]);
 const [sessionsLoaded,setSessionsLoaded]=useState(false);
 const [retainedActive,setRetainedActive]=useState(new Set<string>());
 const [viewSession,setViewSession]=useState<LiveSession>();
 const [conversation,setConversation]=useState<{key:string;status:'loading'|'ready'|'error';page?:ConversationPreview;paging?:boolean;pageError?:boolean;refreshing?:boolean;refreshError?:boolean;historyReset?:boolean;localOnly?:boolean;visibleAck?:{seq:number;marker?:{seq?:number;epoch?:string};ticket:number}}>();
 const [selectedLive,setSelectedLive]=useState<{key:string;status:string;needsInput:boolean;active:boolean;questions:QuestionRequest[];checkedAt:number;end?:TurnEnd}>();
 const [showHistory,setShowHistory]=useState(false);
 const [foldReplies,setFoldReplies]=useState(false);
 const [openTurns,setOpenTurns]=useState<Record<string,boolean>>({});
 const conversationTicket=useRef(0);
 const conversationCache=useRef(repliesFor(boardScope));
 const cacheReset=useRef(0);
 const shownReceipt=useRef<{key:string;tag:string;checkedAt:number}>();
 const conversationFlight=useRef<{key:string;ticket:number}|null>(null);
 const conversationSignal=useRef<{key:string;refresh:()=>void}|null>(null);
 const [sessionTitleExpanded,setSessionTitleExpanded]=useState(false);
 const [followup,setFollowup]=useState('');
 const [answerBox,setAnswerBox]=useState<{session:LiveSession;requests:QuestionRequest[]}>();
 const [answerDraft,setAnswerDraft]=useState<{key:string;values:AnswerDraft}>();
 const [answerStatus,setAnswerStatus]=useState('');
 const repliedRequests=useRef(new Set<string>());
 const [refreshSeq,setRefreshSeq]=useState(0);
 const monitorSessions=screen!=='roles';
 const onlineKey=JSON.stringify(hosts.filter(h=>h.status==='online').map(h=>h.serverId).sort());
 const enabledProposalHost=settings.status==='ready'&&settings.values.proposalPilotHost===proposalHost?.id?proposalHost?.id:undefined;
 useEffect(()=>{
  const ticket=++proposalRead.current;
  setProposalRows([]);setProposalReadIssue(false);setProposalIncomplete(false);
  if(screen!=='board'||!enabledProposalHost||!hosts.some(h=>h.serverId===enabledProposalHost&&h.status==='online'))return;
  // Defer to the task-render snapshot; mock and real renderers share this ordering.
  let reading=false;
  const refresh=()=>{if(reading||proposalRead.current!==ticket)return;reading=true;
   void Promise.resolve().then(()=>loadProposals(ticket)).then(()=>{if(proposalRead.current===ticket)setProposalReadIssue(false);})
    .catch(()=>{if(proposalRead.current===ticket)setProposalReadIssue(true);}).finally(()=>{reading=false;});};
  refresh();const timer=setInterval(refresh,30000);
  return ()=>{clearInterval(timer);if(proposalRead.current===ticket)proposalRead.current++;};
 },[screen,enabledProposalHost,onlineKey,refreshSeq,settings.status,settings.status==='ready'?settings.revision:null]);

 useEffect(()=>{
  if(!monitorSessions)return;
  let cancelled=false,inflight=false;
  const ids=JSON.parse(onlineKey) as string[];
  // Without a continuous observation there may have been a newer, unseen turn.
  setEnds(prev=>Object.fromEntries(Object.entries(prev).filter(([,end])=>ids.includes(end.session.serverId))));
  const refresh=async()=>{
   if(inflight)return;inflight=true;
   const batch=new Map<string,LiveSession>(),active=new Set<string>(),starts=new Map<string,number>(),archived=new Set<string>(),issues:string[]=[];
   const display:Record<string,CardLocation>={};
   const markers=readEndMarkers(Date.now()),restored:Record<string,TurnEnd>={},invalidated=new Set<string>();
   const incomplete=new Set<string>(),retained=new Set<string>();
   await Promise.all(ids.map(async serverId=>{
    if(cancelled)return;
    try{
     let cursor:string|undefined;
     const api=getPaseoClient(serverId);
     const workspaceProjects=new Map<string,string>();
     const projectNames=new Map<string,string>();
     const projectColors=new Map<string,string>();
     try{
      const projects=await api.projects.list();
      for(const p of projects.projects){
       const name=p.projectCustomName?.trim()||p.projectDisplayName;
       if(name)projectNames.set(p.projectId,name);
       if(p.projectIconColor)projectColors.set(p.projectId,p.projectIconColor);
      }
     }catch{/* workspace metadata provides the first choice */}
     try{
      let next:string|undefined;
      for(let wPage=0;wPage<6;wPage++){
       if(cancelled)break;
       const wp=await api.workspaces.list({page:{limit:50,cursor:next}});
       for(const w of wp.entries){
        if(w.projectId)workspaceProjects.set(w.id,w.projectId);
        display[sessionKey(serverId,w.id)]={workspaceName:w.title?.trim()||w.name||undefined,projectId:w.projectId||undefined,
         projectColor:w.projectId?projectColors.get(w.projectId):undefined,
         projectName:w.projectCustomName?.trim()||w.projectDisplayName||(w.projectId?projectNames.get(w.projectId):undefined)};
       }
       next=wp.pageInfo.nextCursor??undefined;
       if(!next)break;
      }
      if(next)issues.push(serverId);
     }catch{issues.push(serverId);}
     for(let i=0;i<6;i++){
      if(cancelled)break;
      const page=await api.agents.list({page:{limit:50,cursor}});
      for(const {agent:a} of page.entries){
       const key=sessionKey(serverId,a.id);
       if(a.archivedAt){archived.add(key);if(markers[key])rememberEnd(key);continue;}
       if(isActive(a)){
        active.add(key);
        if(a.activeTurn?.startedAt)starts.set(key,new Date(a.activeTurn.startedAt).getTime());
       }
       const session={serverId,id:a.id,title:a.title||tr("未命名会话"),status:String(a.status),workspaceId:a.workspaceId??'',projectId:a.workspaceId?workspaceProjects.get(a.workspaceId):undefined,...(a.workspaceId?display[sessionKey(serverId,a.workspaceId)]:undefined),cwd:a.cwd??'',needsInput:needsUserAction(a),lastUserMessageAt:a.lastUserMessageAt,activeTurnStartedAt:a.activeTurn?.startedAt};
       batch.set(key,session);
       const marker=markers[key],native=snapshotEnd(a);
       const old=marker&&markerIsStale(a,marker);
       if(old){rememberEnd(key);invalidated.add(key);}
       const latest=marker&&!old&&(!native||marker.seenAt>=native.seenAt)?marker:native;
       if(latest&&!active.has(key))restored[key]={session,...latest};
      }
      cursor=page.pageInfo.nextCursor??undefined;
      if(!cursor)break;
     }
     if(cursor){issues.push(serverId);incomplete.add(serverId);}
    }catch{issues.push(serverId);incomplete.add(serverId);}
   }));
   if(!cancelled){
    // A partial scan is not evidence that an earlier verified active session disappeared.
    const last=warmOverviews.get(boardScope);
    if(last){
     for(const row of last.sessions){
      const key=sessionKey(row.serverId,row.id);
      if((!ids.includes(row.serverId)||incomplete.has(row.serverId))&&Date.now()-(last.checks.get(row.serverId)??0)<overviewTtl&&last.active.has(key)&&!batch.has(key)&&!archived.has(key)){
       retained.add(key);
       batch.set(key,row);active.add(key);
       const where=sessionKey(row.serverId,row.workspaceId);
       if(last.locations[where]&&!display[where])display[where]=last.locations[where];
      }
     }
    }
    // A slow overview response can predate a send receipt or a live turn event.
    for(const [key,start] of recentStarts.current){
     const row=batch.get(key),suppliedEnd=restored[key];
     if(Date.now()-start.at>30000||archived.has(key)||!ids.includes(start.session.serverId)||
       (row&&(row.workspaceId!==start.session.workspaceId||row.cwd!==start.session.cwd))||
       (suppliedEnd&&suppliedEnd.seenAt>=start.at)){recentStarts.current.delete(key);continue;}
     if(active.has(key)){recentStarts.current.delete(key);delete restored[key];continue;}
     if(!active.has(key)){
      batch.set(key,{...(row??start.session),status:'running',activeTurnStartedAt:start.at});
      active.add(key);starts.set(key,start.at);
     }
     delete restored[key];
    }
    const previousActive=activeKeys.current,previousSessions=sessionMeta.current;
    setEnds(prev=>retainEnds({...restored,...Object.fromEntries(Object.entries(prev).filter(([k,e])=>!archived.has(k)&&!invalidated.has(k)&&(!restored[k]||restored[k].seenAt<=e.seenAt)&&
      !(active.has(k)&&(previousSessions.has(k)&&!previousActive.has(k)||(starts.get(k)??0)>e.seenAt))))},Date.now()));
    const rows=[...batch.values()];
    const refreshedAt=Date.now();
    // Only successfully observed rows can extend the warm snapshot lifetime.
    if(ids.length||last){
     const checkedHosts=new Set([...ids,...rows.map(row=>row.serverId)]);
     const checks=new Map([...checkedHosts].flatMap(id=>{
      const at=!ids.includes(id)||incomplete.has(id)?last?.checks.get(id):refreshedAt;
      return at===undefined||refreshedAt-at>=overviewTtl?[]:[[id,at] as const];
     }));
     warmOverviews.set(boardScope,{checks,sessions:rows,active:new Set(active),locations:display});
     while(warmOverviews.size>4)warmOverviews.delete(warmOverviews.keys().next().value!);
    }
    sessionMeta.current=batch;activeKeys.current=active;setRetainedActive(retained);setSessions(rows);setLocations(display);setSessionIssues([...new Set(issues)]);setSessionsLoaded(true);
   }
   inflight=false;
  };
  void refresh();
  const timer=setInterval(()=>{void refresh()},30000);
  return ()=>{cancelled=true;clearInterval(timer);};
 },[monitorSessions,onlineKey,refreshSeq,boardScope]);
 // Reuse the verified page fetched by the unread check in the details panel.
 useEffect(()=>{
  if(!monitorSessions||settings.status!=='ready')return;
  let canceled=false;
  async function catchUp(){
   if(canceled||replyFlight.current||settings.status!=='ready')return;
   const seen=new Set<string>(),candidates:LiveSession[]=[];
   for(const t of settings.values.board.tasks){
    const a=taskSession(t);
    if(!a||!hosts.some(h=>h.serverId===a.serverId&&h.status==='online'))continue;
    const key=sessionKey(a.serverId,a.id);
    if(seen.has(key))continue;
    seen.add(key);candidates.push(a);
   }
   if(!candidates.length)return;
   const offset=replyOffset.current%candidates.length;
   replyOffset.current+=4;replyFlight.current=true;
   try{
    await Promise.all([...candidates.slice(offset),...candidates.slice(0,offset)].slice(0,4).map(async a=>{
     const key=sessionKey(a.serverId,a.id),before=unreadEvents.current.get(key);
     try{
      const cachedKey=conversationKey(a),cached=conversationCache.current.get(cachedKey),generation=cacheReset.current;
      const reply=await readReplyTail({agentId:a.id,workspaceId:a.workspaceId,cwd:a.cwd},getPaseoClient(a.serverId).agents.ref(a.id).timeline,page=>{
       if(!canceled&&generation===cacheReset.current&&conversationCache.current.get(cachedKey)===cached&&page.messages.length){
        cacheConversation(cachedKey,mergeConversation(cached,page,false));
       }
      });
      if(canceled||!reply||unreadEvents.current.get(key)!==before||
       (before?.seq!==undefined&&before.epoch===reply.epoch&&before.seq>=reply.seq)||
       replyWasSeen(conversationKey(a),reply)||(!hasReplyReadCursor(conversationKey(a))&&Date.now()-reply.at>86400000))return;
      unreadEvents.current.set(key,reply);
      setUnread(prev=>({...prev,[key]:a}));
     }catch{/* unsupported or offline: do not guess unread */}
    }));
   }finally{replyFlight.current=false;}
  }
  const timer=setInterval(()=>{void catchUp()},15000);
  return ()=>{canceled=true;clearInterval(timer);};
 },[monitorSessions,onlineKey,refreshSeq,settings.status,settings.status==='ready'?settings.revision:null]);
 // Live subscription remains immediate; catch-up above covers missed events.

 function noteStart(a:LiveSession,at=Date.now()){
  const key=sessionKey(a.serverId,a.id);
  const running={...a,status:'running',activeTurnStartedAt:at};
  recentStarts.current.set(key,{session:running,at});
  activeKeys.current.add(key);sessionMeta.current.set(key,running);
  const warm=warmOverviews.get(boardScope);
  if(warm){
   warm.active.add(key);warm.checks.set(a.serverId,at);
   warm.sessions=[...warm.sessions.filter(row=>sessionKey(row.serverId,row.id)!==key),running];
  }
  setRetainedActive(prev=>{if(!prev.has(key))return prev;const next=new Set(prev);next.delete(key);return next;});
  rememberEnd(key);removeEnd(key);
  setSessions(prev=>[...prev.filter(x=>sessionKey(x.serverId,x.id)!==key),running]);
  const ckey=conversationKey(a);
  setSelectedLive(prev=>prev?.key===ckey?{...prev,active:true,status:'running',end:undefined,checkedAt:at}:prev);
 }
 function removeEnd(key:string){setEnds(prev=>{if(!prev[key])return prev;const next={...prev};delete next[key];return next;});}
 const trackedKeys=settings.status==='ready'?trackedSessions(settings.values.board.tasks):new Set<string>();
 // Archived cards retain their original bindings for history, but do not own visibility on the active board.
 const visibleTaskKeys=settings.status==='ready'?trackedSessions(settings.values.board.tasks.filter(t=>!t.archivedAt)):new Set<string>();
 const trackedRef=useRef(trackedKeys);trackedRef.current=trackedKeys;
 useEffect(()=>{
  if(!monitorSessions||settings.status!=='ready')return;
  const before=keptRef.current;
  let next=before;
  try{next={...before,...readCompletions()};}catch{/* no destructive reset */}
  for(const [key,e] of Object.entries(ends)){
   if(!visibleTaskKeys.has(key)&&!activeKeys.current.has(key))next=keepCompletion(next,e);
  }
  for(const [key,e] of Object.entries(next)){
   const native=sessionMeta.current.get(key);
   if(!e.superseded&&native&&native.workspaceId===e.session.workspaceId&&native.cwd===e.session.cwd&&
     (activeKeys.current.has(key)||markerIsStale(native,e)))next={...next,[key]:{...e,superseded:true}};
  }
  if(JSON.stringify(next)!==JSON.stringify(before))putKept(next);
 },[monitorSessions,ends,sessions,settings.status,settings.status==='ready'?settings.revision:null]);

 const runningTaskKeys=new Set(settings.status==='ready'?settings.values.board.tasks.flatMap(t=>
  t.state==='running'&&!t.archivedAt&&t.place&&t.agentId?[sessionKey(t.place.serverId,t.agentId)]:[]):[]);
 const priority=(s:LiveSession)=>{
  const key=sessionKey(s.serverId,s.id);
  return runningTaskKeys.has(key)?0:unread[key]||activeKeys.current.has(key)?1:visibleTaskKeys.has(key)?2:ends[key]?3:4;
 };
 const wanted=sessions.filter(s=>hosts.some(h=>h.serverId===s.serverId&&h.status==='online')&&priority(s)<4)
  .sort((a,b)=>priority(a)-priority(b)).slice(0,40).map(s=>sessionKey(s.serverId,s.id)).sort();
 const wantedKey=JSON.stringify(wanted);
 useEffect(()=>{
  const next=new Set<string>(monitorSessions?JSON.parse(wantedKey):[]);
  for(const [key,stop] of observers.current)if(!next.has(key)){stop();observers.current.delete(key);}
  for(const key of next){
   if(observers.current.has(key))continue;
   const [serverId,id]=JSON.parse(key) as [string,string];
   let watching=true;
   const issue=(value:boolean)=>{if(watching)setSignalWarnings(prev=>prev[key]===value?prev:{...prev,[key]:value});};
   try{
    const stop=getPaseoClient(serverId).agents.ref(id).timeline.subscribe(envelope=>{
     const {event}=envelope;
     if(!watching)return;
     const type=(event as {type:string}).type;
     if(conversationSignal.current?.key===key&&['turn_completed','turn_failed','turn_canceled','permission_requested','permission_resolved','subscription_restored','replacement'].includes(type))conversationSignal.current.refresh();
     if(event.type==='error'){issue(true);return;}
     if(event.type==='subscription_restored'){issue(false);if(trackedRef.current.has(key))setRefreshSeq(x=>x+1);return;}
     if(type==='turn_started'){
      const a=sessionMeta.current.get(key);
      if(a&&envelope.agentId===id){noteStart(a);supersedeStandalone(key);}
      if(trackedRef.current.has(key))setRefreshSeq(x=>x+1);
      return;
     }
     if(event.type==='replacement'){
      cacheReset.current++;
      forgetLocalConversation(proposalHost?.id,serverId,id);
      for(const cachedKey of conversationCache.current.keys()){
       const [cachedHost,cachedAgent]=JSON.parse(cachedKey) as [string,string];
       if(cachedHost===serverId&&cachedAgent===id)conversationCache.current.delete(cachedKey);
      }
      if(conversationSignal.current?.key===key){
       conversationTicket.current++;shownReceipt.current=undefined;conversationFlight.current=null;
       setConversation(v=>v?.key&&JSON.parse(v.key).slice(0,2).join('\u0000')===[serverId,id].join('\u0000')?undefined:v);
      }
      return;
     }
     const session=sessionMeta.current.get(key),kind=endKind(event);
     if(session&&kind){
      const now=Date.now();
      recentStarts.current.delete(key);activeKeys.current.delete(key);warmOverviews.get(boardScope)?.active.delete(key);
      rememberEnd(key,{kind,seenAt:now});
      setEnds(prev=>retainEnds({...prev,[key]:{session,kind,seenAt:now}},now));
      if(trackedRef.current.has(key))setRefreshSeq(x=>x+1);
      return;
     }
     if(session&&isAssistantReply(event)){
      const outer=envelope as {seq?:unknown;epoch?:unknown;cursor?:{seq?:unknown;epoch?:unknown}};
      const inner=event as {seq?:unknown;seqStart?:unknown;seqEnd?:unknown;epoch?:unknown};
      const seq=[outer.seq,outer.cursor?.seq,inner.seq,inner.seqEnd,inner.seqStart].find(v=>typeof v==='number'&&Number.isSafeInteger(v));
      const epoch=[outer.epoch,outer.cursor?.epoch,inner.epoch].find(v=>typeof v==='string');
      const previous=unreadEvents.current.get(key);
      if(typeof seq==='number'&&typeof epoch==='string'&&(replyWasSeen(conversationKey(session),{seq,epoch})||(previous?.epoch===epoch&&previous.seq!==undefined&&previous.seq>=seq)))return;
      unreadEvents.current.set(key,{seq:seq as number|undefined,epoch:epoch as string|undefined});
      setUnread(prev=>({...prev,[key]:session}));
      const item=(event as {item?:{type?:string;text?:string;messageId?:string}}).item;
      if(envelope.agentId===id&&typeof seq==='number'&&typeof epoch==='string'&&item?.messageId&&typeof item.text==='string'){
       const cachedKey=conversationKey(session),next=appendLiveReply(conversationCache.current.get(cachedKey),{epoch,seq,text:item.text});
       if(next){
        cacheConversation(cachedKey,next);
        const target=conversationSignal.current;
        if(target?.key===key){
         const marker=unreadEvents.current.get(key),ticket=conversationTicket.current;
         setConversation(v=>v?.key&&v.key!==cachedKey?v:{key:cachedKey,status:'ready',page:next,visibleAck:!session.needsInput?{seq,marker,ticket}:undefined});
        }
       }else if(conversationSignal.current?.key===key)conversationSignal.current.refresh();
      }else if(conversationSignal.current?.key===key)conversationSignal.current.refresh();
     }
    });
    observers.current.set(key,()=>{watching=false;stop();});
   }catch{issue(true);}
  }
 },[monitorSessions,wantedKey,refreshSeq]);
 useEffect(()=>()=>{for(const stop of observers.current.values())stop();observers.current.clear();},[]);
 function markReplyRead(s:LiveSession){
  unreadEvents.current.delete(sessionKey(s.serverId,s.id));
  setUnread(prev=>{const key=sessionKey(s.serverId,s.id);if(!prev[key])return prev;const next={...prev};delete next[key];return next;});
 }
 const [selected,setSelected]=useState('');
 const [taskDetailsOpen,setTaskDetailsOpen]=useState(false);
 const [taskActionsOpen,setTaskActionsOpen]=useState(true);
 const [sessionActionsOpen,setSessionActionsOpen]=useState(true);
 const [draft,setDraft]=useState<Task>();
 const [draftScheduleTime,setDraftScheduleTime]=useState<string|undefined>();
 const [cardMenu,setCardMenu]=useState('');
 const cardMenuTrigger=useRef<unknown>(null);
 const drag=useRef<BoardDragToken|null>(null);
 const [handoffPreview,setHandoffPreview]=useState<string>();
 const [roleDraft,setRoleDraft]=useState<Role>();
 const [roleDeleteConfirm,setRoleDeleteConfirm]=useState<Role>();
 const [host,setHost]=useState('');
 const [places,setPlaces]=useState<Place[]>([]);
 const [evidence,setEvidence]=useState('');
 const [runStatus,setRunStatus]=useState('');
 const [confirmManualReview,setConfirmManualReview]=useState('');
 const [confirmFailedArchive,setConfirmFailedArchive]=useState('');
 const [reworkDraft,setReworkDraft]=useState<string>();
 const [detailFull,setDetailFull]=useState(false);
 type ParkedDetail={taskId?:string;session?:LiveSession;title:string;full:boolean;history:boolean;folded:boolean;turns:Record<string,boolean>;actions:boolean;details:boolean;tracking:boolean;evidence:string;reply?:string;geometry?:DialogRect};
 const [parked,setParked]=useState<Record<string,ParkedDetail>>({});
 const [dialogRects,setDialogRects]=useState<Record<string,DialogRect>>({});
 const dialogGesture=useRef<{title:string;mode:DialogMode;id:number;x:number;y:number;rect:DialogRect;viewport:DialogViewport}|null>(null);
 const [results,setResults]=useState<Record<string,{tag:string;agentId:string}>>({});
 const [busy,setBusy]=useState(false);
 const [notice,writeNotice]=useState('');
 const [criticalNotice,setCriticalNotice]=useState(false);
 function setNotice(message:string,critical=false){writeNotice(message);setCriticalNotice(critical);}
 useEffect(()=>{
  if(![
   tr("回复已发送，任务回到执行中。"),tr("会话已启动，回执已保存。"),tr("定时已保存。"),tr("定时已取消。"),
   tr("任务已保存，将按设定时间启动。"),tr("已保存到待安排。"),tr("已标记完成，Paseo 原会话未改动。"),
   tr("会话已归档；Paseo 原会话未改动。"),tr("会话已恢复到看板；未发送消息。"),tr("已归档。可在「统计与归档」找到这张卡。"),
   tr("已恢复到看板的「已完成」。没有发送消息或启动会话。"),tr("角色已保存。旧任务保留原角色快照。"),tr("任务卡已删除。"),
   tr("运行跟踪设置已保存。没有改动任何调度。")
  ].includes(notice))return;
  const timer=setTimeout(()=>writeNotice(current=>current===notice?'':current),4500);
  return ()=>clearTimeout(timer);
 },[notice]);
 const receiptChecks=useRef(new Set<string>());
 const [checking,setChecking]=useState<Record<string,boolean>>({});
 const [checkNotes,setCheckNotes]=useState<Record<string,string>>({});
 type BackgroundReply={session:LiveSession;taskId?:string;batch?:boolean;text:string;state:'pending'|'failed'|'uncertain';detail?:string;hidden?:boolean};
 const backgroundRef=useRef<Record<string,BackgroundReply>>({});
 const [backgroundReplies,setBackgroundReplies]=useState<Record<string,BackgroundReply>>({});
 const latestSettings=useRef(settings);
 latestSettings.current=settings;
 const currentReplyTarget=useRef<{taskId:string;session?:LiveSession}>({taskId:'',session:undefined});
 currentReplyTarget.current={taskId:selected,session:viewSession};
 const lock=useRef(false);
 const attemptedReceipts=useRef(new Set<string>());
 const attemptedReviews=useRef(new Map<string,string>());
 const missedReviewCursor=useRef(0);
 const claimFlight=useRef(false);
 const claimOffset=useRef(0);
 const [claimReleased,setClaimReleased]=useState('');
 useEffect(()=>{
  if(screen!=='board'||busy||draft||settings.status!=='ready')return;
  let canceled=false;
  const tick=async()=>{
   if(canceled||lock.current||claimFlight.current)return;
   const sourceBoard=settings.values.board;
   const choices=claimCandidates(sourceBoard.tasks).filter(x=>hosts.some(h=>h.serverId===x.source.place!.serverId&&h.status==='online'));
   if(!choices.length)return;
   const start=claimOffset.current%choices.length;
   claimOffset.current=(start+4)%choices.length;
   claimFlight.current=true;
   try{
    for(const {task,source} of [...choices.slice(start),...choices.slice(0,start)].slice(0,4)){
     if(canceled||lock.current)break;
     const p=source.place!;
     try{
      const raw=await getPaseoClient(p.serverId).agents.ref(source.agentId!).refresh();
      const proof=raw&&('agent' in raw?raw.agent:raw) as IdleProof|null;
      const claimed=proof&&buildClaim(sourceBoard.tasks,task,source,proof);
      if(!claimed)continue;
      if(canceled||lock.current)break;
      // The same host-scoped settings store and exact revision used by normal edits.
      // No task context is sent to any agent, and no launch routine is called.
      await settings.save(settingsPayload({...settings.values,board:{...sourceBoard,tasks:replace(sourceBoard.tasks,claimed)}}),settings.revision);
      break;
     }catch{/* host no longer reachable or revision changed; do not guess availability */}
    }
   }finally{claimFlight.current=false;}
  };
  void Promise.resolve().then(tick);
  const timer=setInterval(()=>{void tick();},30000);
  return ()=>{canceled=true;clearInterval(timer);};
 },[screen,busy,Boolean(draft),onlineKey,settings.status,settings.status==='ready'?settings.revision:null]);

 useEffect(()=>{
  if(busy||lock.current||settings.status!=='ready')return;
  const shown=settings.values.board.tasks.find(t=>{const r=results[t.id];return t.state==='starting'&&r&&r.tag===t.tag&&!attemptedReceipts.current.has(r.tag);});
  if(!shown)return;
  const r=results[shown.id];
  attemptedReceipts.current.add(r.tag);
  void act(async()=>{
   try{
    await save({...settings.values.board,tasks:replace(settings.values.board.tasks,receipt(shown,r.tag,r.agentId))});
    setResults(prev=>{const next={...prev};delete next[shown.id];return next;});
    setNotice(shown.rework?tr("回复已发送，任务回到执行中。"):tr("会话已启动，回执已保存。"));
   }catch{
    setNotice(shown.rework?tr("回复已发送，但未确认保存回执。请到原对话核对，不要重发。"):tr("会话已创建，但未确认保存回执。请先刷新看板；不要重复启动。"));
   }
  });
 },[busy,settings.status,settings.status==='ready'?settings.revision:null,results]);
 useEffect(()=>{
  if(screen!=='board'||busy||lock.current||settings.status!=='ready')return;
  const board=settings.values.board, ready:Task[]=[], resumed:Task[]=[];
  for(const t of board.tasks){
   if(!t.place||!t.agentId||!hosts.some(h=>h.serverId===t.place!.serverId&&h.status==='online'))continue;
   const key=sessionKey(t.place.serverId,t.agentId),session=sessionMeta.current.get(key),end=ends[key];
   if(activeKeys.current.has(key)){
    const next=nativeFollowup(t,session,board.tasks);
    if(next)resumed.push(next);
    continue;
   }
   if(!end||!(checkpointEnded(t,session,end)||canFinishTracked(t)&&readyForReview(t,session,end)))continue;
   const attempt=JSON.stringify([t.tag,end.seenAt,settings.revision]);
   if(attemptedReviews.current.get(t.id)===attempt)continue;
   attemptedReviews.current.set(t.id,attempt);
   ready.push(flagForReview(t,end.seenAt));
  }
  if(!ready.length&&!resumed.length)return;
  const candidates=new Map([...ready,...resumed].map(t=>[t.id,t]));
  void act(async()=>{
   await save({...board,tasks:board.tasks.map(t=>candidates.get(t.id)??t)});
   if(resumed.length)setNotice(resumed.length===1?tr("「")+resumed[0].title+tr("」已在原会话继续，回到执行中。"):resumed.length+tr(" 张任务已在原会话继续，回到执行中。"));
   else setNotice(ready.length===1?tr("「")+ready[0].title+tr("」已移到待我验收。"):ready.length+tr(" 张任务已移到待我验收。"));
  });
 },[screen,busy,sessions,ends,onlineKey,trackingViews,settings.status,settings.status==='ready'?settings.revision:null]);
 // Bounded direct reconciliation: the overview can omit a session, and live completion
 // events/unread attention can be lost before the board opens.
 const reviewPoll=useRef(false);
 useEffect(()=>{
  if(screen!=='board'||busy||settings.status!=='ready')return;
  let canceled=false;
  const check=async()=>{
   if(canceled||lock.current||reviewPoll.current)return;
   const board=settings.values.board;
   const candidates=board.tasks.filter(t=>t.state==='running'&&(t.tag||t.nativeFollowupAt)&&t.agentId&&t.place&&hosts.some(h=>h.serverId===t.place!.serverId&&h.status==='online'));
   if(!candidates.length)return;
   reviewPoll.current=true;
   try{
    const offset=missedReviewCursor.current%candidates.length;
    missedReviewCursor.current+=4;
    const slice=[...candidates.slice(offset),...candidates.slice(0,offset)].slice(0,4);
    const verified=await Promise.all(slice.map(async t=>{try{return await verifyMissedCompletion(t)?t:null;}catch{return null;}}));
    const ready=verified.filter((t):t is Task=>Boolean(t));
    if(canceled||lock.current||!ready.length)return;
    const ids=new Set(ready.map(t=>t.id));
    await act(async()=>{await save({...board,tasks:board.tasks.map(t=>ids.has(t.id)?flagForReview(t):t)});setNotice(tr("已核实 ")+ready.length+tr(" 张任务的对话结束，移到待我验收。"));});
   }finally{reviewPoll.current=false;}
  };
  void check();
  const timer=setInterval(()=>{void check()},30000);
  return ()=>{canceled=true;clearInterval(timer);};
 },[screen,busy,onlineKey,trackingViews,settings.status,settings.status==='ready'?settings.revision:null]);

 const {foreground:fg,border,foregroundMuted:muted,surface0,surface1,surface2}=theme.colors;
 const laneTint=(label:string)=>[laneColors.backlog,laneColors.pending,laneColors.running,laneColors.review,laneColors.done][columns.findIndex(c=>c.label===label)]??laneColors.backlog;
 const lane={backgroundColor:surface1,borderRadius:12,padding:12,gap:9};
 const cardTitleInset={paddingRight:30,minWidth:0};
 const box={position:'relative' as const,backgroundColor:surface0,borderColor:border,borderWidth:1,borderRadius:12,padding:12,gap:8,minWidth:0,maxWidth:'100%' as const};
 const row={flexDirection:'row' as const,flexWrap:'wrap' as const,gap:8,alignItems:'center' as const};
 const headingRow={...row,flexWrap:'nowrap' as const,justifyContent:'space-between' as const};
 const accent='#4771d0';
 const hoverSurface=tintSurface(surface1,accent,0.09);
 const buttonSurface={width:40,height:40,flexShrink:0,borderRadius:9,borderWidth:1,alignItems:'center' as const,justifyContent:'center' as const};
 const rightEdge={width:40,height:40,flexShrink:0,alignItems:'center' as const,justifyContent:'center' as const};
 const focusBorder=tintSurface(border,accent,0.45);
 function Chevron({expanded}:{expanded:boolean}){
  return <View pointerEvents="none" testID="workbench-chevron" style={rightEdge}>
   {typeof document!=='undefined'?<svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={fg} strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round"><path d={expanded?'M6 15l6-6 6 6':'M6 9l6 6 6-6'}/></svg>:
    <View style={{width:10,height:10,borderRightColor:fg,borderBottomColor:fg,borderRightWidth:2,borderBottomWidth:2,transform:[{translateY:expanded?2:-2},{rotate:expanded?'225deg':'45deg'}]}}/>}
  </View>;
 }
 function foldEdge(expanded:boolean){return Chevron({expanded});}
 const live=(id:string)=>hosts.some(h=>h.serverId===id&&h.status==='online');
 const hostLabel=(id:string)=>hosts.find(h=>h.serverId===id)?.label??id;
 const locationText=(serverId:string,workspaceId:string,fallback?:string)=>{
  const meta=locations[sessionKey(serverId,workspaceId)];
  return [...new Set([hostLabel(serverId),meta?.projectName,meta?.workspaceName||fallback].filter(Boolean))].join(' · ');
 };
 const cardLocation=(serverId:string,workspaceId:string,fallback?:string,projectId?:string)=>{
  const loc=locations[sessionKey(serverId,workspaceId)];
  const color=projectAccent(serverId,loc?.projectId||projectId,loc?.projectColor);
  const project=loc?.projectName??loc?.workspaceName??fallback;
  const workspace=loc?.workspaceName??fallback;
  return <View style={{gap:3,minWidth:0}}>
   <View style={{...row,gap:7,paddingHorizontal:7,paddingVertical:4,borderRadius:6,
    backgroundColor:color?tintSurface(surface1,color,0.21):surface1,alignSelf:'flex-start',maxWidth:'100%'}}>
    {color?<View testID="project-color" style={{width:7,height:7,borderRadius:4,backgroundColor:color}}/>:null}
    <View style={{flexShrink:1,minWidth:0}}>{txt(project??hostLabel(serverId),'600',12)}</View>
   </View>
   {project?txt([hostLabel(serverId),workspace&&workspace!==project?workspace:undefined].filter(Boolean).join(' · '),'400',11,true):null}
  </View>;
 };
 const txt=(s:string,weight:'400'|'600'|'700'='400',size=14,secondary=false)=><Text selectable style={{color:secondary?muted:fg,fontWeight:weight,fontSize:size,lineHeight:size+6}}>{s}</Text>;
 const detailPalette={conversation:laneColors.running,brief:laneColors.backlog,context:laneColors.review,actions:laneColors.pending} as const;
 function detailPanel(kind:keyof typeof detailPalette,label:string,children:ReactNode,extra={},headerAction?:ReactNode){
  const accent=detailPalette[kind];
  return <View testID={'detail-panel:'+kind} accessibilityLabel={label} style={{...box,
    backgroundColor:tintSurface(surface1,accent,0.10),borderLeftColor:accent,borderLeftWidth:3,
    borderRadius:12,padding:windowWidth>=650?16:12,gap:12,...extra}}>
   <View style={{...headingRow,minHeight:40,alignItems:'center'}}>
    <Text accessibilityRole="header" style={{color:fg,fontSize:16,lineHeight:23,fontWeight:'700'}}>{label}</Text>
    {headerAction}
   </View>
   {children}
  </View>;
 }

 function icon(label:string,glyph:string,press:()=>void,expanded?:boolean,disabled=false){
  const fold=expanded!==undefined;
  const path=glyph==='↻'?'M20 7v5h-5 M20 12a8 8 0 1 0-2.2 5.5':glyph==='⛶'?'M9 4H4v5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5':'M6 6l12 12 M18 6L6 18';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded,disabled}} disabled={disabled} onPress={press}
   style={({hovered,pressed}:any)=>({...buttonSurface,borderColor:hovered?focusBorder:border,backgroundColor:hovered||pressed?hoverSurface:surface2,opacity:disabled?0.45:1})}>
   {fold?foldEdge(expanded):typeof document!=='undefined'?<svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={fg}
    strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>:
    <Text style={{color:fg,fontSize:23,lineHeight:27,fontWeight:'700',textAlign:'center',includeFontPadding:false}}>{glyph}</Text>}
  </Pressable>;
 }
 function foldHeader(label:string,title:ReactNode,expanded:boolean,toggle:()=>void,options:{accent?:string;chrome?:boolean;disabled?:boolean;inset?:number}={}){
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded,disabled:options.disabled}} disabled={options.disabled} onPress={toggle}
   style={({hovered}:any)=>({...headingRow,minHeight:40,paddingLeft:options.inset??(options.chrome?12:0),paddingRight:options.inset??(options.chrome?5:0),borderRadius:9,
    backgroundColor:hovered?hoverSurface:options.accent?tintSurface(surface1,options.accent,0.15):'transparent',
    borderWidth:options.chrome?1:0,borderColor:options.chrome?border:'transparent'})}>
   <View style={{flex:1,minWidth:0}}>{title}</View>{foldEdge(expanded)}
  </Pressable>;
 }
 function sectionHead(title:string,count:number,expanded:boolean,toggle:()=>void,accent:string,inset?:number){
  return foldHeader(title+tr("（")+count+tr(" 项）"),<View style={{...row,gap:8}}><View style={{width:7,height:7,borderRadius:4,backgroundColor:accent}}/>{txt(title,'700',14)}{pill(String(count))}</View>,expanded,toggle,{accent,chrome:true,inset});
 }
 function actionPanel(label:string,open:boolean,toggle:()=>void,children:ReactNode){
  return <View testID="detail-panel:actions" accessibilityLabel={label} style={{...box,padding:windowWidth>=650?16:12,backgroundColor:tintSurface(surface1,laneColors.pending,0.10),borderLeftColor:laneColors.pending,borderLeftWidth:3}}>
   {foldHeader(label,<Text accessibilityRole="header" style={{color:fg,fontSize:16,lineHeight:23,fontWeight:'700'}}>{label}</Text>,open,toggle)}
   {open?children:null}
  </View>;
 }
 function upstreamOption(title:string,meta:string,action:()=>void,selected:boolean){
  return <Pressable accessibilityRole="button" accessibilityLabel={title+' · '+meta} accessibilityState={{selected}} disabled={busy} onPress={action}
    style={({hovered,pressed}:any)=>({minHeight:32,paddingVertical:6,paddingHorizontal:8,borderRadius:7,gap:1,backgroundColor:selected||hovered||pressed?surface2:'transparent'})}>
   {txt(title,'600',13)}{txt(meta,'400',11,true)}
  </Pressable>;
 }
 const pill=(s:string,tone?:SignalTone)=><View style={{alignSelf:'flex-start',backgroundColor:tone?signalColors[tone]:surface2,borderRadius:6,paddingHorizontal:7,paddingVertical:2}}>
  {tone?<Text style={{color:'#ffffff',fontWeight:'700',fontSize:11,lineHeight:17}}>{s}</Text>:txt(s,'600',11,true)}
 </View>;
 function btn(s:string,fn:()=>void,disabled=false,active=false,tone:'default'|'primary'|'tab'|'danger'|'quiet'='default'){
  return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected:active}} disabled={disabled} onPress={fn}
   style={({pressed,hovered}:any)=>({minHeight:34,paddingVertical:6,paddingHorizontal:11,justifyContent:'center',borderWidth:1,
    borderColor:tone==='primary'?'#4771d0':tone==='tab'||tone==='quiet'?'transparent':tone==='danger'?tintSurface(border,signalColors.danger,0.42):active?focusBorder:border,
    backgroundColor:tone==='primary'?(hovered||pressed?'#365db5':'#4068c4'):tone==='danger'?(hovered?tintSurface(surface1,signalColors.danger,0.22):surface1):tone==='tab'?(active?surface0:hovered?hoverSurface:'transparent'):active||hovered||pressed?hoverSurface:tone==='quiet'?'transparent':surface1,
    borderRadius:8,opacity:disabled?0.45:1})}>
   {tone==='primary'?<Text style={{color:'#fff',fontSize:13,lineHeight:20,fontWeight:'700'}}>{s}</Text>:txt(s,active?'700':'600',13,tone==='tab'&&!active)}</Pressable>;
 }
 function input(label:string,value:string,change:(x:string)=>void,maxLength:number,multiline=false,placeholder?:string,onSend?:()=>void){
  const onKeyPress=(e:{key?:string;shiftKey?:boolean;altKey?:boolean;metaKey?:boolean;ctrlKey?:boolean;isComposing?:boolean;keyCode?:number;repeat?:boolean;defaultPrevented?:boolean;
   nativeEvent?:{key?:string;shiftKey?:boolean;altKey?:boolean;metaKey?:boolean;ctrlKey?:boolean;isComposing?:boolean;keyCode?:number;which?:number;repeat?:boolean};
   preventDefault?:()=>void;stopPropagation?:()=>void})=>{
   const n=e.nativeEvent;
   if((n?.key??e.key)!=='Enter'||e.defaultPrevented||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||n?.shiftKey||n?.ctrlKey||n?.metaKey||n?.altKey||
     e.isComposing||n?.isComposing||e.keyCode===229||n?.keyCode===229||n?.which===229||!e.preventDefault)return;
   e.preventDefault();e.stopPropagation?.();
   if(!e.repeat&&!n?.repeat&&!lock.current&&value.trim())onSend?.();
  };
  return <View style={{gap:5,minWidth:0}}>{txt(label,'600',13)}<TextInput accessibilityLabel={label} value={value} onChangeText={change} maxLength={maxLength} multiline={multiline} onKeyPress={onSend?onKeyPress:undefined} placeholder={placeholder} placeholderTextColor={muted}
   style={{borderWidth:1,borderColor:border,backgroundColor:surface1,borderRadius:9,minHeight:multiline?76:40,padding:10,color:fg,fontSize:14,lineHeight:21,textAlignVertical:multiline?'top':'center'}} /></View>;
 }
 const scheduleUi={fg,muted,border,surface:surface1,fieldSurface:surface0,button:(label:string,fn:()=>void,disabled=false,primary=false)=>btn(label,fn,disabled,primary,primary?'primary':'quiet'),field:input};
 function actionNotice(inModal:boolean){
  return <View testID={inModal?'modal-action-notice':'board-action-notice'} accessibilityLiveRegion="polite"
   style={{...(inModal?{backgroundColor:surface2,paddingVertical:4,paddingHorizontal:18}:lane),...headingRow,borderLeftWidth:3,borderLeftColor:accent}}>
   <View style={{minWidth:0,flex:1}}>{txt(localizedDiagnostic(notice),'600',13)}</View>
   {icon(tr("关闭提示"),'×',()=>setNotice(''))}
  </View>;
 }
 async function act(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);setNotice('');
  try{await fn();}catch(e){setNotice(e instanceof Error?localizedDiagnostic(e.message):String(e),true);}finally{lock.current=false;setBusy(false);}
 }
 async function save(board:Board){
  if(settings.status!=='ready')throw Error(tr("看板尚未读到，未保存。"));
  if(!await settings.save(settingsPayload({...settings.values,board}),settings.revision))throw Error(tr("未收到保存确认。输入已保留；请先重新读取看板，勿重复建卡。"));
 }
 function editRole(role:Role){
  setRoleDraft(role);setRoleDeleteConfirm(undefined);closePopup();setNotice('');resetModels();
 }
 function resetModels(){setModels([]);setModelHost('');setModelMessage('');setModelQuery('');}
 async function discover(id:string,cwd?:string){
  return modelOptions((await getPaseoClient(id).providers.waitForReady({cwd,timeoutMs:12000})).entries);
 }
 function loadModels(id:string,key='taskModel',cwd?:string){
  if(busy||!live(id))return;
  setModelHost(id);setModels([]);setModelQuery('');setModelMessage(tr("正在读取主机模型…"));openPopup(key);
  void act(async()=>{
   try{
    const list=await discover(id,cwd);
    setModels(list);setModelMessage(list.length?'':tr("主机没有返回可用模型，请检查 Provider 或换一台主机。"));
   }catch{setModelMessage(tr("读取模型失败，可切换主机或重试。"));}
  });
 }
 function modelMenu(selected:string|undefined,choose:(m:ModelOption)=>void,refresh?:()=>void){
  const groups=modelGroups(models,modelQuery);
  return <>
   {input(tr("搜索模型"),modelQuery,setModelQuery,100)}
   {modelMessage?txt(modelMessage,'400',13,true):null}
   {!modelHost?txt(tr("先选择主机或工作区。"),'400',13,true):null}
   {models.length&&!groups.length?txt(tr("没有匹配的模型。"),'400',13,true):null}
   {groups.map(([provider,items])=><View key={provider} style={{gap:4}}>{txt(provider,'700',13,true)}
    {items.map(m=><View key={m.id}>{btn(m.label,()=>{choose(m);closePopup();},busy,selected===m.id)}</View>)}
   </View>)}
   {refresh?btn(tr("刷新模型"),refresh,busy):null}
  </>;
 }
 function effortMenu(model:string|undefined,effort:string|undefined,choose:(e:string|undefined)=>void,load?:()=>void){
  const option=models.find(m=>m.id===model);
  return <>
   {btn(tr("使用模型默认"),()=>{choose(undefined);closePopup();},busy,!effort)}
   {!option?txt(model?tr("请先读取当前模型的可用档位。"):tr("请先选一个模型。"),'400',13,true):null}
   {option&&!option.efforts.length?txt(tr("此模型未提供可选档位。"),'400',13,true):null}
   {option?.efforts.map(o=><View key={o.id}>{btn(o.label,()=>{choose(o.id);closePopup();},busy,o.id===effort)}</View>)}
   {!option&&load?btn(tr("读取可用档位"),load,busy):null}
  </>;
 }
 const effortLabel=(model?:string,effort?:string)=>effort?(models.find(m=>m.id===model)?.efforts.find(o=>o.id===effort)?.label??effort):tr("使用模型默认");
 function closePopup(){popupRequest.current++;setPopup(undefined);}
 function openPopup(key:string){
  const request=++popupRequest.current;
  anchors.current[key]?.measureInWindow((x,y,width,height)=>{
   if(request===popupRequest.current&&width>0&&height>0)setPopup({key,x,y,width,height});
  });
 }
 function chooser(key:string,label:string,value:string,beforeOpen?:()=>void){
  const open=popup?.key===key;
  return <View style={{gap:4}}>{txt(label,'600',12,true)}
   <View collapsable={false} ref={node=>{anchors.current[key]=node;}}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:open,disabled:busy}} disabled={busy}
     onPress={()=>{if(open)closePopup();else {openPopup(key);beforeOpen?.()}}}
     accessibilityLabel={value+(open?'▴':'▾')} style={{...headingRow,backgroundColor:surface1,borderColor:open?focusBorder:border,borderWidth:1,borderRadius:9,paddingLeft:12}}>
     <View style={{flex:1,minWidth:0}}>{txt(value,'600',13)}</View>{foldEdge(open)}
    </Pressable>
   </View>
  </View>;
 }
 function popover(content:ReactNode){
  if(!popup||!content)return null;
  const margin=12, gap=6, max=popup.key==='date'?360:300;
  const below=windowHeight-popup.y-popup.height-margin-gap, above=popup.y-margin-gap;
  const up=below<max&&above>below;
  const width=Math.min(Math.max(0,windowWidth-2*margin),popup.key==='date'?380:Math.min(640,Math.max(280,popup.width)));
  const maxHeight=Math.max(0,Math.min(max,up?above:below));
  return <View pointerEvents="box-none" accessibilityLabel={tr("浮层容器")} style={{position:'absolute',top:0,left:0,right:0,bottom:0,zIndex:10}}>
   <Pressable accessibilityLabel={tr("关闭浮层")} onPress={closePopup} style={{position:'absolute',top:0,left:0,right:0,bottom:0}}/>
   <View style={{...box,position:'absolute',left:Math.max(margin,Math.min(popup.x,windowWidth-width-margin)),width,maxHeight,
    ...(up?{bottom:windowHeight-popup.y+gap}:{top:popup.y+popup.height+gap}),
    elevation:10,shadowColor:'#000',shadowOpacity:0.28,shadowRadius:12,shadowOffset:{width:0,height:4},padding:8}}>
    <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={{gap:5}}>{content}</ScrollView>
   </View>
  </View>;
 }
 function replyBanner(key:string,r:BackgroundReply,inModal=false){return <View key={key} testID="background-reply" accessibilityLiveRegion="polite"
  style={{...lane,paddingVertical:inModal?6:8,paddingHorizontal:inModal?18:12,borderLeftWidth:3,borderLeftColor:accent}}>
   <View style={headingRow}>
    <View style={{flex:1,minWidth:0}}>{txt((inModal?'':tr("「")+r.session.title+'」 · ')+(r.state==='pending'?tr("正在后台发送"):r.state==='failed'?tr("回复未发出"):tr("发送结果未确认")),'700',13)}</View>
    {r.state==='pending'?icon(tr("关闭发送提示"),'×',()=>{if(backgroundRef.current[key]===r)putBackground(key,{...r,hidden:true});}):null}
   </View>
   {r.detail?txt(r.detail,'400',13):null}
   {r.state!=='pending'?<View style={row}>
    {r.state==='failed'&&!r.batch?btn(tr("恢复回复草稿"),()=>restoreBackground(key,r),busy):null}
    {r.state==='uncertain'&&navigation?btn(tr("去原会话核对"),()=>{void act(()=>navigation.openAgent({serverId:r.session.serverId,agentId:r.session.id}));},busy):null}
    {r.state==='failed'?btn(tr("忽略此提示"),()=>putBackground(key),busy):null}
    {r.state==='uncertain'?btn(r.taskId?tr("已核对，关闭此提示"):tr("已核对，解除发送锁"),()=>putBackground(key),busy):null}
   </View>:null}
  </View>;}
 function dialogHandle(title:string,mode:DialogMode){
  const edge=mode==='resize'?'se':mode;
  const names={n:tr("上边"),s:tr("下边"),e:tr("右边"),w:tr("左边"),ne:tr("右上角"),nw:tr("左上角"),se:tr("右下角"),sw:tr("左下角")} as const;
  const label=edge==='move'?tr("拖动弹窗"):tr("调整弹窗大小 · ")+names[edge];
  const handles:Record<DialogEdge,CSSProperties>={
   n:{top:0,left:14,right:14,height:7,cursor:'ns-resize'},
   s:{bottom:0,left:14,right:14,height:7,cursor:'ns-resize'},
   e:{right:0,top:14,bottom:14,width:7,cursor:'ew-resize'},
   w:{left:0,top:14,bottom:14,width:7,cursor:'ew-resize'},
   nw:{top:0,left:0,width:14,height:14,cursor:'nwse-resize'},
   ne:{top:0,right:0,width:14,height:14,cursor:'nesw-resize'},
   sw:{bottom:0,left:0,width:14,height:14,cursor:'nesw-resize'},
   se:{bottom:0,right:0,width:14,height:14,cursor:'nwse-resize'},
  };
  function measure(node:HTMLElement){
   const dialog=node.closest('[data-handoff-window]'),overlay=dialog?.parentElement;
   if(!dialog||!overlay)return;
   const bounds=overlay.getBoundingClientRect(),rect=dialog.getBoundingClientRect();
   return {rect:{x:rect.left-bounds.left,y:rect.top-bounds.top,width:rect.width,height:rect.height},viewport:{width:bounds.width,height:bounds.height}};
  }
  function apply(rect:DialogRect){setDialogRects(old=>({...old,[title]:rect}));}
  function end(e:{pointerId:number}){
   if(dialogGesture.current?.title===title&&dialogGesture.current?.id===e.pointerId)dialogGesture.current=null;
  }
  return <div key={mode} role="button" tabIndex={0} aria-label={label+tr("，也可用方向键")} title={label}
   style={edge==='move'?{position:'absolute',left:0,right:0,top:0,bottom:0,cursor:'grab',touchAction:'none',userSelect:'none'}:
    {position:'absolute',touchAction:'none',userSelect:'none',zIndex:3,...handles[edge]}}
   onPointerDown={e=>{
    if(e.button!==0||e.isPrimary===false)return;
    const measured=measure(e.currentTarget);if(!measured)return;
    e.stopPropagation();e.preventDefault();
    try{e.currentTarget.setPointerCapture(e.pointerId);}catch{return;}
    dialogGesture.current={title,mode,id:e.pointerId,x:e.clientX,y:e.clientY,...measured};
   }}
   onPointerMove={e=>{
    const g=dialogGesture.current;
    if(!g||g.title!==title||g.mode!==mode||g.id!==e.pointerId)return;
    e.preventDefault();
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(dx||dy)apply(updateDialog(g.rect,mode,dx,dy,g.viewport));
   }}
   onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
   onKeyDown={e=>{
    const keys:Record<string,[number,number]>={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
    const step=keys[e.key];if(!step)return;
    const measured=measure(e.currentTarget);if(!measured)return;
    e.preventDefault();e.stopPropagation();
    apply(updateDialog(measured.rect,mode,...step,measured.viewport));
   }}/>
 }
 function windowControl(kind:'minimize'|'maximize'|'restore'|'close',press:()=>void,disabled=false){
  const label=kind==='minimize'?tr("最小化"):kind==='maximize'?tr("全屏显示"):kind==='restore'?tr("退出全屏"):tr("关闭");
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={press}
   style={({hovered,pressed}:any)=>({width:34,height:32,borderRadius:5,alignItems:'center',justifyContent:'center',opacity:disabled ? .45 : 1,
    backgroundColor:hovered||pressed?(kind==='close'?tintSurface(surface1,signalColors.danger,.30):surface2):'transparent'})}>
   {typeof document!=='undefined'?<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke={fg} strokeWidth="1.25" aria-hidden="true">
    {kind==='minimize'?<path d="M3 8h10"/>:kind==='close'?<path d="M3.5 3.5l9 9m0-9-9 9"/>:kind==='restore'?<path d="M5.5 5V2.5h8v8H11M2.5 5.5h8v8h-8z"/>:<rect x="3" y="3" width="10" height="10"/>}
   </svg>:<Text style={{color:fg,fontSize:18}}>{kind==='minimize'?'−':kind==='close'?'×':kind==='restore'?'❐':'□'}</Text>}
  </Pressable>;
 }
 function detailDock(active:boolean){return Object.keys(parked).length?<View testID="minimized-details-dock" style={{backgroundColor:surface1,borderTopColor:border,borderTopWidth:1,paddingHorizontal:12,paddingVertical:6}}>
  <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:8,alignItems:'center'}}>
   {Object.entries(parked).map(([key,tab])=><View key={key} style={{...headingRow,gap:2,maxWidth:290,paddingLeft:3,paddingRight:2,backgroundColor:surface2,borderColor:border,borderWidth:1,borderRadius:7}}>
    <Pressable accessibilityRole="button" accessibilityLabel={tr("恢复详情：")+tab.title} onPress={()=>{if(active)minimizeDetail();restoreParked(key);}} disabled={busy}
     style={{flexShrink:1,minWidth:0,paddingHorizontal:8,paddingVertical:8}}>
     <Text numberOfLines={1} style={{color:fg,fontSize:13,fontWeight:'600'}}>{tab.title}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={tr("关闭最小化详情：")+tab.title} disabled={busy} onPress={()=>dropParked(key)} style={{paddingHorizontal:8,paddingVertical:6}}>
     <Text style={{color:muted,fontSize:16}}>×</Text>
    </Pressable>
   </View>)}
  </ScrollView>
 </View>:null;}
 function frame(title:string,width:number,close:()=>void,form:ReactNode,menu:ReactNode,expandable=false,footer?:ReactNode){
  const full=expandable&&detailFull;
  const adjustable=!full&&typeof document!=='undefined';
  const stored=adjustable?dialogRects[title]:undefined;
  const rect=stored?clampDialog(stored,{width:windowWidth,height:windowHeight}):undefined;
  const dismiss=()=>{if(popup)closePopup();else if(!busy){dialogGesture.current=null;close();}};
  const candidateDelivery=modalReplyKey?backgroundReplies[modalReplyKey]:undefined;
  const delivery=(title===tr("任务详情")&&candidateDelivery?.taskId===task?.id||title===tr("已有 Paseo 会话")&&!candidateDelivery?.taskId)?candidateDelivery:undefined;
  return <WindowModal visible transparent animationType="none" onRequestClose={dismiss}>
   <View style={{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(0,0,0,0.55)',padding:full?0:12}}>
    <View accessibilityViewIsModal dataSet={{handoffWindow:'true'}} style={{width:full?'100%':rect?.width??Math.min(width,Math.max(0,windowWidth-32)),height:full?'100%':rect?.height,maxHeight:full?undefined:rect?.height??Math.max(0,windowHeight-36),borderRadius:full?0:14,borderColor:border,borderWidth:full?0:1,backgroundColor:surface0,overflow:'hidden',...(rect?{position:'absolute',left:rect.x,top:rect.y}:{})}}>
     <View style={{...headingRow,paddingVertical:10,paddingHorizontal:20,borderBottomColor:border,borderBottomWidth:1,backgroundColor:surface1}}>
      {adjustable?<View style={{position:'relative',minWidth:0,flex:1,alignSelf:'stretch',justifyContent:'center'}}>
       {txt(title,'700',19)}{dialogHandle(title,'move')}
      </View>:txt(title,'700',19)}
      <View style={row}>{expandable?windowControl('minimize',minimizeDetail,busy):null}{expandable?windowControl(full?'restore':'maximize',()=>{dialogGesture.current=null;setDetailFull(x=>!x);}):null}{windowControl('close',dismiss,busy)}</View>
     </View>
     {delivery&&modalReplyKey&&!delivery.hidden&&(!notice||(!criticalNotice&&delivery.state!=='pending'))?replyBanner(modalReplyKey,delivery,true):notice?actionNotice(true):null}
     <ScrollView keyboardShouldPersistTaps="handled" style={{flexShrink:1,flexGrow:full||rect?1:undefined,minWidth:0}} contentContainerStyle={{padding:windowWidth>=650?24:14,gap:expandable?20:16}}>
      {form}
     </ScrollView>
     {expandable?detailDock(true):null}
     {footer?<View testID="sticky-form-footer" style={{...row,justifyContent:'flex-end',paddingVertical:10,paddingHorizontal:18,backgroundColor:surface1,borderTopWidth:1,borderTopColor:border}}>{footer}</View>:null}
     {adjustable?(['n','s','e','w','ne','nw','sw','se'] as const).map(edge=>dialogHandle(title,edge)):null}
    </View>
    {popover(menu)}
   </View>
  </WindowModal>;
 }
 async function listPlaces(serverId:string){
  setHost(serverId);setPlaces([]);
  const api=getPaseoClient(serverId), out:Place[]=[];
  let cursor:string|undefined;
  for(let i=0;i<8;i++){
   const page=await api.workspaces.list({page:{limit:50,cursor}});
   for(const w of page.entries){const directory=workspaceDirectory(w);if(!directory)continue;
    out.push({serverId,workspaceId:w.id,directory,label:w.name||directory,projectId:w.projectId||undefined});}
   cursor=page.pageInfo.nextCursor??undefined;
   if(!cursor)break;
  }
  setPlaces(out);
  if(cursor)setNotice(tr("仅显示前 400 个工作区。"));
 }
 const replyTask=(screen==='board'||screen==='archive')&&!draft&&settings.status==='ready'?
  settings.values.board.tasks.find(t=>t.id===selected):undefined;
 const replyTarget=screen==='roles'?undefined:(viewSession??(replyTask?taskSession(replyTask):undefined));
 const replyKey=replyTarget&&live(replyTarget.serverId)?conversationKey(replyTarget):'';
 useEffect(()=>{
  if(!replyKey||!replyTarget)return;
  const a=replyTarget;
  loadConversation(a);
  const tick=()=>loadConversation(a,undefined,true);
  const timer=setInterval(tick,12000);
  let debounce:ReturnType<typeof setTimeout>|undefined;
  const signal={key:sessionKey(a.serverId,a.id),refresh:()=>{if(debounce===undefined)debounce=setTimeout(()=>{debounce=undefined;tick();},1200);}};
  conversationSignal.current=signal;
  return ()=>{
   clearInterval(timer);if(debounce!==undefined)clearTimeout(debounce);
   if(conversationSignal.current===signal)conversationSignal.current=null;
   conversationTicket.current++;shownReceipt.current=undefined;conversationFlight.current=null;
  };
 },[replyKey]);
 const scheduleTick=useRef<()=>Promise<void>>(async()=>{});
 const scheduleFlight=useRef(false);
 scheduleTick.current=async()=>{
  const state=latestSettings.current;
  if(state.status!=='ready'||lock.current||scheduleFlight.current)return;
  const now=Date.now();
  const due=state.values.board.tasks.filter(t=>scheduleHasRuns(t.schedule)&&t.schedule.nextAt<=now&&scheduleMatches(t,t.schedule)).sort((a,b)=>a.schedule!.nextAt-b.schedule!.nextAt);
  const t=due.find(t=>{
   if(now>=t.schedule!.nextAt+timeWindow)return true;
   if(!live(t.place!.serverId))return false;
   if(t.schedule!.kind==='start')return !waitingUpstream(t)&&(t.state!=='backlog'||!submissionBlocker(t));
   const a=taskSession(t);
   return !!a&&!replyBlocked(a);
  });
  if(!t||!t.schedule)return;
  const s=t.schedule;
  scheduleFlight.current=true;
  try{
   if(now>=s.nextAt+timeWindow){
    const current=latestSettings.current;
    if(current.status!=='ready'||current.revision!==state.revision||lock.current)return;
    const updated={...t,schedule:consumeSlot(s,s.nextAt,'missed',t.rev,now)};
    await current.save(settingsPayload({...current.values,board:{...current.values.board,tasks:replace(current.values.board.tasks,updated)}}),current.revision);
   }else if(s.kind==='reply'){
    const a=taskSession(t);
    if(a)await startBackgroundReply(a,statusMessage(s.note),t,undefined,s);
   }else{
    if(t.sourceId&&waitingUpstream(t))return;
    if(t.state==='backlog'&&submissionBlocker(t))return;
    await act(async()=>{
     if(t.state==='backlog')await dispatch(await prepareDraftTask(t,true),t,false,undefined,s);
     else if(t.state==='approved')await dispatch(t,undefined,false,undefined,s);
    });
   }
  }catch{/* Next tick rechecks settings. A reserved slot is never resent. */}
  finally{scheduleFlight.current=false;}
 };
 const hasSchedule=settings.status==='ready'&&settings.values.board.tasks.some(t=>scheduleHasRuns(t.schedule)&&scheduleMatches(t,t.schedule));
 useEffect(()=>{
  if(!hasSchedule)return;
  const timer=setInterval(()=>void scheduleTick.current(),5000);
  return ()=>clearInterval(timer);
 },[hasSchedule,boardScope]);
 if(settings.status!=='ready')return <View style={{padding:16,gap:8}}>{txt(settings.status==='loading'?tr("读取看板中…"):tr("看板暂不可读"))}{btn(tr("重新读取"),()=>{void settings.reload()})}</View>;
 const board=settings.values.board;
 const hiddenPresetKeys=new Set(settings.values.hiddenRolePresets??[]);
 const visiblePresets=rolePresets.filter(p=>!hiddenPresetKeys.has(p.key));
 const hiddenPresets=rolePresets.filter(p=>hiddenPresetKeys.has(p.key));
 async function setPresetHidden(key:string,hide:boolean){
  if(!rolePresets.some(p=>p.key===key)||hiddenPresetKeys.has(key)===hide)return;
  if(hide&&presetDeleteConfirm!==key)return;
  const next=rolePresets.filter(p=>p.key===key?hide:hiddenPresetKeys.has(p.key)).map(p=>p.key);
  if(!await settings.save(settingsPayload({...settings.values,hiddenRolePresets:next.length?next:undefined}),settings.revision))
   throw Error(tr("未收到保存确认。预设未确认更改，请先重新读取。"));
  setPresetDeleteConfirm('');
  setNotice(hide?tr("已移除预设。使用过它的任务和已保存的自定义角色不变。"):tr("已恢复预设。"));
 }

 const stats=taskStats(board.tasks);
 const task=board.tasks.find(t=>t.id===selected);
 const taskReplySession=task&&!draft?taskSession(task):undefined;
 const modalReplyKey=viewSession?conversationKey(viewSession):taskReplySession?conversationKey(taskReplySession):undefined;
 const blockingDialog=Boolean(viewSession||task||draft||roleDraft||purge||presetDeleteConfirm);
 const waitingUpstream=(t:Task)=>['pending','approved'].includes(t.state)&&Boolean(t.sourceId)&&
  !upstreamReady(board.tasks,t);
 const pendingSendFor=(a:LiveSession|undefined,taskId?:string)=>a&&backgroundReplies[conversationKey(a)]?.state==='pending'&&backgroundReplies[conversationKey(a)].taskId===taskId;
 const sendingTask=(t:Task)=>Boolean(pendingSendFor(taskSession(t),t.id));
 const displayState=(t:Task)=>sendingTask(t)?'running':waitingUpstream(t)?'backlog':t.state;

 const draftSource=draft&&board.tasks.find(t=>t.id===draft.sourceId);
 const upstreamChoices=draft?board.tasks.filter(t=>validUpstream(board.tasks,draft.id,t.id)):[]; 
 const sourceQuery=upstreamQuery.trim().toLowerCase();
 const upstreamGroups=columns.map(c=>({...c,tasks:upstreamChoices.filter(t=>c.states.includes(t.state)&&
  [t.title,t.id,t.place?.label,tr(c.label)].filter(Boolean).join(' ').toLowerCase().includes(sourceQuery))}));
 const resumable=draft&&resumeUpstream(board.tasks,draft);
 const draftMode=draft?.links?.length?'continue':draft?.sessionMode??(resumable?'continue':'new');
 const tracked=trackedSessions(board.tasks);
 const liveRows=new Map(Object.entries(unread));
 for(const s of sessions)liveRows.set(sessionKey(s.serverId,s.id),s);
 const shownSessions=[...liveRows.values()].filter(a=>{const key=sessionKey(a.serverId,a.id);return Boolean(unread[key])||activeKeys.current.has(key);});
 const ended=Object.values({...retainEnds(ends,Date.now()),...kept}).flatMap(e=>{
  const key=sessionKey(e.session.serverId,e.session.id);
  const current=liveRows.get(key);
  if(('discarded' in e&&e.discarded)||visibleTaskKeys.has(key)||(current&&(current.workspaceId!==e.session.workspaceId||current.cwd!==e.session.cwd)))return [];
  return [{...e,session:current??e.session} as KeptSession];
 }).sort((a,b)=>b.seenAt-a.seenAt);
 const recent=ended.filter(e=>!e.superseded&&!pendingSendFor(e.session)&&!activeKeys.current.has(sessionKey(e.session.serverId,e.session.id)));
 const recentKeys=new Set(recent.map(e=>sessionKey(e.session.serverId,e.session.id)));
 const shownAndSending=new Map(shownSessions.map(a=>[sessionKey(a.serverId,a.id),a]));
 for(const r of Object.values(backgroundReplies))if(r.state==='pending'&&!r.taskId)shownAndSending.set(sessionKey(r.session.serverId,r.session.id),r.session);
 const unlinked=[...shownAndSending.values()].filter(a=>!visibleTaskKeys.has(sessionKey(a.serverId,a.id))&&!recentKeys.has(sessionKey(a.serverId,a.id)));
 const standaloneUpstreams=(draft&&upstreamOpen?sessions:[]).filter(a=>
  a.workspaceId&&a.cwd&&live(a.serverId)&&!tracked.has(sessionKey(a.serverId,a.id))&&
  standaloneSourceAvailable(board.tasks,draft?.id??'',{agentId:a.id,title:a.title,place:{serverId:a.serverId,workspaceId:a.workspaceId,directory:a.cwd,label:a.workspaceName||a.cwd,projectId:a.projectId}})&&
  [a.title,a.id,a.cwd,a.projectName,hostLabel(a.serverId),a.status].filter(Boolean).join(' ').toLowerCase().includes(sourceQuery));
 const viewedEnd=viewSession?ended.find(e=>e.session.serverId===viewSession.serverId&&e.session.id===viewSession.id&&e.session.cwd===viewSession.cwd&&e.session.workspaceId===viewSession.workspaceId):undefined;
 const matchSession=(a:LiveSession,q:string)=>[a.title,a.cwd,locationText(a.serverId,a.workspaceId)].join(' ').toLowerCase().includes(q);
 const sessionDragId=(e:KeptSession)=>'ended-session:'+sessionKey(e.session.serverId,e.session.id);
 const sessionBatchKey=(e:KeptSession)=>sessionDragId(e)+':'+e.seenAt;
 const taskBatchKey=(t:Task)=>'task:'+t.id+':'+t.rev;
 function latestStandalone(e:KeptSession){
  const a=e.session,key=sessionKey(a.serverId,a.id),native=sessionMeta.current.get(key);
  if(visibleTaskKeys.has(key)||activeKeys.current.has(key)||(native&&markerIsStale(native,e)))
   throw Error(tr("这个会话已有新一轮或已关联任务，未更改。"));
  return key;
 }
 function acceptStandalone(e:KeptSession){
  setCardMenu('');
  void act(async()=>{
   latestStandalone(e);
   const rows={...keptRef.current,...readCompletions()};
   putKept(reviewCompletion(keepCompletion(rows,e),e),true);
   setNotice(tr("已标记完成，Paseo 原会话未改动。"));
  });
 }
 function archiveStandalone(e:KeptSession,archive:boolean){
  void act(async()=>{
   const a=e.session,key=sessionKey(a.serverId,a.id);
   if(visibleTaskKeys.has(key)||(archive&&activeKeys.current.has(key)))throw Error(tr("会话已开始新一轮或已关联任务，暂不能归档。"));
   if(archive){latestStandalone(e);if(!e.reviewedAt)throw Error(tr("请先验收，再归档。"));}
   const stored={...keptRef.current,...readCompletions()};
   const next=changeCompletionArchive(stored,e,archive);
   putKept(next,true);setViewSession(undefined);closeConversation();
   setNotice(archive?tr("会话已归档；Paseo 原会话未改动。"):tr("会话已恢复到看板；未发送消息。"));
  });
 }
 function cardActions(id:string,title:string,actions:ReactNode){
  return <>
   <Pressable nativeID={'handoff-action:'+id} dataSet={{'handoff-menu-anchor':id}} accessibilityRole="button" accessibilityLabel={tr("卡片操作：")+title}
    accessibilityState={{expanded:cardMenu===id}} disabled={busy}
    onPress={e=>{cardMenuTrigger.current=e?.currentTarget;setCardMenu(cardMenu===id?'':id)}}
    style={{position:'absolute',right:7,top:6,zIndex:3,width:27,height:25,alignItems:'center',justifyContent:'center',borderRadius:5}}>
    <Text style={{color:fg,fontWeight:'700',fontSize:19}}>⋯</Text>
   </Pressable>
   {cardMenu===id?<FloatingCardMenu key={id} id={id} trigger={cardMenuTrigger.current} close={()=>setCardMenu('')} style={{position:'absolute',right:7,top:31,width:164,maxWidth:'100%',zIndex:20,gap:4,padding:5,borderColor:border,borderWidth:1,borderRadius:7,backgroundColor:surface2}}>{actions}</FloatingCardMenu>:null}
  </>;
 }
 function draggableBody(t:Task,body:ReactNode){
  const token={taskId:t.id,revision:t.rev,nonce:''};
  return (['backlog','start','done'] as const).some(lane=>!!dropTask(token,lane))?<CardDragSurface id={t.id} revision={t.rev} local={drag}>{body}</CardDragSurface>:body;
 }
 function archiveTask(t:Task,archive:boolean){
  setCardMenu('');
  void act(async()=>{
   await save({...board,tasks:changeTaskArchive(board.tasks,t,archive)});
   setSelected('');closeConversation();
   setNotice(archive?tr("已归档。可在「统计与归档」找到这张卡。"):t.state==='failed'?tr("已恢复到看板，仍是失败、未验收。"):tr("已恢复到看板的「已完成」。没有发送消息或启动会话。"));
  });
 }
 function openOriginalMenu(serverId:string,agentId:string){
  return navigation?btn(tr("打开原会话"),()=>{setCardMenu('');void act(()=>navigation.openAgent({serverId,agentId}));},busy||!live(serverId),false,'quiet'):null;
 }
 function taskActions(t:Task){
  return cardActions(t.id,t.title,<>
   {t.agentId&&t.place?openOriginalMenu(t.place.serverId,t.agentId):null}
   {t.state==='review'&&!t.archivedAt&&canAcceptWhole(t)&&!sendingTask(t)?btn(tr("标记完成"),()=>{setCardMenu('');void act(()=>saveTask({...t,state:'done',schedule:undefined,completedAt:new Date().toISOString()}));},busy,false,'quiet'):null}
   {['done','failed'].includes(t.state)?btn(t.archivedAt?tr("恢复到看板"):tr("归档"),()=>archiveTask(t,!t.archivedAt),busy,false,'quiet'):null}
   {t.archivedAt?btn(tr("彻底删除…"),()=>{setCardMenu('');setNotice('');setPurge({kind:'task',value:t});},busy):null}
   {t.state==='running'&&t.agentId&&t.place?btn(tr("失败后归档…"),()=>{select(t);setConfirmFailedArchive(t.id)},busy):null}
   {['backlog','pending','approved'].includes(t.state)?btn(tr("编辑卡片"),()=>{select(t);edit(t);},busy):null}
   {!deletionBlock(board.tasks,t)?btn(tr("删除卡片"),()=>{select(t);setDeleteConfirm(t);},busy):null}
  </>);
 }
 function standaloneActions(a:LiveSession,ended?:KeptSession){
  return cardActions('session:'+sessionKey(a.serverId,a.id),a.title,<>
   {openOriginalMenu(a.serverId,a.id)}
   {ended&&!ended.archivedAt&&!ended.reviewedAt&&!ended.superseded?btn(tr("标记完成"),()=>acceptStandalone(ended),busy,false,'quiet'):null}
   {ended&&(ended.reviewedAt||ended.archivedAt)?btn(ended.archivedAt?tr("恢复到看板"):tr("归档"),()=>{setCardMenu('');archiveStandalone(ended,!ended.archivedAt);},busy,false,'quiet'):null}
   {ended?.archivedAt?btn(tr("彻底删除…"),()=>{setCardMenu('');setNotice('');setPurge({kind:'session',value:ended});},busy):null}
  </>);
 }
 function endedSessionCard(e:KeptSession){
  const a=e.session;
  const body=<Pressable dataSet={{'handoff-drag-body':'yes'}} accessibilityRole="button" accessibilityLabel={tr("会话：")+a.title} onPress={()=>openSession(a)}> 
    <View style={cardTitleInset}>{txt(a.title,'700',15)}</View><View style={row}>{pill(endLabel(e),e.kind==='completed'?'success':e.kind==='failed'?'danger':'neutral')}{hasReply(a)?pill(tr("有新回复"),'reply'):null}</View>
    {cardLocation(a.serverId,a.workspaceId,a.cwd||tr("未识别工作区"),a.projectId)}
    {e.archivedAt?txt(tr("归档于 ")+new Date(e.archivedAt).toLocaleString(resolveLocale()),'400',12,true):null}
   </Pressable>;
  return <View key={sessionKey(a.serverId,a.id)} style={box}>
   {standaloneActions(a,e)}
   {screen==='board'&&!e.archivedAt&&!e.reviewedAt&&!e.superseded?<CardDragSurface id={sessionDragId(e)} revision={e.seenAt} local={drag}>{body}</CardDragSurface>:body}
   {screen==='board'&&batchArchive&&e.reviewedAt&&!e.archivedAt?batchToggle(sessionBatchKey(e),a.title):null}
  </View>;
 }

 const viewedLive=viewSession&&live(viewSession.serverId)?(selectedLive?.key===conversationKey(viewSession)?{...viewSession,...selectedLive}:
  liveRows.get(sessionKey(viewSession.serverId,viewSession.id))??viewSession):undefined;
 const endLabel=(e:TurnEnd)=>({completed:tr("本轮正常结束"),failed:tr("本轮失败"),canceled:tr("本轮已取消")}[e.kind]);
 const related=(t:Task)=>shownSessions.filter(a=>taskOwnsSession(t,a));
 const hasReply=(a:LiveSession)=>Boolean(unread[sessionKey(a.serverId,a.id)]);
 const flags=(a:LiveSession)=><>{a.needsInput&&live(a.serverId)?pill(tr("需要你操作"),'attention'):null}{hasReply(a)?pill(tr("有新回复"),'reply'):null}</>;
 const taskFlags=(t:Task)=><>{t.state!=='done'&&related(t).some(a=>a.needsInput&&live(a.serverId))?pill(tr("需要你操作"),'attention'):null}{related(t).some(hasReply)?pill(tr("有新回复"),'reply'):null}</>;
 const result=task?results[task.id]:undefined;
 const saveTask=(t:Task)=>save({...board,tasks:replace(board.tasks,t)});
 async function readSession(a:LiveSession,{allowArchived=false}:{allowArchived?:boolean}={}){
  if(!live(a.serverId)||!a.workspaceId)throw Error(tr("无法核实主机和工作区，请打开原会话处理。"));
  const ref=getPaseoClient(a.serverId).agents.ref(a.id),raw=await ref.refresh();
  const snapshot=raw&&('agent' in raw?raw.agent:raw) as null|{id:string;workspaceId?:string;cwd?:string;archivedAt?:unknown;status?:string;activeTurn?:{startedAt?:unknown}|null;pendingPermissions?:unknown[];attentionTimestamp?:unknown;attentionReason?:unknown;lastUserMessageAt?:string|null};
  if(!snapshot||snapshot.id!==a.id||snapshot.workspaceId!==a.workspaceId||snapshot.cwd!==a.cwd||(!allowArchived&&snapshot.archivedAt))throw Error(tr("原会话的位置已变化，请打开原会话核对。"));
  return {ref,snapshot};
 }
 async function verifyMissedCompletion(t:Task){
  const p=t.place;
  if(!p||!t.agentId||!canFinishTracked(t))return false;
  const a={serverId:p.serverId,id:t.agentId,workspaceId:p.workspaceId,cwd:p.directory,title:t.title,status:'',needsInput:false};
  const {ref,snapshot:s}=await readSession(a);
  if(s.status!=='idle'||isActive(s))return false;
  const native=snapshotEnd(s);
  if(t.nativeFollowupAt){
   if(!readyForReview(t,{...a,status:s.status,lastUserMessageAt:s.lastUserMessageAt},native))return false;
  }else{
   const observed=ends[sessionKey(a.serverId,a.id)]??readEndMarkers(Date.now())[sessionKey(a.serverId,a.id)];
   if((observed&&observed.kind!=='completed'&&!markerIsStale(s,observed))||s.attentionReason==='error'||s.attentionReason==='canceled')return false;
   if(!await readCompletedDispatch(t,ref.timeline,native?.kind==='completed'?native.seenAt:undefined,
    Array.isArray(s.pendingPermissions)&&s.pendingPermissions.length===0))return false;
  }
  const {snapshot:fresh}=await readSession(a);
  return fresh.status==='idle'&&!isActive(fresh)&&fresh.lastUserMessageAt===s.lastUserMessageAt&&
   fresh.attentionTimestamp===s.attentionTimestamp&&fresh.attentionReason===s.attentionReason;
 }
 async function reviewAfterUserCheck(t:Task){
  if(t.state!=='running'||!t.tag&&trackingView(t)?.status!=='project-checkpoint')throw Error(tr("当前任务没有可确认的派工或项目记录。"));
  if(t.tag&&!canFinishTracked(t))throw Error(tr("没有可确认的本轮记录，未移到待验收。"));
  const session=taskSession(t);
  if(!session)throw Error(tr("没有核实到原会话。"));
  const {snapshot:s}=await readSession(session);
  if(s.status!=='idle'||isActive(s))throw Error(tr("原会话不是空闲状态，或仍有待处理请求，未移动任务。"));
  const exactEnd=snapshotEnd(s);
  const observed=ends[sessionKey(session.serverId,session.id)];
  if(exactEnd?.kind==='failed'||(observed&&observed.kind!=='completed'&&!markerIsStale(s,observed)))throw Error(tr("原会话记录为失败或取消，未移动任务。"));
  await saveTask(flagForReview(t));
  setConfirmManualReview('');
  setNotice(tr("已按你的确认移到待我验收，未发送消息或标记验收通过。"));
 }
 async function archiveAfterFailure(t:Task){
  const p=t.place;
  if(t.state!=='running'||!p||!t.agentId)throw Error(tr("没有可核实的原会话，未归档。"));
  // Updating the board does not reopen or mutate the original Paseo session.
  const {snapshot}=await readSession({serverId:p.serverId,id:t.agentId,workspaceId:p.workspaceId,cwd:p.directory,title:t.title,status:'',needsInput:false},{allowArchived:true});
  if(needsUserAction(snapshot))throw Error(tr("原会话还有请求待处理，未归档。"));
  await save({...board,tasks:archiveFailedTask(board.tasks,t,snapshot)});
  setConfirmFailedArchive('');setSelected('');closeConversation();
  setNotice(tr("已按未验收归档。原会话保留，下游未解锁。"));
 }
 async function refreshTaskStatus(t:Task){
  const p=t.place;
  if(!p||!t.agentId)throw Error(tr("任务没有确认过的会话回执。"));
  if(!live(p.serverId))throw Error(tr("目标主机离线：")+hostLabel(p.serverId)+tr("。无法读取会话。"));
  const a={serverId:p.serverId,id:t.agentId,workspaceId:p.workspaceId,cwd:p.directory,title:t.title,status:'',needsInput:false};
  const {snapshot:s}=await readSession(a);
  const active=isActive({status:s.status,activeTurn:s.activeTurn,pendingPermissions:s.pendingPermissions});
  const session={...a,status:s.status??'',needsInput:needsUserAction(s),lastUserMessageAt:s.lastUserMessageAt};
  const key=sessionKey(p.serverId,t.agentId),known=ends[key]??readEndMarkers(Date.now())[key],native=snapshotEnd({...s,status:s.status});
  const end=known&&!markerIsStale(s,known)&&(!native||known.seenAt>=native.seenAt)?known:native;
  if(!active&&(checkpointEnded(t,session,native)||canFinishTracked(t)&&(readyForReview(t,session,end)||await verifyMissedCompletion(t)))){
   await saveTask(flagForReview(t,end?.kind==='completed'?end.seenAt:undefined));
   setNotice(tr("已核实这轮会话结束，任务移到待我验收。请在原会话检查交付。"));
   return;
  }
  setRunStatus(session.needsInput?tr("需要你操作"):active?tr("仍在执行"):end?.kind==='failed'?tr("本轮失败"):end?.kind==='canceled'?tr("本轮已取消"):session.status==='idle'?tr("空闲，暂无可核实的本次完成记录"):session.status?sessionStatusLabel(session.status):tr("未返回状态"));
 }
 async function readQuestions(a:LiveSession){
  const {ref,snapshot}=await readSession(a);
  return {ref,requests:questionRequests(snapshot.pendingPermissions)};
 }
 function conversationKey(a:LiveSession){return JSON.stringify([a.serverId,a.id,a.workspaceId,a.cwd]);}
 function cacheConversation(key:string,page:ConversationPreview){
  const rows=conversationCache.current;
  rows.delete(key);
  if(page.messages.length)rows.set(key,{...page,messages:page.messages.slice(-48)});
  rememberLocalConversation(proposalHost?.id,key,page);
  while(rows.size>12)rows.delete(rows.keys().next().value!);
 }
 function closeConversation(){setAnswerBox(undefined);setAnswerDraft(undefined);setAnswerStatus('');conversationTicket.current++;shownReceipt.current=undefined;conversationFlight.current=null;setConversation(undefined);setSelectedLive(undefined);setShowHistory(false);setFoldReplies(false);setOpenTurns({});}
 function taskSession(t:Task):LiveSession|undefined{
  const p=t.place;
  if(p&&t.agentId)return {serverId:p.serverId,id:t.agentId,workspaceId:p.workspaceId,cwd:p.directory,title:t.title,status:'',needsInput:false};
 }
 function nativeTracking(t:Task){
  if(t.runTracking?.mode!=='batch')return;
  const a=taskSession(t);
  if(!a||!live(a.serverId))return;
  const key=conversationKey(a),native=selectedLive;
  if(!native||native.key!==key||Date.now()-native.checkedAt>75000)return;
  const c=conversation?.key===key&&!conversation.localOnly&&!conversation.refreshError&&conversation.status==='ready'?conversation.page:undefined;
  const latest=c?.messages.at(-1);
  const report=latest?.role==='assistant'?latest.text.trim():undefined;
  const label=native.needsInput?tr("等你操作"):native.active?tr("正在运行"):
   native.end?endLabel(native.end):native.status==='idle'?tr("当前空闲"):native.status==='error'?tr("会话报错"):tr("已连接");
  return {label,checkedAt:native.checkedAt,latestReport:report&&report.length>400?report.slice(0,400)+tr("…（全文见上方原对话）"):report};
 }
 function loadConversation(a:LiveSession,older?:ConversationCursor,automatic=false){
  if(!live(a.serverId)||!a.workspaceId||!a.cwd)return;
  const key=conversationKey(a),ticket=conversationTicket.current;
  const noticeKey=sessionKey(a.serverId,a.id);
  const marker=unreadEvents.current.get(noticeKey);
  if(conversationFlight.current)return;
  const flight={key,ticket};conversationFlight.current=flight;
  if(older)setConversation(v=>v?.key===key?{...v,paging:true,pageError:false}:v);
  else setConversation(v=>{
   const cached=conversationCache.current.get(key);
   return v?.key===key&&v.page?{...v,refreshing:true,refreshError:false}:cached?
    {key,status:'ready',page:cached,refreshing:true}:(()=>{
     const local=readLocalConversation(proposalHost?.id,key);
     return local?{key,status:'ready',page:local,localOnly:true,refreshing:true}:{key,status:'loading'};
    })();
  });
  void (async()=>{
   let snapshot:ConversationSnapshot|undefined;
   function updateStatus(next:ConversationSnapshot){
    if(ticket!==conversationTicket.current)return;
    setSelectedLive({key,status:next.status??'',needsInput:needsUserAction(next),active:isActive({status:next.status,activeTurn:next.activeTurn,pendingPermissions:next.pendingPermissions,archivedAt:next.archivedAt}),questions:questionRequests(next.pendingPermissions),checkedAt:Date.now(),end:snapshotEnd(next)});
   }
   try{
    const ref=getPaseoClient(a.serverId).agents.ref(a.id);
    const page=await readConversationPreview({agentId:a.id,workspaceId:a.workspaceId,cwd:a.cwd},ref.timeline,older,next=>{
     snapshot=next;
     if(typeof next.status==='string')updateStatus(next);
     if(!Array.isArray(next.pendingPermissions)||typeof next.status!=='string'){
      // Old daemons may omit status or permissions from the timeline. Do not make text wait.
      void readSession(a).then(({snapshot:live})=>updateStatus(live as ConversationSnapshot)).catch(()=>{});
     }
    },rawPage=>{
     if(ticket!==conversationTicket.current)return;
     const current=latestSettings.current;
     const candidate=current.status==='ready'?current.values.board.tasks.find(t=>t.id===currentReplyTarget.current.taskId):undefined;
     const session=candidate&&taskSession(candidate);
     shownReceipt.current=candidate?.tag&&session&&conversationKey(session)===key&&dispatchReceiptOnPage(candidate,rawPage)?
      {key,tag:candidate.tag,checkedAt:Date.now()}:undefined;
    });
    if(!older&&ticket===conversationTicket.current){
     const cached=conversationCache.current.get(key);
     cacheConversation(key,mergeConversation(cached,page,false));
    }
    if(ticket===conversationTicket.current)setConversation(v=>{
     const prior=v?.key===key&&!v.localOnly?v.page:undefined;
     if(older&&prior&&prior.epoch!==page.epoch)return {...v!,paging:false,pageError:true};
     const last=page.messages.at(-1);
     const visibleAck=!older&&last?.role==='assistant'&&last.seq!==undefined&&
      (!marker||(marker.seq!==undefined&&(last.seqEnd??last.seq)>=marker.seq&&(!marker.epoch||marker.epoch===page.epoch)))&&
      (Boolean(marker)||Boolean(page.epoch&&!replyWasSeen(key,{epoch:page.epoch,seq:last.seqEnd??last.seq})))&&!needsUserAction(snapshot??{})&&snapshot?.status!=='error'?
      {seq:last.seq,marker,ticket}:undefined;
     return {key,status:'ready',page:mergeConversation(prior,page,!!older),visibleAck,historyReset:v?.historyReset||Boolean(prior&&prior.epoch!==page.epoch)};
    });
   }catch{if(ticket===conversationTicket.current){
    setConversation(v=>v?.key===key&&v.page?{...v,paging:false,refreshing:false,...(older?{pageError:true}:!automatic?{refreshError:true}:{})}:{key,status:'error'});
   }}finally{if(conversationFlight.current===flight)conversationFlight.current=null;}
  })();
 }
 function conversationSection(a:LiveSession,composer?:ReactNode){
  const key=conversationKey(a),cached=conversationCache.current.get(key);
  const localPage=conversation?.key!==key&&!cached?readLocalConversation(proposalHost?.id,key):undefined;
  const value:typeof conversation=conversation?.key===key?conversation:cached?{key,status:'ready',page:cached}:
   localPage?{key,status:'ready',page:localPage,localOnly:true}:undefined;
  const listed=sessionMeta.current.get(sessionKey(a.serverId,a.id));
  const local=listed&&conversationKey(listed)===key?listed:undefined;
  const activity=selectedLive?.key===key?selectedLive:local?.status?{status:local.status,needsInput:local.needsInput,active:isActive(local)}:undefined;
  const turns=conversationTurns(value?.page?.messages??[]);
  const latest=Math.max(0,turns.findIndex(t=>t.replies.length>0));
  const order=turns.map((_,i)=>i).filter(i=>i!==latest);
  const disabled=!live(a.serverId)||!a.workspaceId||!a.cwd;
  const ack=!disabled&&value?.status==='ready'&&!value.refreshError?value.visibleAck:undefined;
  const acknowledge=ack?()=>{
   const noticeKey=sessionKey(a.serverId,a.id);
   if(ack.ticket!==conversationTicket.current||unreadEvents.current.get(noticeKey)!==ack.marker)return;
   if(value?.page?.epoch)rememberReplyRead(key,{epoch:value.page.epoch,seq:value.page.messages.at(-1)?.seqEnd??ack.seq});
   markReplyRead(a);
  }:undefined;

  const md=(source:string)=><MessageMarkdown source={source} fg={fg} muted={muted} border={border} surface={surface2} imageScope={!disabled?{serverId:a.serverId,agentId:a.id,workspaceId:a.workspaceId,cwd:a.cwd}:undefined} openOriginal={!disabled&&navigation?()=>{void act(()=>navigation.openAgent({serverId:a.serverId,agentId:a.id}));}:undefined}/>;
  const renderTurn=(i:number)=>{
   const turn=turns[i],turnKey=`${value?.page?.epoch??''}:${turn.key}`,expanded=openTurns[turnKey]??i===latest;
   const topic=turn.request?.replace(/\s+/g,' ').slice(0,70)??tr("前文不在当前页");
   return <View key={turnKey} style={{...box,padding:14,...(i===latest?{borderColor:tintSurface(border,laneColors.running,0.55)}:{})}}>
    {foldHeader((i===latest?tr("最新一轮"):topic)+(expanded?tr("收起"):tr("展开")),txt(i===latest?tr("最新一轮"):topic,'700',14),expanded,()=>setOpenTurns(x=>({...x,[turnKey]:!expanded})))}
    {expanded?<View style={{gap:10}}>
     {i===latest&&turn.replies.length?null:turn.request?<View style={{...box,backgroundColor:surface2}}>
      {txt(tr("你"),'700',12,true)}{md(turn.request)}
     </View>:null}
     {turn.replies.length?(i===latest?[...turn.replies].reverse():turn.replies).map((reply,j)=><VisibleReply key={j} onVisible={i===latest&&j===0?acknowledge:undefined}><View style={{gap:4}}>{txt('Agent','700',12,true)}{md(reply)}</View></VisibleReply>):
      txt(tr("这一轮还没有文本回复。"),'400',12,true)}
     {i===latest&&turn.replies.length&&turn.request?<View style={{...box,backgroundColor:surface2}}>
      {txt(tr("这一轮你问的是"),'700',12,true)}{md(turn.request)}
     </View>:null}
    </View>:null}
   </View>;
  };
  const cursor=value?.page?.older;
  return detailPanel('conversation',tr("会话回复"),<>
   {!disabled&&activity?txt(tr("会话状态：")+(activity.needsInput?tr("需要你操作"):activity.active?tr("仍在执行"):activity.status==='idle'?tr("空闲"):activity.status?sessionStatusLabel(activity.status):tr("未返回状态")),'400',13,true):null}
   {value?.localOnly?txt(tr("显示本机缓存，尚未同步最新回复。"),'400',13,true):disabled&&value?.page?txt(tr("暂时离线，显示上次读取的回复。"),'400',13,true):null}
   {!value&&disabled?txt(tr("原主机离线或工作区不可用，暂时读不到会话。"),'400',13,true):null}
   {!value&&!disabled?btn(tr("读取会话回复"),()=>loadConversation(a)):null}
   {value?.status==='loading'?txt(tr("正在读取最新回复…"),'400',13,true):null}
   {value?.status==='error'?txt(tr("读取会话失败，可刷新回复或打开原会话。"),'400',13,true):null}
   {value?.refreshError&&!value.localOnly?txt(tr("刷新失败，仍显示上次读取的回复。"),'400',13,true):null}
   {value?.historyReset?txt(tr("原会话历史已重建，仅显示新时间线。"),'400',13,true):null}
   {value?.page?.messages.some(m=>m.breakBefore)?txt(tr("部分中间消息未加载，可在原会话查看。"),'400',13,true):null}
   {value?.status==='ready'&&!turns.length?txt(tr("暂未读到文本回复。"),'400',13,true):null}
   {!foldReplies&&turns.length?renderTurn(latest):null}
   {!foldReplies&&turns[latest]?.replies.some(r=>r.length>1500||r.split('\n').length>20)?icon(tr("收起会话回复"),'⌃',()=>setFoldReplies(true),true):null}
   {composer}
   {!foldReplies&&(order.length||value?.page?.hasMore)?foldHeader(showHistory?tr("收起对话历史"):tr("展开对话历史"),txt(tr("对话历史"),'600',13),showHistory,()=>setShowHistory(x=>!x),{chrome:true}):null}
   {!foldReplies&&showHistory?<>
    {order.map(renderTurn)}
    {cursor?btn(value?.paging?tr("读取中…"):tr("加载更早对话"),()=>loadConversation(a,cursor),disabled||value?.paging||value?.refreshing):null}
    {value?.pageError?txt(tr("更早的记录未读取成功，已保留当前内容。"),'400',12,true):null}
    {value?.page?.hasMore&&!cursor?txt(tr("更早的记录可在原会话查看。"),'400',12,true):null}
   </>:null}
  </>,{},<View testID="conversation-toolbar" style={{...headingRow,justifyContent:'flex-end',alignSelf:'center',gap:6,flexShrink:0}}>{icon(tr("刷新回复"),'↻',()=>loadConversation(a),undefined,disabled||value?.status==='loading'||value?.paging||value?.refreshing)}{icon(foldReplies?tr("展开会话回复"):tr("折叠会话回复"),foldReplies?'⌄':'⌃',()=>setFoldReplies(x=>!x),!foldReplies)}</View>);
 }
 function parkedKey(a:LiveSession){return 'session:'+conversationKey(a);}
 function minimizeDetail(){
  if(busy||(!task&&!viewSession))return;
  const session=viewSession, dialog=session?tr("已有 Paseo 会话"):tr("任务详情");
  const key=session?parkedKey(session):'task:'+task!.id;
  const a=session||(task&&taskSession(task));
  const reply=session?followup:reworkDraft;
  const sending=a&&backgroundRef.current[conversationKey(a)]?.state==='pending';
  const tab:ParkedDetail={taskId:session?undefined:task?.id,session,title:session?.title??task!.title,full:detailFull,history:showHistory,
   folded:foldReplies,turns:openTurns,actions:session?sessionActionsOpen:taskActionsOpen,details:taskDetailsOpen,tracking:trackingOpen,
   evidence,reply:sending?undefined:reply,geometry:dialogRects[dialog]};
  setParked(prev=>({...prev,[key]:tab}));dialogGesture.current=null;setSelected('');setViewSession(undefined);
  setDeleteConfirm(undefined);setConfirmManualReview('');setConfirmFailedArchive('');setNotice('');closePopup();closeConversation();
 }
 function dropParked(key:string){
  setParked(prev=>{const next={...prev};delete next[key];return next;});
 }
 function restoreParked(key:string){
  const tab=parked[key];
  if(!tab||busy||draft||roleDraft||purge||presetDeleteConfirm)return;
  const current=tab.taskId?board.tasks.find(t=>t.id===tab.taskId):undefined;
  dropParked(key);
  if(!current&&!tab.session){setNotice(tr("这张任务卡已不存在。"));return;}
  closeConversation();closePopup();setNotice('');setCardMenu('');
  setDeleteConfirm(undefined);setConfirmManualReview('');setConfirmFailedArchive('');
  setViewSession(tab.session);setSelected(current?.id??'');setDetailFull(tab.full);
  const type=tab.session?tr("已有 Paseo 会话"):tr("任务详情");
  setDialogRects(prev=>{const next={...prev};if(tab.geometry)next[type]=tab.geometry;else delete next[type];return next;});
  setShowHistory(tab.history);setFoldReplies(tab.folded);setOpenTurns(tab.turns);
  setTaskActionsOpen(tab.actions);setSessionActionsOpen(tab.actions);setTaskDetailsOpen(tab.details);setTrackingOpen(tab.tracking);
  setEvidence(tab.evidence);setRunStatus('');setClaimReleased('');setSessionTitleExpanded(false);
  setFollowup(tab.session?tab.reply??'':'');setReworkDraft(tab.session?undefined:tab.reply);
 }
 function openSession(a:LiveSession){
  if(parked[parkedKey(a)]){restoreParked(parkedKey(a));return;}
  setDetailFull(false);setNotice('');setSelected('');setFollowup('');setSessionTitleExpanded(false);setSessionActionsOpen(true);closeConversation();setViewSession(a);
 }
 function putBackground(key:string,reply?:BackgroundReply){
  const all={...backgroundRef.current};
  if(reply)all[key]=reply;else delete all[key];
  backgroundRef.current=all;
  setBackgroundReplies(all);
 }
 function replyBlocked(a:LiveSession){
  // Also serialize the same host+agent if its workspace changed meanwhile.
  return Object.values(backgroundRef.current).some(r=>{
   if(r.session.serverId!==a.serverId||r.session.id!==a.id||r.state==='failed')return false;
   if(r.state==='pending'||!r.taskId)return true;
   const liveSettings=latestSettings.current;
   return liveSettings.status!=='ready'||liveSettings.values.board.tasks.some(t=>t.id===r.taskId&&t.state==='starting');
  });
 }
 function sendFollowup(a:LiveSession){startBackgroundReply(a,followup);}
 function sendTaskReply(t:Task,message:string,batch?:Extract<Tracking,{mode:'batch'}>){
  const a=taskSession(t);
  if(a)startBackgroundReply(a,message,t,batch);
 }
 function startBackgroundReply(a:LiveSession,draftText:string,t?:Task,batch?:Extract<Tracking,{mode:'batch'}>,scheduled?:TaskSchedule){
  const message=draftText.trim(),key=conversationKey(a);
  if(!message||lock.current||replyBlocked(a))return;
  if(!scheduled)setNotice('');
  const item:BackgroundReply={session:a,taskId:t?.id,batch:!!batch,text:draftText,state:'pending'};
  putBackground(key,item);
  return (async()=>{
   let attempted=false, tag:string|undefined;
   try{
    if(t?.runTracking?.mode==='scheduled'&&!batch)throw Error(tr("此卡只读跟踪定时任务，未发送。"));
    const {ref,snapshot}=await readSession(a);
    if(snapshot.status!=='idle'||snapshot.activeTurn||!Array.isArray(snapshot.pendingPermissions)||snapshot.pendingPermissions.length)
     throw Error(tr("原会话不是空闲状态，或还有待处理请求。未发送。"));
    const messageId=globalThis.crypto?.randomUUID?.();
    if(!messageId)throw Error(tr("此客户端无法生成消息编号，未发送。"));
    if(t){
     const latest=latestSettings.current;
     if(latest.status!=='ready')throw Error(tr("看板暂不可读，未发送。"));
     tag=uid(t.id);
     const board=latest.values.board,current=board.tasks.find(x=>x.id===t.id);
     if(batch&&(!current||current.archivedAt||!['running','review'].includes(current.state)||
      JSON.stringify(current.runTracking??null)!==JSON.stringify(t.runTracking??null)))
      throw Error(tr("分批设置已变化，请重新打开任务。未启动。"));
     const reserved=reserveRework(board.tasks,t,tag);
     if(batch)reserved.runTracking=batch;
     if(scheduled){
      if(!current||!scheduleMatches(current,scheduled)||!sameSchedule(current.schedule,scheduled)||Date.now()>=scheduled.nextAt+timeWindow)
       throw Error(tr("定时检查已变化或错过时段，未发送。"));
      reserved.schedule=consumeSlot(scheduled,scheduled.nextAt,'reserved',reserved.rev,Date.now());
     }
     if(!await latest.save(settingsPayload({...latest.values,board:{...board,tasks:replace(board.tasks,reserved)}}),latest.revision))
      throw Error(tr("未确认保存派工记录，回复未发送。请先刷新看板。"));
    }
    const sendAt=Date.now();
    attempted=true;
    await ref.send(t?'['+tag+tr("]\n请继续同一任务「")+t.title+tr("」，处理下面这条回复。仍以原任务范围和权限为准。\n\n")+message:message,{messageId});
    if(t)setResults(prev=>({...prev,[t.id]:{tag:tag!,agentId:a.id}}));
    else{
     const k=sessionKey(a.serverId,a.id),end=readEndMarkers(Date.now())[k];
     // A short turn can complete before its send receipt. Keep the new review marker.
     if(!end||end.seenAt<sendAt){
      noteStart(sessionMeta.current.get(k)??a);
      supersedeStandalone(k,true);
     }
    }
    const target=currentReplyTarget.current;
    if(t&&target.taskId===t.id&&!batch)setReworkDraft(prev=>prev===draftText?undefined:prev);
    if(!t&&target.session&&conversationKey(target.session)===key)setFollowup(prev=>prev===draftText?'':prev);
    putBackground(key);
   }catch(e){
    const detail=attempted?(t?tr("未确认回复是否发送。请到原对话核对 ")+tag+tr("，不要重复发送。"):tr("未确认是否发出，请到原会话核对，不要重发。")):
      (e instanceof Error?e.message:tr("发送前检查失败，回复未发送。"));
    putBackground(key,{...item,state:attempted?'uncertain':'failed',detail});
   }finally{if(attempted)setRefreshSeq(x=>x+1);}
  })();
 }
 function restoreBackground(key:string,r:BackgroundReply){
  if(backgroundRef.current[key]!==r||r.state!=='failed')return;
  if(r.taskId){
   const board=latestSettings.current;
   if(board.status!=='ready')return;
   const t=board.values.board.tasks.find(x=>x.id===r.taskId);
   const a=t&&taskSession(t);
   if(!t||!a||conversationKey(a)!==key)return;
   setScreen(t.archivedAt?'archive':'board');setViewSession(undefined);select(t);setReworkDraft(r.text);
  }else{openSession(r.session);setFollowup(r.text);}
  putBackground(key);
 }
 function inlineQuestions(session:LiveSession){
  const k=conversationKey(session);
  const manual=answerBox&&conversationKey(answerBox.session)===k?answerBox:undefined;
  const checked=selectedLive?.key===k?selectedLive:undefined;
  if(!manual&&!checked?.needsInput)return null;
  const requests=checked?checked.questions:manual?.requests??[];
  return <View style={box} testID="inline-agent-questions">
    {txt(tr("Agent 等你回答"),'700',16)}
    {txt(session.title,'700',15)}
    {txt(locationText(session.serverId,session.workspaceId,session.cwd),'400',12,true)}
    {answerStatus?txt(answerStatus,'600',13):null}
    {!requests.length?txt(tr("没有可在此回答的结构化问题。工具授权、计划确认或其他提示请在原会话处理。"),'400',13,true):null}
    {(()=>{
     const a=session,request=requests.find(r=>!repliedRequests.current.has(JSON.stringify([a.serverId,a.id,r.id])));
     if(!request)return requests.length?txt(tr("当前问题的回复已尝试发送，等待原会话确认。"),'400',13,true):null;
     const draftKey=JSON.stringify([conversationKey(a),request]);
     const values=answerDraft?.key===draftKey?answerDraft.values:{};
     return <>
      {request.questions.map(q=>{
       const current=Object.hasOwn(values,q.header)?values[q.header]:{choices:[],text:''};
       const update=(x:typeof current)=>setAnswerDraft(prev=>({key:draftKey,values:{...(prev?.key===draftKey?prev.values:{}),[q.header]:x}}));
       return <View key={q.header} style={lane}>
        {txt(q.header,'700',14)}{txt(q.prompt)}
        {q.options.map(o=><View key={o.label}>
         {btn(o.label,()=>update({choices:q.multiple?(current.choices.includes(o.label)?current.choices.filter(x=>x!==o.label):[...current.choices,o.label]):[o.label],text:q.multiple?current.text:''}),busy,current.choices.includes(o.label))}
         {o.description?txt(o.description,'400',12,true):null}
        </View>)}
        {q.allowOther?input(q.header+tr(" · 自填答案"),current.text,x=>update({choices:q.multiple?current.choices:[],text:x}),3000,true):null}
       </View>;
      })}
      {btn(tr("提交回答"),()=>{void act(async()=>{
       const answers=encodeAnswers(request,values);
       if(!answers)throw Error(tr("请完成每道题；多选的自填项不要用逗号。"));
       const key=JSON.stringify([a.serverId,a.id,request.id]);
       if(repliedRequests.current.has(key))return;
       const {ref,requests}=await readQuestions(a);
       const fresh=requests.find(r=>r.id===request.id);
       if(!fresh||JSON.stringify(fresh)!==JSON.stringify(request))throw Error(tr("问题已变化或已处理，未发送。请重新读取问题。"));
       repliedRequests.current.add(key);setAnswerDraft(undefined);
       try{
        await ref.respondToPermission({requestId:fresh.id,response:{behavior:'allow',updatedInput:{answers}}});
        setAnswerStatus(tr("回答已发送，等待原会话确认。"));
       }catch{setAnswerStatus(tr("未确认回答是否发送。请到原会话核对，不要重复提交。"));}
       setRefreshSeq(x=>x+1);
      });},busy||!encodeAnswers(request,values))}
     </>;
    })()}
    <View style={row}>{btn(tr("重新读取问题"),()=>openQuestions(session),busy)}
     {navigation?btn(tr("去原会话处理"),()=>{void act(()=>navigation.openAgent({serverId:session.serverId,agentId:session.id}))},busy):null}</View>
  </View>;
 }
 function openQuestions(a:LiveSession){
  setAnswerDraft(undefined);setAnswerStatus('');void act(async()=>{
   const {requests}=await readQuestions(a);
   setSelectedLive(prev=>prev?.key===conversationKey(a)?{...prev,questions:requests}:prev);
   setAnswerBox({session:a,requests});
  });
 }
 async function findResume(t:Task,agentId:string){
  const p=t.place!;
  const ref=getPaseoClient(p.serverId).agents.ref(agentId);
  const raw=await ref.refresh();
  const a=raw&&('agent' in raw?raw.agent:raw) as null|{id:string;workspaceId?:string;cwd?:string;status:string;updatedAt?:string;activeTurn?:unknown;pendingPermissions?:unknown[];archivedAt?:unknown;provider?:string;model?:string;thinkingOptionId?:string;effectiveThinkingOptionId?:string};
  if(!a||a.id!==agentId||a.workspaceId!==p.workspaceId||a.cwd!==p.directory||a.archivedAt||a.status!=='idle'||a.activeTurn||!Array.isArray(a.pendingPermissions)||a.pendingPermissions.length||!a.updatedAt)
   throw Error(tr("无法确认原会话空闲且仍在同一工作区。未发送，也未新开 Agent。"));
  return {ref,a,updatedAt:a.updatedAt};
 }
 async function dispatch(t:Task,fromBacklog?:Task,newDraft=false,batch?:Extract<Tracking,{mode:'batch'}>,scheduled?:TaskSchedule){
  const p=t.place;
  const model=taskModel(t);
  if(!p||!live(p.serverId))throw Error(tr("原目标主机不可用，不改派。"));
  const attachmentInput=await readTaskOptions(t.attachments);
  const tag=uid(t.id);
  let approvalRows=board.tasks;
  if(fromBacklog){
   const saved=board.tasks.find(x=>x.id===fromBacklog.id);
   if(!saved||saved.id!==t.id||saved.state!=='backlog'||stamp(saved)!==stamp(fromBacklog)||saved.tag||saved.agentId||saved.approval||
    saved.id.startsWith('PROPOSAL-')||t.rev!==saved.rev+1)throw Error(tr("这张待安排卡已变化，未启动。请重新打开核对。"));
   // Only a local candidate changes state here. The original board revision is
   // still committed through the existing CAS reservation before any agent call.
   approvalRows=replace(board.tasks,t);
  }
  if(newDraft){
   if(fromBacklog||board.tasks.some(x=>x.id===t.id)||t.rev!==1||t.id.startsWith('PROPOSAL-'))throw Error(tr("这张草稿已变化，未启动。"));
   approvalRows=replace(board.tasks,t);
  }
  const reserved=approveAndReserve(approvalRows,t,tag);
  if(batch)reserved.runTracking=batch;
  if(reserved.schedule?.kind==='start')reserved.schedule=undefined;
  if(t.sourceSession&&t.sessionMode!=='continue'){
   const {agentId,place}=t.sourceSession;
   if(!live(place.serverId))throw Error(tr("上游会话主机离线，未启动。"));
   await findResume({...t,place},agentId);
  }
  const ws=getPaseoClient(p.serverId).workspaces.ref(p.workspaceId);
  const actual=await ws.refresh();
  if(!actual||actual.id!==p.workspaceId||workspaceDirectory(actual)!==p.directory||(p.projectId&&actual.projectId!==p.projectId)||actual.archivedAt||actual.status==='archived')throw Error(tr("目标工作区已变化、归档或不可用，未启动。"));
  function reserveSchedule(){
   if(!scheduled)return;
   const latest=latestSettings.current,original=fromBacklog??t;
   const current=latest.status==='ready'?latest.values.board.tasks.find(x=>x.id===original.id):undefined;
   if(!current||!sameSchedule(current.schedule,scheduled)||!scheduleMatches(current,scheduled)||
     settings.status!=='ready'||latest.status!=='ready'||latest.revision!==settings.revision||Date.now()>=scheduled.nextAt+timeWindow)
    throw Error(tr("定时启动已变化或错过时段，未启动。"));
   reserved.schedule=consumeSlot(scheduled,scheduled.nextAt,'reserved',reserved.rev,Date.now());
  }
  if(t.sessionMode==='continue'&&t.resumeId){
   const target=await findResume(t,t.resumeId);
   if(target.updatedAt!==t.resumeUpdatedAt)throw Error(tr("上游会话自提交以来有变动，请重新提交确认。未发送消息。"));
   const messageId=globalThis.crypto?.randomUUID?.();
   if(!messageId)throw Error(tr("此客户端无法生成消息编号，未发送。"));
   reserveSchedule();await saveTask(reserved);
   try{
    await target.ref.send('['+tag+']\n'+agentPrompt(reserved),{messageId,...attachmentInput});
    setResults(prev=>({...prev,[t.id]:{tag,agentId:t.resumeId!}}));
    setNotice(tr("原会话已接收发送请求，正在保存回执。执行状态以原会话为准。"));
    return true;
   }catch{setNotice(tr("续聊结果未确认。请在原会话核对 ")+tag+tr("，不要再发一次。"));return false;}
  }
  const option=(await discover(p.serverId,p.directory)).find(m=>m.id===model);
  if(!option)throw Error(tr("目标主机不提供这个模型，请修改这张卡并重新提交审批。"));
  const config=launchModel(option,taskEffort(t));
  reserveSchedule();await saveTask(reserved);
  try {
   const a=await ws.agents.create({config,title:t.title.trim(),prompt:'['+tag+']\n'+agentPrompt(reserved),...attachmentInput,labels:{'handoff-run':tag,'handoff-task':t.id}});
   setResults(prev=>({...prev,[t.id]:{tag,agentId:a.id}}));
   setNotice(tr("会话已创建，正在保存回执。"));
   return true;
  }catch{setNotice(tr("启动结果未确认。请在原工作区按任务主题找会话，在首条消息核对启动编号 ")+tag+tr("，不要重复启动。"));return false;}
 }
 function verifyBatchStart(t:Task){
  const a=taskSession(t),tag=t.tag;
  if(!a||t.state!=='starting'||!t.rework||t.runTracking?.mode!=='batch'||!tag||receiptChecks.current.has(tag))return;
  const pending=backgroundRef.current[conversationKey(a)];
  if(pending?.state==='pending'){setCheckNotes(prev=>({...prev,[t.id]:tr("上一轮仍在发送，请等回执，不要重复启动。")}));return;}
  receiptChecks.current.add(tag);setChecking(prev=>({...prev,[t.id]:true}));setCheckNotes(prev=>({...prev,[t.id]:''}));
  void finishStartupReceipt(t,a,tag).then(
   message=>setCheckNotes(prev=>({...prev,[t.id]:message})),
   error=>setCheckNotes(prev=>({...prev,[t.id]:error instanceof Error?localizedDiagnostic(error.message):tr("核对失败，未重发。")}))
  ).finally(()=>{receiptChecks.current.delete(tag);setChecking(prev=>({...prev,[t.id]:false}));});
 }
 async function finishStartupReceipt(t:Task,a:LiveSession,tag:string){
  const key=conversationKey(a),proof=shownReceipt.current;
  let confirmed=proof?.key===key&&proof.tag===tag&&Date.now()-proof.checkedAt<75000;
  if(!confirmed){
   const ref=getPaseoClient(a.serverId).agents.ref(a.id);
   try{confirmed=await readDispatchReceipt(t,ref.timeline);}
   catch{throw Error(tr("无法读取原会话，未改变任务状态，也未重发。"));}
  }
  if(!confirmed)throw Error(tr("原会话里还没核对到这次消息。为避免重跑，未解锁也未重发。"));
  const latest=latestSettings.current;
  if(latest.status!=='ready')throw Error(tr("核对到了原会话，但暂时不能保存看板。"));
  const latestBoard=latest.values.board;
  const current=latestBoard.tasks.find(x=>x.id===t.id);
  const latestSession=current&&taskSession(current);
  if(!current||current.state!=='starting'||current.tag!==tag||current.archivedAt||current.rev!==t.rev||!latestSession||conversationKey(latestSession)!==key)
   return tr("原卡已变化，未覆盖状态，也未重发。");
  if(!await latest.save(settingsPayload({...latest.values,board:{...latestBoard,tasks:replace(latestBoard.tasks,receipt(current,tag,a.id))}}),latest.revision))
   throw Error(tr("已核对原会话，但未能保存回执。没有重发。"));
  setRefreshSeq(x=>x+1);putBackground(key);
  return tr("已确认原会话收到消息，没有重发。");
 }
 function continueBatch(t:Task){
  if(t.state!=='review'||t.archivedAt||t.runTracking?.mode!=='batch'||canAcceptWhole(t))return;
  const message=batchRunPrompt(t.runTracking,trackingView(t),t.tag);
  if(message)sendTaskReply(t,message,t.runTracking);
  else setNotice(tr("没有可继续的批次，请核对本轮结果。"));
 }
 function saveAndStartBatch(t:Task,batch:Extract<Tracking,{mode:'batch'}>){
  const ref=taskSession(t);
  if(t.archivedAt||!t.place||!live(t.place.serverId)){setNotice(tr("目标主机不可用，未启动。"));return;}
  if(ref&&['running','review'].includes(t.state)){
   const message=batchRunPrompt(batch,trackingView(t),t.tag);
   if(!message){setNotice(tr("该清单已完成，没有可启动的批次。"));return;}
   sendTaskReply(t,message,batch);return;
  }
  void act(async()=>{
   if(t.state==='backlog'){await dispatch(revision(t,t,true),t,false,batch);return;}
   if(['pending','approved'].includes(t.state)){await dispatch(t,undefined,false,batch);return;}
   throw Error(tr("这张卡没有可启动的原会话或派工设置。未启动。"));
  });
 }
 async function saveSchedule(t:Task,s?:TaskSchedule){
  let success=false;
  await act(async()=>{
   const current=board.tasks.find(x=>x.id===t.id);
   if(!current||current.rev!==t.rev||!sameSchedule(current.schedule,t.schedule)||s&&!scheduleMatches(current,s))
    throw Error(tr("任务或定时设置已变化，请重新打开核对。"));
   await saveTask({...current,schedule:s});
   success=true;
   setNotice(s?tr("定时已保存。"):tr("定时已取消。"));
  });
  return success;
 }
 function select(t:Task){
  if(parked['task:'+t.id]){restoreParked('task:'+t.id);return;}
  setTrackingOpen(false);setTaskDetailsOpen(false);setTaskActionsOpen(t.state!=='review'&&t.state!=='done');setDetailFull(false);setCardMenu('');setDeleteConfirm(undefined);setSelected(t.id);setDraft(undefined);setEvidence(t.evidence??'');setRunStatus('');setClaimReleased('');setConfirmManualReview('');setConfirmFailedArchive('');setNotice('');setReworkDraft(undefined);closeConversation();
 }
 function edit(t:Task){
  setDraftScheduleTime(undefined);
  setDraft({...t,model:taskModel(t),effort:taskEffort(t),role:t.role?{...t.role,provider:'',effort:undefined}:undefined});setHost(t.place?.serverId??'');setPlaces([]);setNotice('');
  closePopup();setUpstreamOpen(false);resetModels();setHandoffPreview(undefined);
 }
 function chooseTaskFiles(t:Task){
  if(!canPickTaskFiles())return;
  const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.accept=attachmentAccept;
  picker.onchange=()=>{const files=Array.from(picker.files??[]);if(!files.length)return;void act(async()=>{
   const attachments=await cacheTaskFiles(t.attachments??[],files);
   setDraft(current=>current?.id===t.id?{...current,attachments}:current);
   setNotice('');
  });};
  picker.click();
 }
 function submissionBlocker(t:Task){
  if(!hasTaskBrief(t))return tr("请至少填写标题、任务内容，或添加附件。");
  if(t.sourceId&&!upstreamReady(board.tasks,t))return tr("先等上游验收；现在可以保存为待安排。");
  const upstream=resumeUpstream(board.tasks,t);
  const mode=t.links?.length?'continue':t.sessionMode??(upstream?'continue':'new');
  if(t.links?.length&&!linkedExecution(t))return t.links.length>1?tr("已有多个关联会话，请先选择用哪个继续；不会自动新开。"):tr("目标主机与原会话不一致；不会自动新开。");
  if(t.sourceSession&&(!live(t.sourceSession.place.serverId)||!standaloneSourceAvailable(board.tasks,t.id,t.sourceSession)))return tr("上游独立会话离线或已关联任务卡。请核对上游。");
  if((t.sourceId||t.sourceSession)&&mode==='new'&&!t.handoff.trim())return tr("请填写上游交接。");
  if(!t.place||!live(t.place.serverId))return tr("请选择在线工作区，或先保存为待安排。");
  if(mode==='continue'&&!upstream?.agentId)return tr("没有可续用的同工作区原会话，请核对目标或明确改成新开。");
  return '';
 }
 async function prepareDraftTask(draft:Task,submit:boolean){
  const resumable=resumeUpstream(board.tasks,draft);
  const draftMode=draft.links?.length?'continue':draft.sessionMode??(resumable?'continue':'new');
  let candidate={...draft,sessionMode:draft.links?.length?'continue':(draft.sourceId||draft.sourceSession)?draft.sessionMode:undefined,resumeId:undefined as string|undefined,resumeUpdatedAt:undefined as string|undefined};
  if(submit){
   const blocker=submissionBlocker(draft);if(blocker)throw Error(blocker);
   const p=draft.place!;
   if(draftMode==='continue'){
    if(!resumable?.agentId)throw Error(tr("没有可续用的同工作区原会话，请核对目标或明确改成新开。"));
    const {a,updatedAt}=await findResume(draft,resumable.agentId);
    candidate={...candidate,sessionMode:'continue',resumeId:a.id,resumeUpdatedAt:updatedAt,
     model:a.provider&&a.model?a.provider+'/'+a.model:taskModel(resumable),effort:a.thinkingOptionId??a.effectiveThinkingOptionId??taskEffort(resumable)};
   }else{
    const available=await discover(p.serverId,p.directory).catch(()=>{throw Error(tr("无法读取目标工作区的模型。请重试，或先保存为待安排。"));});
    const model=draft.model?available.find(m=>m.id===draft.model):available.find(m=>m.provider==='codex')??available[0];
    if(!model)throw Error(draft.model?tr("目标工作区没有所选模型。请重选，或切回自动选模型。"):tr("目标工作区未返回可用模型，可以先保存为待安排。"));
    launchModel(model,draft.effort);
    candidate={...candidate,sessionMode:(draft.sourceId||draft.sourceSession)?'new':undefined,model:model.id};
   }
  }
  if(!validUpstream(board.tasks,candidate.id,candidate.sourceId))throw Error(tr("不能关联自己、形成循环，或关联不存在的上游。"));
  return revision(candidate,board.tasks.find(x=>x.id===candidate.id),submit);
 }
 async function saveDraftTask(draft:Task,submit:boolean,scheduledTime?:string){
  const t=await prepareDraftTask(draft,submit);
  if(scheduledTime!==undefined){
   if(submit||board.tasks.some(row=>row.id===t.id)||!scheduleEligible(t,'start'))
    throw Error(tr("定时启动前请选择目标工作区；Agent 提案仍须人工批准。"));
   const nextAt=parseLocalMinute(scheduledTime);
   if(!(nextAt>Date.now()))throw Error(tr("请选择将来的启动时间。"));
   t.schedule={kind:'start',nextAt,remaining:1,armedRev:t.rev,binding:scheduleBinding(t,'start')};
  }
  await saveTask(t);
  setSelected('');setDraft(undefined);setDeleteConfirm(undefined);closePopup();setUpstreamOpen(false);closeConversation();
  setNotice(scheduledTime!==undefined?tr("任务已保存，将按设定时间启动。"):submit?tr("已提交到待我批准，尚未启动。"):tr("已保存到待安排。"));
 }
 function submitBacklogCard(t:Task){
  const current=board.tasks.find(x=>x.id===t.id);
  if(!current||current.state!=='backlog'||current.rev!==t.rev)return;
  const blocker=submissionBlocker(current);
  if(blocker){select(current);edit(current);setNotice(blocker);return;}
  void act(async()=>{
   if(current.id.startsWith('PROPOSAL-')){await saveDraftTask(current,true);return;}
   let candidate:Task;
   try{candidate=await prepareDraftTask(current,true);}catch(e){select(current);edit(current);throw e;}
   await dispatch(candidate,current);
  });
 }
 function dropTask(token:BoardDragToken,lane:DropLane){
  if(busy||screen!=='board'||draft)return;
  const t=board.tasks.find(x=>x.id===token.taskId&&x.rev===token.revision&&!x.archivedAt);
  if(!t)return;
  if(lane==='backlog'&&t.state==='pending')return t;
  if(lane==='start'&&((t.state==='backlog'&&!t.id.startsWith('PROPOSAL-')&&!submissionBlocker(t))||
   (['pending','approved'].includes(t.state)&&!waitingUpstream(t)&&t.place&&live(t.place.serverId))))return t;
  if(lane==='done'&&t.state==='review'&&canAcceptWhole(t)&&!sendingTask(t))return t;
 }
 function dropStandalone(token:BoardDragToken,lane:DropLane){
  if(lane!=='done'||busy||screen!=='board'||draft)return;
  const e=recent.find(row=>!row.archivedAt&&!row.reviewedAt&&row.seenAt===token.revision&&sessionDragId(row)===token.taskId);
  if(e){try{latestStandalone(e);return e;}catch{/* stale */}}
 }
 function renderReviewAction(task:Task){
   if(task.state!=='review')return null;
   if(canAcceptWhole(task))return !sendingTask(task)?btn(tr("我已验收"),()=>{void act(()=>saveTask({...task,state:'done',schedule:undefined,completedAt:new Date().toISOString()}))},busy,true,'primary'):null;
   const session=taskSession(task);
   return task.runTracking?.mode==='batch'&&session&&!task.archivedAt?<>{txt(tr("仅本轮待验收"),'600',12,true)}{btn(tr("继续下一批"),()=>continueBatch(task),busy||!live(session.serverId)||replyBlocked(session),true,'primary')}</>:txt(tr("待验收的是本轮，整项尚未完成。"),'600',13);
 }
 function laneArea(label:string,children:ReactNode,target?:DropLane,instruction?:string,testID?:string){
   const approvalWidth=176;
   const hasCompactApproval=!proposalsEnabled()&&!board.tasks.some(t=>!t.archivedAt&&['pending','approved'].includes(displayState(t)));
   const compactApproval=hasCompactApproval&&label===columns.find(c=>c.states.includes('pending'))?.label;
   const available=Math.floor(((boardWidth||windowWidth-88)-(columns.length-1)*12-(hasCompactApproval?approvalWidth:0))/(columns.length-(hasCompactApproval?1:0)));
   const width=laneWidths[label]??(compactApproval?approvalWidth:Math.max(216,Math.min(296,available)));
  function change(next:number){setLaneWidths(prev=>prev[label]===next?prev:{...prev,[label]:next});}
  return <DropLaneArea key={label} label={instruction??tr(label)} testID={testID} local={drag}
   style={{...lane,backgroundColor:tintSurface(surface1,laneTint(label),0.07),borderWidth:1,borderColor:tintSurface(border,laneTint(label),0.18),width,minHeight:320,flexShrink:0,paddingRight:13,position:'relative'}}
   allowed={target?t=>Boolean(dropTask(t,target)||dropStandalone(t,target)):undefined} receive={target?t=>performDrop(t,target):undefined}>
   {children}
   <ResizeDivider label={tr(label)} width={width} change={change}/>
  </DropLaneArea>;
 }
 function dropHint(label:string){return <View pointerEvents="none" style={{paddingHorizontal:7,paddingVertical:1}}>{txt(label.replace(tr("拖到这里：松手即"),tr("拖入 · ")),'400',11,true)}</View>;}
 function performDrop(token:BoardDragToken,lane:DropLane){
  const standalone=dropStandalone(token,lane);if(standalone){acceptStandalone(standalone);return;}
  const t=dropTask(token,lane);
  if(!t){setNotice(tr("卡片或条件变了，未执行拖动操作。"));return;}
  if(lane==='start'&&t.state==='backlog'){submitBacklogCard(t);return;}
  void act(async()=>{
   if(lane==='backlog')await saveTask(revision(t,t,false));
   else if(lane==='done')await saveTask({...t,state:'done',schedule:undefined,completedAt:new Date().toISOString()});
   else await dispatch(t);
  });
 }
 function laneHeading(label:string,count:number){
  const accent=laneTint(label);
  return <View testID="board-lane-heading" style={{...row,paddingHorizontal:9,paddingVertical:8,borderRadius:8,backgroundColor:tintSurface(surface1,accent,0.20)}}>
   <View style={{width:8,height:8,borderRadius:4,backgroundColor:accent}}/>
   <View style={{flex:1,minWidth:0}}>{txt(tr(label),'700',15)}</View>
   <View accessibilityLabel={tr(label)+": "+count} style={{minWidth:22,alignItems:'center',borderRadius:6,backgroundColor:tintSurface(surface0,accent,0.22),paddingHorizontal:5}}>{txt(String(count),'700',12)}</View>
  </View>;
 }
 function renderRunning(label:string,cards:Task[],active:LiveSession[]){
  const hint=tr("拖到这里：松手即批准并启动");
  return laneArea(label,<>
   {laneHeading(label,cards.length+active.length)}
   {dropHint(hint)}
   {cards.map(t=><View key={t.id} style={box}>
    {taskActions(t)}
    <Pressable accessibilityRole="button" accessibilityLabel={t.title} onPress={()=>select(t)}>
     <View style={cardTitleInset}>{txt(t.title,'700',15)}</View>
      {t.runTracking&&t.place&&t.state!=='done'&&t.state!=='failed'&&trackingView(t)?.status!=='project-checkpoint'?txt(tr("运行跟踪 · ")+(!live(t.place.serverId)?tr("主机离线"):tr(trackingLabel[trackingView(t)?.status??'']??'待核对'))+(t.runTracking.mode==='batch'&&trackingView(t)?.verified!==undefined?' · '+trackingView(t)!.verified+'/'+trackingView(t)!.total:''),'600',12,true):null}
     {t.place?cardLocation(t.place.serverId,t.place.workspaceId,t.place.label,t.place.projectId):txt(tr("未记录项目或工作区"),'400',12,true)}
     <View style={row}>{pill(tr("任务"))}{taskFlags(t)}{sendingTask(t)?pill(tr("发送中"),'attention'):t.state==='starting'?pill(t.rework?tr("发送结果未确认"):tr("启动待确认"),'attention'):related(t).length?null:pill(tr("任务未验收"))}</View>
    </Pressable>
   </View>)}
   {active.map(a=><View key={sessionKey(a.serverId,a.id)} style={box}>
    {standaloneActions(a)}
    <Pressable accessibilityRole="button" onPress={()=>openSession(a)}>
     <View style={cardTitleInset}>{txt(a.title,'700',15)}</View>{cardLocation(a.serverId,a.workspaceId,a.cwd||tr("未识别工作区"),a.projectId)}
     <View style={row}>{flags(a)}{activeKeys.current.has(sessionKey(a.serverId,a.id))&&(!live(a.serverId)||retainedActive.has(sessionKey(a.serverId,a.id)))?pill(tr("状态待同步"),'attention'):null}{pendingSendFor(a)?pill(tr("发送中"),'attention'):pill(tracked.has(sessionKey(a.serverId,a.id))?tr("关联任务已归档"):tr("未关联任务"))}</View>
    </Pressable>
   </View>)}
   {!cards.length&&!active.length?txt(tr("暂无执行中的任务或活动会话"),'400',12,true):null}
  </>,'start',hint,'running-lane');
 }
 function nearby(place:Place|undefined,current?:Task){
  if(!place)return null;
  const nearbyRows=new Map(shownSessions.map(a=>[sessionKey(a.serverId,a.id),a]));
  for(const {session:a} of recent)nearbyRows.set(sessionKey(a.serverId,a.id),a);
  const ss=projectSessions(place,[...nearbyRows.values()].filter(a=>live(a.serverId)));
  return <View style={lane}>
   {txt(place.projectId?tr("同项目 Agent（活动或本轮已结束）"):tr("当前工作区 Agent（活动或本轮已结束）"),'700',14)}
   {!ss.length?txt(!live(place.serverId)?tr("主机离线，无法判断。"):tr("当前未显示活动会话。"),'400',12,true):null}
   {ss.map(a=>{
    const owner=board.tasks.find(t=>taskOwnsSession(t,a));
    return <View key={sessionKey(a.serverId,a.id)} style={{gap:4}}>
     {txt(a.title,'600',13)}{recentKeys.has(sessionKey(a.serverId,a.id))?pill(tr("本轮已结束")):null}{txt(owner?(owner.id===current?.id?tr("已关联本任务"):tr("已关联：")+owner.title):tr("未关联任务"),'400',12,true)}
     <View style={row}>
      {navigation?btn(tr("打开会话"),()=>{void act(async()=>{await navigation.openAgent({serverId:a.serverId,agentId:a.id})})},busy):null}
      {current&&!owner&&current.state!=='done'?btn(tr("关联到本任务"),()=>{void act(async()=>{
       const fresh=await getPaseoClient(a.serverId).agents.ref(a.id).refresh();
       if(!fresh||fresh.archivedAt||fresh.workspaceId!==a.workspaceId)throw Error(tr("原会话已变化，请先刷新。"));
       const w=await getPaseoClient(a.serverId).workspaces.ref(a.workspaceId).refresh();
       if(!w)throw Error(tr("无法核对原工作区。"));
       await saveTask(linkSession(current,{...a,projectId:w.projectId||undefined},board.tasks));
      })},busy):null}
     </View>
    </View>;
   })}
  </View>;
 }
 function newTask(source?:Task){
  setScreen('board');setSelected('');setEvidence('');
  edit({...blankTask,id:uid('TASK'),sourceId:source?.id??'',place:source?.place,handoff:source?(source.evidence||source.handoff):''});
 }
 async function loadProposals(ticket:number){
  if(proposalRead.current!==ticket)return;
  if(!proposalHost?.id||!live(proposalHost.id))throw Error(tr("当前看板主机离线或不可识别。"));
  const api=getPaseoClient(proposalHost.id),rows:{proposal:Proposal;title:string}[]=[];
  let cursor:string|undefined;
  for(let i=0;i<6;i++){
   if(proposalRead.current!==ticket)return;
   const page=await api.agents.list({page:{limit:50,cursor}});
   for(const {agent} of page.entries)
    for(const p of proposalsFromAgent(board.tasks,proposalHost.id,agent))rows.push({proposal:p,title:agent.title||tr("未命名会话")});
   cursor=page.pageInfo.nextCursor??undefined;
   if(!cursor)break;
  }
  rows.sort((a,b)=>b.proposal.createdAt.localeCompare(a.proposal.createdAt));
  if(proposalRead.current===ticket){setProposalRows(rows);setProposalIncomplete(!!cursor);}
 }
 async function inspectProposal(p:Proposal){
  if(!proposalHost?.id||settings.values.proposalPilotHost!==proposalHost.id||!live(proposalHost.id))throw Error(tr("本机派工建议未启用，或主机离线。"));
  // Look up a fresh snapshot of this exact Agent, not any conversation text.
  const api=getPaseoClient(proposalHost.id),raw=await api.agents.ref(p.agentId).refresh();
  const agent=raw&&('agent' in raw?raw.agent:raw);
  if(!agent||agent.id!==p.agentId)throw Error(tr("原会话不可用，未修改任务。"));
  const fresh=proposalsFromAgent(board.tasks,proposalHost.id,agent).find(current=>JSON.stringify(current)===JSON.stringify(p));
  if(!fresh)throw Error(tr("申请已变更或来源无法核实，请刷新会话。"));
  if(fresh.kind==='claim'){
   const source=board.tasks.find(t=>t.id===fresh.sourceTaskId);
   const target=source&&claimable(board.tasks,fresh.taskId,source);
   if(!target)throw Error(tr("原卡已变化，不再是可申请的同工作区任务。"));
   switchScreen('board');select(target);setNotice(tr("已打开原卡供核对；没有绑定会话、没有认领或开工。"));
   return;
  }
  const id='PROPOSAL-'+fresh.id;
  const existing=board.tasks.find(t=>t.id===id);
  switchScreen('board');
  if(existing){select(existing);setNotice(tr("这份提案已保存为任务，打开了原卡。"));return;}
  edit({...blankTask,id,...proposalDraft(fresh)});
  setNotice(tr("已填入未保存草稿，请核对 Agent 提议的目标和验收标准；未派工。"));
 }
 function proposalsEnabled(){return !!proposalHost?.id&&settings.values.proposalPilotHost===proposalHost.id;}
 function matchingProposals(q:string){return proposalsEnabled()?proposalRows.filter(({proposal:p,title})=>[title,p.sourceTaskId,p.workspaceId,p.reason,p.kind==='claim'?p.taskId:p.title,p.kind==='new'?p.goal:'',p.kind==='new'?p.acceptance:''].join(' ').toLowerCase().includes(q)):[];}
 function renderProposals(rows:typeof proposalRows){
  return rows.map(({proposal:p,title})=>{const detailKey=JSON.stringify([proposalHost?.id,p.agentId,p.kind,p.id]),expanded=proposalDetail===detailKey;return <View key={detailKey} style={box} testID="agent-proposal-card">
    {txt(p.kind==='claim'?tr("申请认领 · ")+p.taskId:tr("新任务提案 · ")+p.title,'700',15)}
    {txt([proposalHost?.label,title,p.workspaceId,p.sourceTaskId,new Date(p.createdAt).toLocaleString(resolveLocale())].filter(Boolean).join(' · '),'400',12,true)}
    <Pressable accessibilityRole="button" accessibilityLabel={tr("查看申请详情")} accessibilityState={{expanded}} onPress={()=>setProposalDetail(expanded?'':detailKey)}>{txt(expanded?tr("收起申请详情"):tr("查看申请详情"),'600',13)}</Pressable>
    {expanded?<View testID="proposal-detail" style={{...box,backgroundColor:surface1}}>
    {txt(tr("申请来源：")+title+' · '+p.sourceTaskId,'600',13)}
    {txt(tr("原因：")+p.reason,'400',13)}
    {p.kind==='new'?<>{txt(tr("目标：")+p.goal,'400',13)}{txt(tr("验收：")+p.acceptance,'400',13)}</>:txt(tr("只能打开原卡核对，不会把任务绑定到建议来源会话。"),'400',12,true)}
    </View>:null}
    <View style={row}>{btn(p.kind==='claim'?tr("查看原任务卡"):tr("起草新任务"),()=>{void act(()=>inspectProposal(p))},busy)}</View>
   </View>});
 }
 function switchScreen(next:typeof screen){
  setScreen(next);setPurge(undefined);setBatchArchive(false);setBatchKeys({});drag.current=null;setCardMenu('');setPresetDeleteConfirm('');setDraft(undefined);setRoleDraft(undefined);setViewSession(undefined);setSelected('');setReworkDraft(undefined);
  setNotice('');setDeleteConfirm(undefined);setAnswerBox(undefined);closeConversation();closePopup();
 }
 function taskFormActions(d:Task){
  const saved=d.id.startsWith('PROPOSAL-')||board.tasks.some(t=>t.id===d.id);
  return <>
   {btn(tr("取消"),()=>{setDraft(undefined);closePopup();},busy,false,'quiet')}
   {!saved&&draftScheduleTime!==undefined?btn(tr("保存定时启动"),()=>{void act(()=>saveDraftTask(d,false,draftScheduleTime));},busy,true,'primary'):btn(tr("保存为待安排"),()=>{void act(()=>saveDraftTask(d,false));},busy)}
   {!saved&&draftScheduleTime!==undefined?null:saved?btn(busy?tr("处理中…"):tr("提交派工 → 待我批准"),()=>{void act(()=>saveDraftTask(d,true));},busy,true,'primary'):
    btn(tr("保存并启动"),()=>{void act(async()=>{
     const candidate=await prepareDraftTask(d,true);
     const started=await dispatch(candidate,undefined,true);
     setDraft(undefined);closePopup();setUpstreamOpen(false);closeConversation();
     setSelected(started?'':candidate.id);
    });},busy,true,'primary')}
  </>;
 }
 function batchToggle(key:string,title:string){
  const checked=Boolean(batchKeys[key]);
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={tr("选择归档：")+title} accessibilityState={{checked}} disabled={busy}
   onPress={()=>setBatchKeys(x=>({...x,[key]:!checked}))} style={{alignSelf:'flex-start',padding:6,borderRadius:5,backgroundColor:surface1}}>
   {txt(checked?tr("✓ 已选择"):tr("□ 选择归档"),'600',12)}
  </Pressable>;
 }
 function renderBatchArchive(candidates:Task[],sessions:KeptSession[]){
  const tasks=candidates.filter(t=>t.state==='done'&&!t.archivedAt);
  const keys=[...tasks.map(taskBatchKey),...sessions.map(sessionBatchKey)];
  if(!batchArchive)return keys.length?btn(tr("批量归档"),()=>{setBatchKeys({});setBatchArchive(true);},busy):null;
  const mine=tasks.filter(t=>batchKeys[taskBatchKey(t)]), chats=sessions.filter(e=>batchKeys[sessionBatchKey(e)]);
  const total=mine.length+chats.length;
  const stop=()=>{setBatchArchive(false);setBatchKeys({});};
  return <View style={{...lane,gap:6}}>
   {txt(tr("已选 ")+total+tr(" 项"),'600',12)}
   <View style={row}>{btn(tr("全选当前筛选"),()=>setBatchKeys(Object.fromEntries(keys.map(k=>[k,true]))),busy||!keys.length)}
    {btn(tr("取消批量归档"),stop,busy)}</View>
   {btn(tr("归档所选（")+total+'）',()=>{void act(async()=>{
    let tasksAfter=board.tasks;
    const now=new Date();
    for(const t of mine)tasksAfter=changeTaskArchive(tasksAfter,t,true,now);
    const prepareChats=()=>{
     let rows={...keptRef.current,...readCompletions()};
     for(const e of chats){latestStandalone(e);rows=changeCompletionArchive(rows,e,true,now.getTime());}
     return rows;
    };
    if(chats.length)prepareChats();
    if(mine.length)await save({...board,tasks:tasksAfter});
    if(chats.length)try{putKept(prepareChats(),true);}catch(e){if(mine.length){throw Error(tr("已归档 ")+mine.length+tr(" 张任务卡，会话归档未保存；请重试会话部分。"));}throw e;}
    stop();setNotice(tr("已归档 ")+total+tr(" 项。原会话未改动。"));
   });},busy||!total,true,'primary')}
  </View>;
 }
 function renderArchive(){
  const q=archiveSearch.trim().toLowerCase(), today=new Date().toDateString();
  const sessionsAll=ended.filter(e=>e.archivedAt);
  const active=(t:Task)=>t.state!=='done'&&t.state!=='failed';
  const tasks=board.tasks.filter((t:Task)=>{
   const included=archiveFilter==='today'?t.state==='done'&&t.completedAt&&new Date(t.completedAt).toDateString()===today:
    archiveFilter==='active'?active(t):archiveFilter==='done'?t.state==='done'&&!t.archivedAt:Boolean(t.archivedAt&&!active(t));
   return included&&[t.title,t.role?.name,t.place?.label,t.place&&locationText(t.place.serverId,t.place.workspaceId)].filter(Boolean).join(' ').toLowerCase().includes(q);
  }).sort((a,b)=>(b.archivedAt??b.completedAt??'').localeCompare(a.archivedAt??a.completedAt??''));
  const sessionsHere=sessionsAll.filter(e=>matchSession(e.session,q)).sort((a,b)=>(b.archivedAt??0)-(a.archivedAt??0));
  const metrics=[['today',tr("今日验收"),stats.completedToday,laneColors.done],['active',tr("未完成"),stats.active,laneColors.running],['done',tr("看板已完成"),stats.completed,laneColors.backlog],['tasks',tr("已归档"),stats.archived,laneColors.review],['sessions',tr("归档会话"),sessionsAll.length,laneColors.pending]] as const;
  const filter=(v:typeof archiveFilter)=>{
   setCardMenu('');setArchiveFilter(v);
   setArchiveGroups(v==='all'?{tasks:false,sessions:false}:{tasks:v!=='sessions',sessions:v==='sessions'});
  };
  const toggle=(group:'tasks'|'sessions')=>{setCardMenu('');setArchiveGroups(x=>({...x,[group]:!x[group]}));};
  const title=metrics.find(([key])=>key===archiveFilter)?.[1];
  return <View style={{gap:12}} testID="stats-archive">
   <View style={{...headingRow,marginBottom:2}}>{txt(tr("统计与归档"),'700',21)}{icon(tr("刷新归档会话"),'↻',()=>setRefreshSeq(x=>x+1),undefined,busy)}</View>
   <View style={{...row,alignItems:'stretch'}} testID="archive-metrics">
    {metrics.map(([key,label,count,color])=><Pressable key={key} accessibilityRole="button" accessibilityLabel={label+' '+count}
     accessibilityState={{selected:archiveFilter===key}} onPress={()=>filter(archiveFilter===key?'all':key)}
     style={({hovered}:any)=>({...box,flexGrow:1,minWidth:110,padding:11,gap:3,
      backgroundColor:tintSurface(surface1,color,archiveFilter===key?0.30:hovered?0.20:0.09),
      borderColor:archiveFilter===key?color:border,borderLeftWidth:3,borderLeftColor:color})}>{txt(String(count),'700',23)}{txt(label,'600',12,true)}</Pressable>)}
   </View>
   <View style={row}>{txt(title?tr("筛选：")+title:tr("全部归档"),'600',13,true)}{title?btn(tr("清除筛选"),()=>filter('all')):null}</View>
   {input(tr("搜索归档"),archiveSearch,x=>{setArchiveSearch(x);if(x.trim())setArchiveGroups({tasks:archiveFilter!=='sessions',sessions:archiveFilter==='all'||archiveFilter==='sessions'});},140,false,tr("按任务、会话、角色或工作区搜索"))}
   {sessionIssues.length?txt(tr("会话未完整读取：")+sessionIssues.map(hostLabel).join(tr("、")),'400',12,true):null}
   {archiveFilter!=='sessions'?<View style={lane} accessibilityLabel={tr("任务记录")}>
    {foldHeader(tr("任务记录"),<View style={row}>{txt(archiveFilter==='all'||archiveFilter==='tasks'?tr("已归档任务"):tr("任务记录"),'700',15)}{pill(String(tasks.length))}</View>,archiveGroups.tasks,()=>toggle('tasks'),{accent:laneColors.review,chrome:true})}
    {archiveGroups.tasks?<>{!tasks.length?txt(q?tr("没有匹配的任务。"):tr("没有这类任务。"),'400',13,true):null}
     {tasks.map(t=><View key={t.id} style={box}>
      {taskActions(t)}
      <Pressable accessibilityRole="button" accessibilityLabel={t.title} onPress={()=>select(t)} disabled={busy}>
       <View style={cardTitleInset}>{txt(t.title,'700',15)}</View>
       {t.state==='failed'?pill(tr("执行失败 · 未验收"),'danger'):t.archivedAt?pill(tr("已归档")):pill(tr(columns.find(c=>c.states.includes(t.state))?.label??t.state))}
       {t.place?cardLocation(t.place.serverId,t.place.workspaceId,t.place.label,t.place.projectId):null}
       {taskFlags(t)}
       {t.archivedAt?txt(tr("归档于 ")+new Date(t.archivedAt).toLocaleString(resolveLocale()),'400',12,true):null}
      </Pressable>
     </View>)}</>:null}
   </View>:null}
   {archiveFilter==='all'||archiveFilter==='sessions'?<View style={lane} accessibilityLabel={tr("已归档会话")}>
    {foldHeader(tr("展开或收起已归档会话"),<View style={row}>{txt(tr("已归档会话"),'700',15)}{pill(String(sessionsHere.length))}</View>,archiveGroups.sessions,()=>toggle('sessions'),{accent:laneColors.pending,chrome:true})}
    {archiveGroups.sessions?<>{!sessionsHere.length?txt(q?tr("没有匹配的会话。"):tr("还没有归档会话。"),'400',13,true):null}
     {sessionsHere.map(endedSessionCard)}</>:null}
   </View>:null}
   {purge?frame(tr("彻底删除归档"),500,()=>setPurge(undefined),<View style={{gap:10}}>
    {txt(tr("彻底删除「")+(purge.kind==='task'?purge.value.title:purge.value.session.title)+tr("」？"),'700',16)}
    {txt(tr("这条看板记录无法恢复。Paseo 原会话和项目文件不会被删除。"),'400',13)}
    {purge.kind==='task'&&archiveDeletionBlock(board.tasks,purge.value)?txt(archiveDeletionBlock(board.tasks,purge.value),'600',13):null}
    
    <View style={row}>{btn(tr("取消"),()=>setPurge(undefined),busy)}
     {btn(tr("确认彻底删除"),()=>{void act(async()=>{
      if(purge.kind==='task')await save({...board,tasks:deleteArchivedTask(board.tasks,purge.value)});
      else {
       const a=purge.value.session,key=sessionKey(a.serverId,a.id);
       if(activeKeys.current.has(key)||visibleTaskKeys.has(key))throw Error(tr("会话正在执行或已关联到看板任务，未删除。"));
       putKept(deleteArchivedCompletion({...keptRef.current,...readCompletions()},purge.value),true);
       removeEnd(key);
      }
      setPurge(undefined);setNotice(tr("已从归档删除，Paseo 原会话未动。"));
     });},busy||(purge.kind==='task'&&Boolean(archiveDeletionBlock(board.tasks,purge.value))))}</View>
   </View>,null):null}
  </View>;
 }
 async function changeLanguage(next:LocalePreference){
  if(lock.current||busy)return;
  setLanguageOpen(false);
  if(next===language)return;
  setLanguage(next);setNotice('');
  if(settings.status!=='ready')return;
  lock.current=true;setBusy(true);
  try{
   const ok=await settings.save(settingsPayload({...settings.values,localePreference:next}),settings.revision);
   setNotice(ok?tr("语言已保存。"):tr("只在当前客户端切换，主机语言设置未保存。"),!ok);
  }catch{setNotice(tr("只在当前客户端切换，主机语言设置未保存。"),true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <View style={{flex:1,minHeight:0,backgroundColor:surface0}}><ScrollView style={{flex:1,backgroundColor:surface0}} contentContainerStyle={{padding:20,gap:14}} keyboardShouldPersistTaps="handled">
  <View testID="workbench-header" style={{...box,...row,padding:12,backgroundColor:surface1,justifyContent:'space-between'}}> 
   <View style={{...row,flexGrow:1,gap:10,minWidth:175}}>
    <View style={{width:34,height:34,borderRadius:9,backgroundColor:accent,alignItems:'center',justifyContent:'center'}}><Text style={{color:'#fff',fontSize:17,lineHeight:23,fontWeight:'700'}}>A</Text></View>
    <View style={{gap:0}}>{txt(tr("Agent 工作台"),'700',20)}{txt('0.16.76-rc.1','400',10,true)}</View>
   </View>
   <View testID="workbench-nav" style={{...row,gap:3,padding:3,borderRadius:10,backgroundColor:surface2}}>
    {btn(tr("看板"),()=>switchScreen('board'),busy,screen==='board','tab')}
    {btn(tr("角色模板"),()=>switchScreen('roles'),busy,screen==='roles','tab')}
    {btn(tr("统计与归档"),()=>switchScreen('archive'),busy,screen==='archive','tab')}
   </View>
   <View testID="workbench-language" style={{...row,flexWrap:'wrap',gap:4}}>
    {btn(tr("语言"),()=>setLanguageOpen(v=>!v),busy,languageOpen,'tab')}
    {languageOpen?<>
     {btn(tr("跟随系统"),()=>{void changeLanguage('system');},busy,language==='system','tab')}
     {btn('中文',()=>{void changeLanguage('zh-CN');},busy,language==='zh-CN','tab')}
     {btn('English',()=>{void changeLanguage('en');},busy,language==='en','tab')}
    </>:null}
   </View>
   {screen==='board'?btn(tr("+ 新建任务"),()=>newTask(),busy,true,'primary'):null}
  </View>
  {!blockingDialog?<>{notice?actionNotice(false):null}
   {Object.entries(backgroundReplies).filter(([,r])=>!r.hidden&&r.detail!==notice).map(([key,r])=>replyBanner(key,r))}
  </>:null}
  {keptStorageIssue?txt(tr("此客户端暂不能保存会话归档；已完成会话可能在重新打开后丢失。"),'600',13):null}
  {screen==='roles'?<View style={{gap:10}}>
   <View style={headingRow}>{txt(tr("角色模板"),'700',21)}{btn(tr("+ 新建角色"),()=>editRole({...blankRole,id:uid('role'),provider:''}),busy,true,'primary')}</View>
   <View style={lane}>
    {txt(tr("从预设新建"),'700',15)}
    <View style={row}>{visiblePresets.map(p=><View key={p.key} style={{...box,minWidth:157,padding:7,position:'relative',paddingRight:37}}>
     {cardActions('preset:'+p.key,p.name,btn(tr("移除预设"),()=>{setCardMenu('');setNotice('');setPresetDeleteConfirm(p.key);},busy))}
     {btn(p.name,()=>{setCardMenu('');let id=uid('role');while(board.roles.some(r=>r.id===id))id=uid('role');editRole(rolePresetDraft(p.key,id));},busy)}
    </View>)}</View>
    {presetDeleteConfirm?frame(tr("移除预设"),440,()=>setPresetDeleteConfirm(''),<View testID="builtin-preset-delete-confirm" style={{gap:10}}>
     {txt(tr("移除「")+(visiblePresets.find(p=>p.key===presetDeleteConfirm)?.name??'')+tr("」？"),'700',16)}
     {txt(tr("只从预设列表隐藏，可以恢复，不影响已有任务。"),'400',13,true)}
     
     <View style={row}>{btn(tr("取消移除预设"),()=>setPresetDeleteConfirm(''),busy)}
      {btn(tr("确认移除预设"),()=>{void act(()=>setPresetHidden(presetDeleteConfirm,true));},busy)}</View>
    </View>,null):null}
    {!visiblePresets.length?txt(tr("暂无显示的内置预设。可在下方恢复。"),'400',12,true):null}
    {hiddenPresets.length?<View style={row} testID="hidden-role-presets">
     {txt(tr("已移除的预设"),'600',13,true)}
     {hiddenPresets.map(p=><View key={p.key}>{btn(tr("恢复预设：")+p.name,()=>{void act(()=>setPresetHidden(p.key,false));},busy)}</View>)}
    </View>:null}
   </View>
   <View style={box}>{txt(tr("通用 · 无角色模板"),'700',15)}{txt(tr("不附加角色约束，直接按任务卡里的范围和验收条件执行。"),'400',13,true)}</View>
   {txt(tr("自定义角色"),'700',16)}
   <View style={{...row,alignItems:'stretch'}}>
   {board.roles.map(r=><View key={r.id} style={{...box,minWidth:220,maxWidth:340,flexGrow:1}}>{txt(r.name,'700',15)}
    {txt(r.scope,'400',13,true)}{txt(tr("交付：")+r.deliverable,'600',13)}{btn(tr("编辑角色"),()=>editRole(r),busy)}</View>)}
   </View>
   {roleDraft?frame(tr("编辑角色模板"),680,()=>{setRoleDraft(undefined);setRoleDeleteConfirm(undefined);},<>
    
    {settings.saveError?txt(String(settings.saveError),'600',13):null}
    {input(tr("角色名称"),roleDraft.name,x=>setRoleDraft({...roleDraft,name:x}),100, false, tr("例如：数据质量审查员"))}
    {input(tr("工作范围与不做什么"),roleDraft.scope,x=>setRoleDraft({...roleDraft,scope:x}),2000,true)}
    {input(tr("最终交付与验收条件"),roleDraft.deliverable,x=>setRoleDraft({...roleDraft,deliverable:x}),2000,true)}
    {roleDeleteConfirm?<View style={lane}>
     {txt(tr("删除「")+roleDeleteConfirm.name+tr("」？"),'700')}
     {txt(tr("仅从角色列表移除。已有任务保留角色快照，原会话不受影响。"),'400',13)}
     <View style={row}>{btn(tr("确认删除模板"),()=>{void act(async()=>{
      const current=board.roles.find(r=>r.id===roleDeleteConfirm.id);
      if(!current||JSON.stringify(settingsPayload(current))!==JSON.stringify(settingsPayload(roleDeleteConfirm)))
       throw Error(tr("角色模板已变化，请关闭后重新打开核对。未删除。"));
      await save({...board,roles:board.roles.filter(r=>r.id!==current.id)});
      setRoleDeleteConfirm(undefined);setRoleDraft(undefined);setNotice(tr("已删除角色模板；原任务和会话未改动。"));
     });},busy)}{btn(tr("保留模板"),()=>setRoleDeleteConfirm(undefined),busy)}</View>
    </View>:null}
   </>,null,false,<>{btn(tr("保存角色"),()=>{void act(async()=>{
      const r={...roleDraft,provider:'',effort:undefined,name:roleDraft.name.trim(),scope:roleDraft.scope.trim(),deliverable:roleDraft.deliverable.trim()};
      if(!validRole(r))throw Error(tr("请填写角色名称、范围和交付。"));
      await save({...board,roles:replace(board.roles,r)});
      setRoleDraft(undefined);setNotice(tr("角色已保存。旧任务保留原角色快照。"));
     });},busy||!!roleDeleteConfirm,true,'primary')}
     {board.roles.some(r=>r.id===roleDraft.id)?btn(tr("删除角色模板"),()=>{
      setNotice('');setRoleDeleteConfirm(board.roles.find(r=>r.id===roleDraft.id));
     },busy||!!roleDeleteConfirm):null}
     {btn(tr("取消"),()=>{setRoleDraft(undefined);setRoleDeleteConfirm(undefined);},busy,false,'quiet')}
</>):null}

  </View>:<>
   {screen==='archive'?renderArchive():<>
   <View testID="board-toolbar" style={{...headingRow,justifyContent:'space-between',paddingVertical:2,gap:8}}> 
    <TextInput accessibilityLabel={tr("搜索卡片")} placeholder={tr("搜索任务、角色、项目…")} placeholderTextColor={muted} value={search} onChangeText={setSearch}
     style={{backgroundColor:surface1,borderWidth:1,borderColor:border,borderRadius:9,minHeight:40,paddingHorizontal:12,color:fg,minWidth:0,flex:1,maxWidth:420}} />
    <View testID="board-toolbar-stats" style={{flexDirection:'row',flexWrap:'nowrap',alignItems:'center',alignSelf:'center',flexShrink:0,gap:6}}>
     {[(board.tasks.length-stats.archived)+tr(" 张任务"),
       (board.tasks.filter(t=>!t.archivedAt&&['pending','approved'].includes(displayState(t))).length+matchingProposals('').length)+tr(" 待批准"),
       sessionsLoaded?unlinked.length+tr(" 独立会话"):tr("读取会话…")].map(label=><View key={label}
      style={{height:26,flexShrink:0,justifyContent:'center',borderRadius:5,paddingHorizontal:7,backgroundColor:surface2}}>
      <Text numberOfLines={1} style={{color:muted,fontSize:11,lineHeight:15}}>{label}</Text>
     </View>)}
     <Pressable accessibilityRole="button" accessibilityLabel={tr("刷新会话")} disabled={busy} onPress={()=>setRefreshSeq(x=>x+1)}
      style={({hovered,pressed}:any)=>({width:26,height:26,flexShrink:0,alignItems:'center',justifyContent:'center',borderRadius:5,opacity:busy ? .45 : 1,
       backgroundColor:hovered||pressed?hoverSurface:'transparent'})}>
      {typeof document!=='undefined'?<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke={muted} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
       <path d="M13 6.7a5.2 5.2 0 1 0-.6 4.7M13 3.4v3.4H9.6"/>
      </svg>:<Text style={{color:muted,fontSize:15}}>↻</Text>}
     </Pressable></View>
   </View>
   {proposalReadIssue?txt(tr("派工建议读取失败，可点「刷新会话」重试。"),'400',12,true):null}
   {proposalIncomplete?txt(tr("派工建议只读取了前 300 个会话，列表可能不完整。"),'400',12,true):null}
   {wanted.some(key=>signalWarnings[key])?txt(tr("部分会话不支持实时回复观察；仍可打开原会话查看。"),'400',12,true):null}
   {sessionIssues.length?txt(tr("会话未完整读取：")+sessionIssues.map(hostLabel).join(tr("、")),'400',12,true):null}
   {hosts.some(h=>h.status!=='online')?txt(tr("只显示在线主机的活动会话。离线：")+hosts.filter(h=>h.status!=='online').map(h=>h.label).join(tr("、")),'400',12,true):null}
   <View onLayout={e=>setBoardWidth(Math.round(e.nativeEvent.layout.width))}><ScrollView horizontal nestedScrollEnabled contentContainerStyle={{gap:12,paddingBottom:12,alignItems:'stretch'}}>
    {columns.map(col=>{
     const q=search.trim().toLowerCase();
      const endedHere=col.states.includes('done')||col.states.includes('review')?recent.filter(e=>!e.archivedAt&&Boolean(e.reviewedAt)===col.states.includes('done')&&matchSession(e.session,q)):[];
      const cards=board.tasks.filter(t=>col.states.includes(displayState(t))&&!t.archivedAt&&[t.title,t.role?.name,t.place?.label,t.place&&locationText(t.place.serverId,t.place.workspaceId)].filter(Boolean).join(' ').toLowerCase().includes(q));
      const requests=col.states.includes('pending')?matchingProposals(q):[];
      if(col.states.includes('running'))return renderRunning(col.label,cards,unlinked.filter(a=>[a.title,a.cwd,locationText(a.serverId,a.workspaceId)].join(' ').toLowerCase().includes(q)));
     const target=col.states.includes('backlog')?'backlog':col.states.includes('done')?'done':undefined;
     const hint=target==='backlog'?tr("拖到这里：松手即退回待安排"):target==='done'?tr("拖到这里：松手即验收通过"):undefined;
     return laneArea(col.label,<>
      {laneHeading(col.label,cards.length+endedHere.length+requests.length)}
      {hint?dropHint(hint):null}
      {col.states.includes('pending')?renderProposals(requests):null}
      {col.states.includes('pending')&&!q&&!requests.length&&!cards.length?txt(proposalsEnabled()?tr("暂无 Agent 申请"):tr("未启用 Agent 申请"),'400',12,true):null}
      {col.states.includes('done')?renderBatchArchive(cards,endedHere):null}
      {cards.length===0&&endedHere.length===0&&requests.length===0&&(!col.states.includes('pending')||!!q)?<View style={{borderColor:border,borderWidth:1,borderStyle:'dashed',borderRadius:8,padding:11}}>{txt(q?tr("没有匹配"):tr("暂无任务"),'400',12,true)}</View>:null}
      {cards.map(t=><View key={t.id} style={box}>
    {taskActions(t)}
       {draggableBody(t,<Pressable dataSet={{'handoff-drag-body':'yes'}} accessibilityRole="button" accessibilityLabel={t.title} onPress={()=>select(t)} disabled={busy} style={({pressed})=>({gap:7,backgroundColor:pressed?surface2:surface0})}>
        <View style={cardTitleInset}>{txt(t.title,'700',15)}</View>
      {t.runTracking&&t.place&&t.state!=='done'&&t.state!=='failed'&&trackingView(t)?.status!=='project-checkpoint'?txt(tr("运行跟踪 · ")+(!live(t.place.serverId)?tr("主机离线"):tr(trackingLabel[trackingView(t)?.status??'']??'待核对'))+(t.runTracking.mode==='batch'&&trackingView(t)?.verified!==undefined?' · '+trackingView(t)!.verified+'/'+trackingView(t)!.total:''),'600',12,true):null}
        {t.place?cardLocation(t.place.serverId,t.place.workspaceId,t.place.label,t.place.projectId):null}
        <View style={row}>{t.state==='failed'?pill(tr("执行失败 · 未验收"),'danger'):null}{t.role?pill(t.role.name):null}{t.claim?pill(tr("已领取 · 待手动启动"),'attention'):null}{t.schedule?.kind==='start'&&t.schedule.remaining&&scheduleMatches(t,t.schedule)?pill(tr("定时 · ")+new Date(t.schedule.nextAt).toLocaleString(resolveLocale())):null}{t.sourceId?pill(waitingUpstream(t)?tr("等待上游"):upstreamState(board.tasks,t)):null}{taskFlags(t)}</View>
       </Pressable>)}
       {col.states.includes('done')&&batchArchive&&t.state==='done'?batchToggle(taskBatchKey(t),t.title):null}
       {t.state==='backlog'&&!(t.sourceId&&!upstreamReady(board.tasks,t))?<View style={{alignSelf:'flex-start'}} testID={'backlog-submit:'+t.id}>
        {btn(submissionBlocker(t)?tr("补充设置"):t.id.startsWith('PROPOSAL-')?tr("提交派工"):t.links?.length?tr("继续原会话"):tr("启动"),()=>submitBacklogCard(t),busy,false,'quiet')}
       </View>:null}
      </View>)}
      {col.states.includes('review')||col.states.includes('done')?<View accessibilityLabel={col.states.includes('review')?tr("已结束的独立会话"):tr("已验收的独立会话")} style={{gap:8}}>
       {endedHere.length&&!col.states.includes('review')?txt(tr("独立会话 · 已验收"),'700',13):null}
       {endedHere.map(endedSessionCard)}
      </View>:null}
     </>,target,hint);
    })}
   </ScrollView></View></>}
   {viewSession?frame(tr("已有 Paseo 会话"),820,()=>{setViewSession(undefined);closeConversation();},<>
     <View style={{...row,justifyContent:'space-between'}}>
      <View style={{flexGrow:1,maxWidth:'100%'}}>{cardLocation(viewSession.serverId,viewSession.workspaceId,tr("未识别工作区"),viewSession.projectId)}</View>
      <View style={row}>
       {viewedEnd?.archivedAt?pill(tr("已归档")):null}
       {viewedEnd&&!viewedEnd.superseded&&!activeKeys.current.has(sessionKey(viewSession.serverId,viewSession.id))?pill(endLabel(viewedEnd),viewedEnd.kind==='completed'?'success':viewedEnd.kind==='failed'?'danger':'neutral'):pill(viewedLive?.status==='running'?tr("执行中"):viewedLive?.status==='idle'?tr("空闲"):tr("会话状态"))}
       {flags(viewedLive??viewSession)}
       {hasReply(viewSession)?btn(tr("标为已读"),()=>markReplyRead(viewSession),busy):null}
      </View>
     </View>
     <Text selectable numberOfLines={sessionTitleExpanded?undefined:2} style={{color:fg,fontWeight:'700',fontSize:19,lineHeight:26}}>{viewSession.title}</Text>
     {viewSession.title.length>65?<View style={row}>{icon(sessionTitleExpanded?tr("收起标题"):tr("展开标题"),sessionTitleExpanded?'⌃':'⌄',()=>setSessionTitleExpanded(x=>!x),sessionTitleExpanded)}</View>:null}
     {viewSession.cwd?txt(viewSession.cwd,'400',12,true):null}
     {inlineQuestions(viewSession)}
     {conversationSection(viewSession,<>{!viewedLive?.needsInput&&viewedLive?.status==='idle'?<View style={lane} testID="session-composer">
       {input(tr("原对话回复"),followup,setFollowup,6000,true,tr("给当前会话发送消息…"),()=>{if(!busy&&live(viewSession.serverId))sendFollowup(viewSession)})}
       {txt(tr("Enter 发送，Shift + Enter 换行"),'400',12,true)}
       <View style={{...row,justifyContent:'flex-end'}}>{btn(tr("发送回复"),()=>sendFollowup(viewSession),busy||!followup.trim()||replyBlocked(viewSession)||!live(viewSession.serverId),true,'primary')}</View>
     </View>:null}
       {viewedEnd&&!viewedEnd.archivedAt&&!viewedEnd.reviewedAt&&!viewedEnd.superseded?<View testID="session-review-actions" style={{...row,justifyContent:'flex-end'}}>{btn(tr("标记完成"),()=>acceptStandalone(viewedEnd),busy,true,'primary')}</View>:null}
      </>)}
      {actionPanel(tr("会话操作"),sessionActionsOpen,()=>setSessionActionsOpen(x=>!x),<View style={row} testID="session-metadata-actions">
     {navigation?btn(tr("打开原会话"),()=>{void act(async()=>{await navigation.openAgent({serverId:viewSession.serverId,agentId:viewSession.id})})},busy||!live(viewSession.serverId)):null}
      {viewedLive?.needsInput?btn(tr("查看待回答问题"),()=>openQuestions(viewSession),busy||!live(viewSession.serverId)):null}
     {viewedEnd&&(viewedEnd.archivedAt||(viewedEnd.reviewedAt&&!viewedEnd.superseded))?btn(viewedEnd.archivedAt?tr("恢复到看板"):tr("归档会话"),()=>archiveStandalone(viewedEnd,!viewedEnd.archivedAt),busy):null}
     {btn(tr("纳入任务管理"),()=>{void act(async()=>{
      const {snapshot:a}=await readSession(viewSession);
      const t=(viewedEnd&&!isActive({status:a.status,activeTurn:a.activeTurn,pendingPermissions:a.pendingPermissions})?trackEnded:trackExisting)(viewSession,board.tasks,uid('TASK'));
      await saveTask(t);setScreen('board');setViewSession(undefined);select(t);
     })},busy||!live(viewSession.serverId)||!viewSession.workspaceId||!viewSession.cwd)}
     </View>)}
     {txt(viewedEnd?tr("按待安排记录已结束的会话，不标记为已验收，不启动新会话。"):tr("只关联已有会话，不派工、不发送指令。"),'400',12,true)}
   </>,null,true):null}
   {task&&!draft?frame(tr("任务详情"),980,()=>{setTaskDetailsOpen(false);setDeleteConfirm(undefined);setSelected('');setReworkDraft(undefined);closeConversation();},<>
    
    <View style={{...row,justifyContent:'space-between'}}>{txt(task.title,'700',22)}{task.state==='failed'?pill(task.archivedAt?tr("失败归档 · 未验收"):tr("执行失败 · 未验收"),'danger'):task.archivedAt?pill(tr("已归档")):task.state==='starting'?pill(tr("启动待确认"),'attention'):pill(waitingUpstream(task)?tr("等待上游"):tr(columns.find(c=>c.states.includes(task.state))?.label??task.state))}</View>
    {taskSession(task)?inlineQuestions(taskSession(task)!):null}
    {answerBox&&task.links?.some(l=>l.serverId===answerBox.session.serverId&&l.id===answerBox.session.id)?inlineQuestions(answerBox.session):null}
    {taskSession(task)?conversationSection(taskSession(task)!,task.state!=='starting'?<View testID="task-session-composer" style={{gap:8}}>
      <View style={{...row,justifyContent:'flex-end'}}>{reworkDraft===undefined?btn(tr("原对话回复"),()=>setReworkDraft(''),busy):null}{renderReviewAction(task)}</View>
      {task.state!=='starting'&&task.agentId&&task.place&&reworkDraft!==undefined?<View style={lane}>
     {input(tr("回复内容"),reworkDraft,setReworkDraft,6000,true,undefined,()=>{if(!busy)sendTaskReply(task,reworkDraft)})}
     {txt(tr("Enter 发送，Shift + Enter 换行"),'400',12,true)}
     <View style={row}>{btn(tr("发送回复"),()=>sendTaskReply(task,reworkDraft),busy||!reworkDraft.trim()||replyBlocked(taskSession(task)!),true,'primary')}
      {btn(tr("取消"),()=>setReworkDraft(undefined),busy)}</View>
    </View>:null}
    </View>:undefined):renderReviewAction(task)}
     {actionPanel(tr("任务操作"),taskActionsOpen,()=>setTaskActionsOpen(x=>!x),<>
    {deleteConfirm?.id===task.id?<View style={lane}>
     {txt(tr("删除「")+deleteConfirm.title+tr("」？只删除此看板卡片，无法撤销。"),'700')}
     <View style={row}>
      {btn(tr("确认删除"),()=>{void act(async()=>{
       try{await save({...board,tasks:deleteUnstarted(board.tasks,deleteConfirm)});}
       catch(e){setDeleteConfirm(undefined);throw e;}
       setDeleteConfirm(undefined);setSelected('');setNotice(tr("任务卡已删除。"));
      })},busy)}
      {btn(tr("取消删除"),()=>setDeleteConfirm(undefined),busy)}
     </View>
    </View>:<View style={row}>
     {['backlog','pending','approved'].includes(task.state)?btn(task.state==='backlog'?tr("编辑 / 派工"):tr("修改派工（须重审）"),()=>edit(task),busy):null}
     {['pending','approved'].includes(task.state)&&!waitingUpstream(task)&&task.place?btn(task.sessionMode==='continue'?tr("批准并继续原会话"):task.links?.length?tr("核对续跑会话"):tr("批准并启动"),()=>{if(task.links?.length&&task.sessionMode!=='continue'){edit(task);return;}void act(()=>dispatch(task))},busy||!live(task.place.serverId)):null}
     {task.state==='pending'?btn(tr("退回待安排"),()=>{void act(()=>saveTask(revision(task,task,false)))},busy):null}
     {task.state==='starting'&&task.rework&&task.runTracking?.mode==='batch'&&taskSession(task)&&
     !(result&&task.tag===result.tag)?btn(checking[task.id]?tr("后台核对中…"):tr("核对上次启动"),()=>verifyBatchStart(task),busy||checking[task.id]||!live(task.place!.serverId),true,'primary'):null}
     {task.state==='starting'&&result&&task.tag===result.tag&&attemptedReceipts.current.has(result.tag)?btn(tr("补存会话回执"),()=>{void act(async()=>{await saveTask(receipt(task,result.tag,result.agentId));setResults(prev=>{const next={...prev};delete next[task.id];return next;});})},busy):null}
     {task.agentId&&task.place&&navigation?btn(tr("打开原会话"),()=>{void act(async()=>{await navigation.openAgent({serverId:task.place!.serverId,agentId:task.agentId!})})},busy||!live(task.place.serverId)):null}
     {task.state==='running'&&task.agentId&&task.place?btn(tr("读取会话状态"),()=>{void act(()=>refreshTaskStatus(task));},busy):null}
     {task.state==='running'&&task.agentId&&task.place&&(task.tag||trackingView(task)?.status==='project-checkpoint')?btn(tr("我已在原会话确认结束"),()=>{setConfirmFailedArchive('');setConfirmManualReview(task.id)},busy||!live(task.place!.serverId)):null}
     {task.state==='running'&&task.agentId&&task.place?btn(tr("失败后归档…"),()=>{setConfirmManualReview('');setConfirmFailedArchive(task.id)},busy):null}
     {task.state==='done'||task.state==='failed'?btn(task.archivedAt?tr("恢复到看板"):tr("归档任务"),()=>archiveTask(task,!task.archivedAt),busy):null}
     {task.state==='done'||task.state==='review'?btn(tr("由此新建下游卡"),()=>newTask(task),busy):null}
     {!deletionBlock(board.tasks,task)?btn(tr("删除任务"),()=>{setNotice('');setDeleteConfirm(task)},busy):null}
    </View>}
    {['backlog','pending','approved'].includes(task.state)&&deletionBlock(board.tasks,task)?txt(deletionBlock(board.tasks,task),'400',12,true):null}
    {waitingUpstream(task)?txt(tr("已提交，正在等待上游验收。上游验收后会进入待我批准，不会自动启动。"),'400',12,true):null}
    {['pending','approved'].includes(task.state)&&!waitingUpstream(task)?txt(!task.place?tr("未保存目标工作区；请修改派工并重新提交。"):!live(task.place.serverId)?tr("目标主机未在线：")+hostLabel(task.place.serverId)+tr("。连接该主机后才能启动。"):task.state==='approved'?tr("旧版批准未启动；请核对目标和模型，再点击「批准并启动」。"):'','400',12,true):null}
    {checkNotes[task.id]?txt(checkNotes[task.id],'600',13):null}
    {task.state==='starting'?txt(task.rework?tr("回复回执不明确时，请在原对话按编号核对，不要重发。"):tr("回执不明确时请在原工作区按任务主题找会话，并在首条消息核对启动编号。不自动重试。")):null}
    {task.state==='running'?<>
     {confirmFailedArchive===task.id?<View style={lane} testID="failed-archive-confirm">
      {txt(tr("只在你确认原会话本轮失败时使用。归档会保留对话与报错，不会停止会话、视作验收通过或解锁下游。"),'600')}
      <View style={row}>{btn(tr("确认失败并归档"),()=>{void act(()=>archiveAfterFailure(task));},busy,false,'danger')}
       {btn(tr("取消归档"),()=>setConfirmFailedArchive(''),busy)}</View>
     </View>:null}
     {confirmManualReview===task.id?<View style={lane} testID="manual-review-confirm">
      {txt(tr("原会话里这一轮已经结束？确认后只移动到待我验收，不会继续运行、发送消息或验收通过。"),'600')}
      <View style={row}>{btn(tr("确认移到待我验收"),()=>{void act(()=>reviewAfterUserCheck(task));},busy)}
       {btn(tr("取消移到待我验收"),()=>setConfirmManualReview(''),busy)}</View>
     </View>:null}
     {runStatus&&task.place&&live(task.place.serverId)?txt(tr("上次手动核实：")+runStatus+tr("；结束不等于验收。")):null}
     {input(tr("交付证据"),evidence,setEvidence,5000,true)}
     {btn(tr("提交给我验收"),()=>{void act(()=>saveTask({...flagForReview(task),evidence:evidence.trim()}))},busy||!evidence.trim()||!canFinishTracked(task))}
    </>:null}
      {task.claim&&task.state==='backlog'?<View style={lane} testID="task-claim">
       {txt(tr("已领取：")+(board.tasks.find(x=>x.id===task.claim!.sourceTaskId)?.title??task.claim.agentId),'600',13)}
       {txt(tr("只登记领取，不会发送任务内容或启动。"),'400',12,true)}
       {claimReleased===task.id?<View style={row}>
        {btn(tr("确认释放领取"),()=>{void act(async()=>{await saveTask(releaseClaim(board.tasks,task));setClaimReleased('');setNotice(tr("已释放。此版本不会马上被重新领取。"));});},busy)}
        {btn(tr("取消释放"),()=>setClaimReleased(''),busy)}
       </View>:btn(tr("释放领取"),()=>setClaimReleased(task.id),busy)}
      </View>:null}
    {task.links?.map(a=><View key={sessionKey(a.serverId,a.id)} style={row}>
     {txt(a.title,'600',13)}
     {navigation?btn(tr("打开已关联会话"),()=>{void act(async()=>{await navigation.openAgent({serverId:a.serverId,agentId:a.id})})},busy||!live(a.serverId)):null}
    </View>)}
    {related(task).filter(a=>a.needsInput||hasReply(a)).map(a=><View key={sessionKey(a.serverId,a.id)} style={row}>
     {txt(a.title,'600',13)}{flags(a)}
     {a.needsInput?btn(tr("查看待回答问题"),()=>openQuestions(a),busy||!live(a.serverId)):null}
     {navigation?btn(tr("打开原会话"),()=>{void act(async()=>{await navigation.openAgent({serverId:a.serverId,agentId:a.id})})},busy||!live(a.serverId)):null}
     {hasReply(a)?btn(tr("标为已读"),()=>markReplyRead(a),busy):null}
    </View>)}

    {task.state==='review'&&!task.evidence?txt(tr("会话结束不代表验收通过。有附件或改动需要核对时，可打开原会话。"),'600',13):null}
    </>)}
    {task.place?<View testID="task-run-tracking" style={{gap:8}}>
     {foldHeader(tr("运行跟踪"),<View style={row}><View style={{width:7,height:7,borderRadius:4,backgroundColor:laneColors.running}}/>{txt(tr("运行跟踪"),'700',14)}</View>,trackingOpen,()=>setTrackingOpen(v=>!v),{accent:laneColors.running,chrome:true,inset:windowWidth>=650?16:12})}
     {trackingOpen?<TrackingPanel key={task.id} value={task.runTracking} result={trackingView(task)} native={nativeTracking(task)} online={live(task.place.serverId)} busy={busy||task.state==='starting'||!!task.archivedAt} startupPending={task.state==='starting'&&task.runTracking?.mode==='batch'}
      save={runTracking=>{void act(async()=>{await saveTask({...task,runTracking});setNotice(tr("运行跟踪设置已保存。没有改动任何调度。"));});}}
      startBatch={batch=>saveAndStartBatch(task,batch)} ui={scheduleUi} runToken={task.tag}
      schedule={<TaskSchedulePanel key={'schedule:'+task.id} task={task} busy={busy} ui={scheduleUi} save={s=>saveSchedule(task,s)}/>}/>:null}
    </View>:null}
    <View testID="task-secondary-details" style={{gap:10}}>
     {sectionHead(tr("任务与项目详情"),2,taskDetailsOpen,()=>setTaskDetailsOpen(v=>!v),laneColors.review,windowWidth>=650?16:12)}
     {taskDetailsOpen?<>
    <View testID="task-detail-layout" style={{flexDirection:windowWidth>=820?'row':'column',alignItems:windowWidth>=820?'flex-start':'stretch',gap:14}}>
     {detailPanel('brief',tr("任务与交付"),<>
      {task.goal?txt(task.goal):null}
      {task.attachments?.length?txt(tr("启动附件：")+task.attachments.map(f=>f.name).join(tr("、")),'400',13,true):null}
      {task.role?txt(tr("角色：")+task.role.name+tr("\n范围：")+task.role.scope+tr("\n预期交付：")+task.role.deliverable):null}
      {task.handoff?txt(tr("交接：")+task.handoff):null}
      {task.evidence?txt((task.state==='starting'||task.state==='running')&&task.rework?tr("上一轮交付：")+task.evidence:tr("交付：")+task.evidence):null}
     </>,{flex:windowWidth>=820?2:undefined,minWidth:0})}
     {detailPanel('context',tr("项目与上游"),<>
    
    {taskModel(task)?txt((task.role?tr("模型："):tr("通用 Agent · "))+taskModel(task)):null}
    {taskModel(task)?txt(tr("推理强度：")+effortLabel(taskModel(task),taskEffort(task)),'600',13,true):null}
    {task.place?txt(tr("目标：")+locationText(task.place.serverId,task.place.workspaceId,task.place.label)+'\n'+task.place.directory):null}
    {task.sourceSession?txt(tr("上游独立会话：")+task.sourceSession.title+' · '+hostLabel(task.sourceSession.place.serverId)):null}
     {task.sourceId?txt(tr("上游：")+(board.tasks.find(x=>x.id===task.sourceId)?.title??task.sourceId)+' · '+upstreamState(board.tasks,task)):null}
    {task.sourceId?txt(task.sessionMode==='continue'?tr("继续原会话：")+(task.resumeId??tr("提交时确认")):tr("新开会话 · 带上游交接"),'600',13,true):null}
    {txt(tr("看板任务编号：")+task.id,'400',12,true)}
    {task.tag?txt((task.rework?tr("回复编号："):tr("启动编号："))+task.tag,'400',12,true):null}
    {task.agentId?txt(tr("主要会话：")+task.agentId):null}
    {task.links?.length&&!task.agentId?txt(linkedExecution(task)?tr("运行方式：继续 ")+linkedExecution(task)!.title:tr("运行前选择一个关联会话"),'600',13,true):null}
     </>,{flex:windowWidth>=820?1:undefined,minWidth:0})}
    </View>
        {nearby(task.place,task)}
     </>:null}
    </View>
   </>,null,true):null}
   {draft?frame(task&&task.id===draft.id?tr("编辑 / 派工"):tr("新建任务"),840,()=>setDraft(undefined),<>
    <View style={{...lane,gap:11}} testID="task-form-brief">
    {txt(tr("任务要求"),'700',15)}
    {input(tr("任务标题"),draft.title,x=>setDraft({...draft,title:x}),140,false,tr("可留空，按任务内容或附件命名"))}
    {input(tr("任务内容"),draft.goal,x=>setDraft({...draft,goal:x}),4000,true,tr("如果附件已经说明任务，可以留空"))}
    <View style={{...box,backgroundColor:surface1}} testID="task-input-files">
     {txt(tr("启动附件"),'700',14)}
     {txt(tr("截图或文本，启动时发给 Agent。"),'400',12,true)}
     {(draft.attachments??[]).map((f,i)=><View style={row} key={f.id+'-'+i}>{txt(f.name+' · '+Math.ceil(f.bytes/1024)+' KB','600',13)}{btn(tr("移除"),()=>setDraft({...draft,attachments:draft.attachments?.filter((_,index)=>index!==i)}),busy)}</View>)}
     {canPickTaskFiles()?btn(tr("+ 添加文件或截图"),()=>chooseTaskFiles(draft),busy||(draft.attachments?.length??0)>=maxInputFiles):txt(tr("当前客户端不支持选文件，请在 Windows 客户端添加。"),'400',12,true)}
    </View>
    </View>
    <View style={{...lane,gap:11}} testID="task-form-target">
    {txt(tr("执行配置"),'700',15)}
    <View style={{gap:5}}>
     {txt(tr("关联上游任务（可选）"),'600',12,true)}
     <View style={{...headingRow,position:'relative',paddingLeft:12,borderWidth:1,borderColor:upstreamOpen?focusBorder:border,borderRadius:9,backgroundColor:surface1}}>
      <Pressable accessibilityRole="button" accessibilityLabel={(draftSource?.title||draft.sourceSession?.title||draft.sourceId||tr("无上游任务"))+'▾'} accessibilityState={{expanded:upstreamOpen}} disabled={busy} onPress={()=>{
       closePopup();setUpstreamQuery('');setUpstreamSections({});setUpstreamOpen(!upstreamOpen);
      }} style={{flex:1,...headingRow,minHeight:40}}>
       <View style={{flex:1,minWidth:0,paddingRight:draft.sourceId||draft.sourceSession?44:0}}>{txt(draftSource?.title||draft.sourceSession?.title||draft.sourceId||tr("选择上游"),'600',13,!draft.sourceId&&!draft.sourceSession)}</View>
       {foldEdge(upstreamOpen)}
      </Pressable>
      {draft.sourceId||draft.sourceSession?<View style={{position:'absolute',right:42,top:0}}>{icon(tr("清除上游"),'×',()=>{setDraft({...draft,sourceId:'',sourceSession:undefined,handoff:'',sessionMode:undefined});setHandoffPreview(undefined);setUpstreamOpen(false)},undefined,busy)}</View>:null}
     </View>
     {upstreamOpen?<View testID="inline-upstream-picker" style={{...box,gap:8,backgroundColor:tintSurface(surface1,laneColors.running,0.1),borderColor:tintSurface(border,laneColors.running,0.24),padding:10}}>
    {input(tr("搜索上游任务"),upstreamQuery,setUpstreamQuery,120,false,tr("标题、项目或状态"))}
    {!upstreamGroups.some(c=>c.tasks.length)&&!standaloneUpstreams.length?txt(tr("未找到匹配的上游任务或在线会话。"),'400',13,true):null}
    {upstreamGroups.some(c=>c.tasks.length)?<View style={{gap:6}}>
     {sectionHead(tr("任务卡"),upstreamGroups.reduce((n,c)=>n+c.tasks.length,0),upstreamSections.tasks!==false,()=>setUpstreamSections(s=>({...s,tasks:s.tasks===false})),laneColors.backlog)}
     {upstreamSections.tasks!==false?upstreamGroups.filter(c=>c.tasks.length).map(c=><View key={c.label} style={{gap:4,paddingHorizontal:6}}>
     {txt(tr(c.label),'600',12,true)}
     {c.tasks.map(t=><View key={t.id}>
     {upstreamOption(t.title,(t.place?.label??tr("未指定项目"))+(t.state==='done'?tr(" · 已验收"):''),()=>{
      const p=draft.place??t.place;
      if(p&&!draft.place){setHost(p.serverId);resetModels();}
      setDraft({...draft,sourceId:t.id,sourceSession:undefined,place:p,sessionMode:undefined,handoff:((!draft.sourceSession&&(!draft.sourceId||draft.sourceId===t.id))?draft.handoff:'')||t.evidence||t.handoff});
      setHandoffPreview(undefined);setUpstreamOpen(false);
     },draft.sourceId===t.id)}
    </View>)}
    </View>):null}
    </View>:null}
    {standaloneUpstreams.length?<View style={{gap:5}}>
     {sectionHead(tr("独立 Agent 会话"),standaloneUpstreams.length,upstreamSections.agents!==false,()=>setUpstreamSections(s=>({...s,agents:s.agents===false})),laneColors.running)}
     {upstreamSections.agents!==false?standaloneUpstreams.slice(0,20).map(a=>{
      const key=sessionKey(a.serverId,a.id);
      return <View key={key}>{upstreamOption(a.title,hostLabel(a.serverId)+' · '+(a.workspaceName||a.cwd)+(a.needsInput?tr(" · 等待回答"):activeKeys.current.has(key)?tr(" · 执行中"):''),()=>{
       const place={serverId:a.serverId,workspaceId:a.workspaceId,directory:a.cwd,label:a.workspaceName||a.cwd,projectId:a.projectId};
       if(!draft.place){setHost(place.serverId);resetModels();}
       setDraft({...draft,sourceId:'',sourceSession:{agentId:a.id,title:a.title||a.id,place},place:draft.place??place,sessionMode:undefined,handoff:draft.sourceId||draft.sourceSession?'':draft.handoff});
       setHandoffPreview(undefined);setUpstreamOpen(false);
      },draft.sourceSession?.agentId===a.id&&draft.sourceSession?.place.serverId===a.serverId)}</View>;
     }):null}
     {upstreamSections.agents!==false&&standaloneUpstreams.length>20?txt(tr("仅显示前 20 项，可搜索会话标题或项目。"),'400',12,true):null}
    </View>:null}
     </View>:null}
    </View>
    
    {draft.sourceId?txt(upstreamState(board.tasks,draft),'600',13,true):null}
    {draftSource&&draftSource.state!=='done'?txt(tr("可以先把下游保存为待安排。上游验收后，再提交下游派工。"),'400',12,true):null}
    <View style={{flexDirection:windowWidth>=650?'row':'column',gap:10}}>
    <View style={{flex:1,minWidth:0}}>{chooser('targetHost',tr("目标主机"),host?hostLabel(host):tr("选择主机"))}</View>
    <View style={{flex:1,minWidth:0}}>{chooser('workspace',tr("工作区"),draft.place?.label??(host?tr("选择工作区"):tr("先选择目标主机")),()=>{
     if(!host){openPopup('targetHost');return;}
     if(!places.length&&live(host))void act(()=>listPlaces(host));
    })}</View>
    </View>
    {nearby(draft.place)}
    {draft.links?.length?<View style={{...lane,backgroundColor:tintSurface(surface1,laneColors.running,0.15)}}>
     {txt(tr("执行会话"),'700',14)}
     {draft.links.length===1?txt(linkedExecution(draft)?.title??tr("目标主机与原会话不一致"),'600',13):draft.links.map(l=><View key={sessionKey(l.serverId,l.id)}>{btn(l.title,()=>setDraft({...draft,linkedRunId:l.id,sessionMode:'continue'}),busy||l.serverId!==draft.place?.serverId,linkedExecution(draft)?.id===l.id)}</View>)}
     {txt(tr("沿用原对话和模型。原会话不在当前工作区或不能续跑时，不会新开 Agent。"),'400',12,true)}
    </View>:null}
    {!draft.links?.length&&(draftSource||draft.sourceSession)?<View style={lane}>
     {txt(tr("上游上下文怎么带过去"),'700',15)}
     <View style={row}>
      {btn(tr("继续上游会话"),()=>setDraft({...draft,sessionMode:'continue'}),busy||!resumable,draftMode==='continue')}
      {btn(tr("新开会话，带上游交接"),()=>setDraft({...draft,sessionMode:'new'}),busy,draftMode==='new')}
     </View>
     {txt(resumable?(draftMode==='continue'?tr("默认沿用原会话的聊天上下文和模型。原会话须空闲；上游是任务卡时须先验收。"):tr("新开的会话只收到下方交接文字，不自动读取上游聊天或复制文件。")):tr("没有同主机、同工作区的原会话可续用。新会话只带你核对过的交接文字。"),'400',12,true)}
    </View>:null}
    {(draft.sourceId||draft.sourceSession)&&draftMode==='new'?input(tr("上游交接（必填）"),draft.handoff,x=>setDraft({...draft,handoff:x}),6000,true):null}

    {draftSource&&draftMode==='new'?<>
     {btn(tr("生成交接草稿"),()=>setHandoffPreview(handoffDraft(draftSource,draft.goal)),busy)}
     {handoffPreview!==undefined?<View style={lane}>
      {input(tr("Markdown 交接草稿"),handoffPreview,setHandoffPreview,6000,true)}
      <View style={row}>{btn(tr("用草稿替换交接"),()=>{setDraft({...draft,handoff:handoffPreview.slice(0,6000)});setHandoffPreview(undefined);},busy)}
       {btn(tr("不应用草稿"),()=>setHandoffPreview(undefined),busy)}</View>
     </View>:null}
    </>:null}
    {chooser('template',tr("角色（可选）"),draft.role?.name??tr("通用 Agent"))}
    {draftMode==='new'?<View style={{flexDirection:windowWidth>=650?'row':'column',gap:10}}>
     <View style={{flex:1,minWidth:0}}>{chooser('taskModel',tr("模型 · 本任务"),draft.model??tr("自动选模型"),()=>{const p=draft.place;if(p&&live(p.serverId)){if(modelHost!==p.serverId||!models.length)loadModels(p.serverId,'taskModel',p.directory);else setModelQuery('');}})}</View>
     <View style={{flex:1,minWidth:0}}>{chooser('taskEffort',tr("推理强度 · 本任务"),effortLabel(draft.model,draft.effort))}</View>
    </View>:null}
    </View>
    {!draft.id.startsWith('PROPOSAL-')&&!board.tasks.some(t=>t.id===draft.id)?<View style={{...lane,gap:8}} testID="task-form-schedule">
     {txt(tr("运行跟踪"),'700',15)}
     <View style={{...row,alignItems:'flex-end'}}>
      {draftScheduleTime!==undefined?<ScheduleTime label={tr("启动时间")} value={draftScheduleTime} change={setDraftScheduleTime} ui={scheduleUi} disabled={busy}/>:null}
      <ScheduleCheckbox label={tr("定时启动")} checked={draftScheduleTime!==undefined} change={()=>setDraftScheduleTime(draftScheduleTime===undefined?'':undefined)} disabled={busy} ui={scheduleUi}/>
     </View>
     {draftScheduleTime!==undefined?txt(tr("到点时须保持 Agent 工作台打开。错过不会补跑。"),'400',12,true):null}
    </View>:null}
    {settings.saveError?txt(String(settings.saveError),'600',13):null}
    {notice?.includes(tr("保存确认"))?btn(tr("重新读取看板"),()=>{void act(async()=>{await settings.reload();setNotice(tr("已读取看板；若同一卡片已保存，请不要另建。"));});},busy):null}
   </>,    popup?.key==='targetHost'?hosts.map(h=><View key={h.serverId}>{btn(h.label+(h.status==='online'?'':tr(" · 离线")),()=>{
    if(h.serverId!==host){setDraft({...draft,place:undefined});resetModels();}
    openPopup('workspace');void act(async()=>{
     try{await listPlaces(h.serverId)}catch{throw Error(tr("无法读取 ")+h.label+tr(" 的工作区，请重试。"))}
    });
   },busy||h.status!=='online',host===h.serverId)}</View>):
   popup?.key==='workspace'?(places.length?places.map(p=><View key={p.workspaceId}>{btn(p.label+' · '+p.directory,()=>{
    if(p.workspaceId!==draft.place?.workspaceId||p.serverId!==draft.place?.serverId)resetModels();
    setDraft({...draft,place:p});
    closePopup();
   },busy,draft.place?.workspaceId===p.workspaceId&&draft.place?.serverId===p.serverId)}</View>):txt(busy?tr("读取工作区中…"):tr("没有可选工作区；请在目标主机打开项目后重试。"),'400',13,true)):
   popup?.key==='template'?<>
    {btn(tr("通用 Agent"),()=>{setDraft({...draft,role:undefined});closePopup()},busy,!draft.role)}
    {visiblePresets.length?txt(tr("内置预设"),'700',12,true):null}
    {visiblePresets.map(p=>{
     const presetRole=rolePresetDraft(p.key,'builtin-role:'+p.key);
     return <View key={presetRole.id}>{btn(p.name+tr(" · 预设"),()=>{
      setDraft({...draft,role:presetRole});closePopup();
     },busy,draft.role?.id===presetRole.id)}</View>;
    })}
    {board.roles.length?txt(tr("自定义角色"),'700',12,true):null}
    {board.roles.map(r=><View key={r.id}>{btn(r.name,()=>{setDraft({...draft,role:{...r,provider:'',effort:undefined}});closePopup()},busy,draft.role?.id===r.id)}</View>)}
   </>:popup?.key==='taskModel'?<>
    {btn(tr("自动选模型"),()=>{setDraft({...draft,model:undefined,effort:undefined});closePopup();},busy,!draft.model)}
    {modelMenu(draft.model,m=>setDraft({...draft,model:m.id,effort:draft.model===m.id&&m.efforts.some(o=>o.id===draft.effort)?draft.effort:undefined}),draft.place&&live(draft.place.serverId)?()=>loadModels(draft.place!.serverId,'taskModel',draft.place!.directory):undefined)}
   </>:popup?.key==='taskEffort'?effortMenu(draft.model,draft.effort,e=>setDraft({...draft,effort:e}),draft.place&&live(draft.place.serverId)?()=>loadModels(draft.place!.serverId,'taskEffort',draft.place!.directory):undefined):null,false,taskFormActions(draft)):null}
  </>}
 </ScrollView>
 {!blockingDialog?detailDock(false):null}
 </View>;
}









