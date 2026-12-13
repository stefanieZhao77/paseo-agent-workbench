import {resolveLocale,tr} from '../shared/i18n';
import {useState,type ReactNode} from 'react';
import {View,Text,Pressable} from 'react-native';
import type {Task} from '../shared/team';
import {localMinute,parseLocalMinute} from '../shared/schedule-anchor';
import {scheduleBinding,scheduleEligible,scheduleHasRuns,scheduleMatches,type TaskSchedule} from '../shared/task-schedule';

export type TrackingUi={
 fg:string; muted:string; border:string; surface:string; fieldSurface?:string;
 button:(label:string,action:()=>void,disabled?:boolean,primary?:boolean)=>ReactNode;
 field:(label:string,value:string,change:(v:string)=>void,max:number)=>ReactNode;
};
const line={flexDirection:'row' as const,alignItems:'center' as const,flexWrap:'wrap' as const,gap:8};
export function TrackingRow({ui,title,subtitle,badge,actions,children,divider=false}:{ui:TrackingUi;title:string;subtitle?:string;badge?:string;actions?:ReactNode;children?:ReactNode;divider?:boolean}){
 return <View style={{paddingVertical:10,gap:8,borderTopWidth:divider?1:0,borderColor:ui.border}}>
  <View style={{...line,flexWrap:'nowrap',justifyContent:'space-between',alignItems:'center'}}>
   <View style={{flex:1,minWidth:0,gap:2}}>
    <View style={line}>
     <Text style={{color:ui.fg,fontSize:14,fontWeight:'700',lineHeight:20}}>{title}</Text>
     {badge?<View style={{backgroundColor:ui.fieldSurface??ui.surface,borderColor:ui.border,borderWidth:1,borderRadius:6,paddingHorizontal:6}}><Text style={{color:ui.muted,fontSize:11,lineHeight:17}}>{badge}</Text></View>:null}
    </View>
    {subtitle?<Text style={{color:ui.muted,fontSize:12,lineHeight:18}}>{subtitle}</Text>:null}
   </View>
   {actions?<View style={{...line,flexWrap:'nowrap',flexShrink:0,gap:3}}>{actions}</View>:null}
  </View>
  {children}
 </View>;
}

export function ScheduleCheckbox({label,checked,change,disabled,ui}:{label:string;checked:boolean;change:()=>void;disabled:boolean;ui:TrackingUi}){
 return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked,disabled}} disabled={disabled} onPress={change} style={{...line,minHeight:34,opacity:disabled?.45:1}}>
  <View style={{width:17,height:17,borderWidth:1,borderRadius:4,borderColor:checked?'#4771d0':ui.border,backgroundColor:checked?'#4068c4':ui.surface,alignItems:'center',justifyContent:'center'}}>
   {checked?<Text style={{color:'#fff',fontSize:12,fontWeight:'700'}}>✓</Text>:null}
  </View><Text style={{color:ui.fg,fontSize:13,fontWeight:'600'}}>{label}</Text>
 </Pressable>;
}
export function ScheduleTime({label,value,change,ui,disabled}:{label:string;value:string;change:(v:string)=>void;ui:TrackingUi;disabled:boolean}){
 return typeof document==='undefined'?<>{ui.field(label,value,change,16)}</>:<View style={{gap:5,minWidth:0}}>
  <Text style={{color:ui.fg,fontSize:13,fontWeight:'600'}}>{label}</Text>
  <input type="datetime-local" aria-label={label} value={value} step={60} disabled={disabled} onChange={e=>change(e.currentTarget.value)}
   style={{color:ui.fg,border:'1px solid '+ui.border,borderRadius:9,minHeight:40,boxSizing:'border-box',maxWidth:'100%',padding:'0 10px',font:'inherit',fontSize:14,background:ui.fieldSurface??ui.surface,colorScheme:'light dark'}}/>
 </View>;
}
export function TaskSchedulePanel({task,busy,ui,save}:{task:Task;busy:boolean;ui:TrackingUi;save:(s?:TaskSchedule)=>Promise<boolean>}){
 const existing=task.schedule,kind=task.agentId?'reply':'start',valid=scheduleEligible(task,kind);
 const [original,O]=useState<number|undefined>(undefined);
 const [editing,E]=useState(false),[date,D]=useState(''),[repeat,R]=useState(false),[interval,I]=useState('30'),[note,N]=useState(''),[error,X]=useState('');
 const label=(s:string)=> <Text style={{color:ui.muted,fontSize:12,lineHeight:18}}>{s}</Text>;
 async function set(){
  const nextAt=parseLocalMinute(date,original);
  if(!(nextAt>Date.now())){X(tr("请选择将来的日期和时间。"));return;}
  const every=Number(interval);
  if(repeat&&(!/^\d+$/.test(interval)||every<15||every>43200)){X(tr("间隔请输入 15 到 43200 分钟。"));return;}
  if(!valid)return;
  if(await save({kind,nextAt,remaining:repeat?null:1,...(repeat?{intervalMin:every}:{}),note:kind==='reply'?note.trim():undefined,armedRev:task.rev,binding:scheduleBinding(task,kind)}))E(false);
 }
 function open(){
  const nextAt=scheduleHasRuns(existing)?existing.nextAt:undefined;
  O(nextAt);X('');D(nextAt===undefined?'':localMinute(nextAt));R(kind==='reply'&&!!existing?.intervalMin);
  I(String(existing?.intervalMin??30));N(existing?.note??'');E(true);
 }
 if(!valid&&!existing)return null;
 const isPending=scheduleHasRuns(existing)&&scheduleMatches(task,existing);
 const subtitle=existing?(isPending?(existing.kind==='reply'?tr("下次检查："):tr("计划启动："))+
  new Date(existing.nextAt).toLocaleString(resolveLocale())+(existing.intervalMin?tr(" · 每 ")+existing.intervalMin+tr(" 分钟")+(existing.remaining===null?'':tr(" · 旧计划剩余 ")+existing.remaining+tr(" 次")):''):
  scheduleHasRuns(existing)?tr("已暂停：原任务或会话已变化。"):tr("本计划已结束。")):
  kind==='reply'?tr("按时在原会话检查，不会新开任务。"):tr("选个时间启动这张任务卡。");
 return <View testID="task-schedule">
  <TrackingRow ui={ui} divider title={tr("定时")} subtitle={subtitle} actions={editing?null:<>
   {existing?ui.button(tr("取消定时"),()=>void save(),busy):null}
   {valid?ui.button(existing?tr("编辑定时"):kind==='reply'?tr("定时在原会话检查"):tr("设置定时启动"),open,busy):null}
  </>}>
   {existing?.last&&!editing?label(tr("上次 · ")+(existing.last.result==='reserved'?tr("已触发，请看原会话。"):tr("未执行。"))):null}
   {valid&&editing?<View style={{gap:9,borderTopWidth:1,borderColor:ui.border,paddingTop:10}}>
   <View style={{...line,alignItems:'flex-end'}}><ScheduleTime label={tr("首次执行时间")} value={date} change={D} disabled={busy} ui={ui}/>
    {kind==='reply'?<ScheduleCheckbox label={tr("重复")} checked={repeat} disabled={busy} change={()=>R(!repeat)} ui={ui}/>:null}
   </View>
   {kind==='reply'?<>
    {repeat?<View style={line}>
     <View style={{width:150}}>{ui.field(tr("间隔（分钟）"),interval,v=>{I(v);X('');},5)}</View>
     {label(tr("持续检查，直到取消定时或任务结束。"))}
    </View>:null}
    {ui.field(tr("检查重点（可选）"),note,N,500)}
   </>:null}
   {label(tr("到点时须保持 Agent 工作台打开。错过的轮次不会补跑。"))}
   {error?<Text accessibilityLiveRegion="polite" style={{color:ui.fg,fontSize:13}}>{error}</Text>:null}
   <View testID="schedule-actions" style={{...line,justifyContent:'flex-end'}}>
    {ui.button(tr("取消编辑"),()=>E(false),busy)}{ui.button(kind==='start'?tr("保存定时启动"):tr("保存定时检查"),()=>void set(),busy,true)}
   </View>
   </View>:null}
  </TrackingRow>
 </View>;
}
