import {localizedDiagnostic,resolveLocale,tr} from '../shared/i18n';
import {useEffect,useState,type ReactNode} from 'react';
import {View,Text,TextInput} from 'react-native';
import type {RunView,Tracking} from '../shared/run-tracking';
import {trackingSchema} from '../shared/tracking-rpc';
import {TrackingRow,type TrackingUi} from './task-schedule';
export const trackingLabel:Record<string,string>={'scope-complete':"范围已齐",'batch-open':"有剩余批次",unverified:"无法核实",missed:"该跑没跑",waiting:"等待启动",overdue:"运行超时",running:"本轮运行中",failed:"执行受阻或失败",added:"正常 · 有新增",zero:"正常 · 无新增"};
const date=(n?:number)=>n?new Date(n).toLocaleString(resolveLocale()):tr("暂无");
type NativeTracking={label:string;latestReport?:string;checkedAt:number};
export function TrackingPanel({value,result,native,busy,online,save,startBatch,startupPending,ui,schedule,runToken}:{value?:Tracking;result?:RunView;native?:NativeTracking;busy:boolean;online:boolean;startupPending?:boolean;save:(c?:Tracking)=>void;startBatch:(batch:Extract<Tracking,{mode:'batch'}>)=>void;ui:TrackingUi;schedule?:ReactNode;runToken?:string}){
 const batch=value?.mode==='batch'?value:undefined,legacy=value?.mode==='scheduled';
 const [editing,M]=useState(false),[confirmStop,Q]=useState(false);
 const [targets,T]=useState(''),[size,S]=useState('5'),[criterion,C]=useState(''),[err,E]=useState('');
 useEffect(()=>{M(false);Q(false);},[runToken]);
 const small=(s:string)=> <Text style={{color:ui.muted,fontSize:12,lineHeight:18}}>{s}</Text>;
 function begin(){
  T(batch?.targets.join('\n')??'');S(String(batch?.size??5));C(batch?.criterion??'');E('');Q(false);M(true);
 }
 function close(){E('');Q(false);M(false);}
 const targetList=[...new Set(targets.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
 function commit(){
  if(busy||!online||startupPending)return;
  const parsed=trackingSchema.safeParse({mode:'batch',targets:targetList,size:Number(size),criterion});
  if(!targetList.length||!/^\d+$/.test(size)||+size<1||+size>20||!criterion.trim()||!parsed.success||parsed.data.mode!=='batch'){
   E(tr("请填写目标和验收条件，每批件数须为 1 到 20。"));return;
  }
  E('');
  startBatch(parsed.data);
 }
 const field=(label:string,value:string,change:(v:string)=>void,multi=false,hint?:string)=><View style={{gap:5,minWidth:0}}>
  <Text style={{color:ui.fg,fontSize:13,fontWeight:'600'}}>{label}</Text>
  <TextInput accessibilityLabel={label} value={value} onChangeText={change} editable={!busy}
   maxLength={multi?(label===tr("目标清单")?16000:1200):2} multiline={multi} keyboardType={multi?'default':'number-pad'} placeholder={hint} placeholderTextColor={ui.muted}
   style={{color:ui.fg,backgroundColor:ui.fieldSurface??ui.surface,borderColor:ui.border,borderWidth:1,borderRadius:8,minHeight:multi?(label===tr("目标清单")?90:60):40,
    padding:9,fontSize:13,lineHeight:20,textAlignVertical:multi?'top':'center'}}/>
 </View>;
 const evidence=value&&result&&result.status!=='project-checkpoint'?result:undefined;
 const title=legacy?tr("旧版调度记录"):tr("分批执行");
 const subtitle=legacy?tr("只读，不会触发任务。"):batch?batch.targets.length+tr(" 个目标 · 每批最多 ")+batch.size+tr(" 项"):tr("每批跑完先验收，再由你启动下一批。");
 return <View testID="tracking-surface" style={{borderWidth:1,borderColor:ui.border,borderRadius:10,backgroundColor:ui.surface,paddingHorizontal:12}}>
  <TrackingRow ui={ui} title={title} subtitle={subtitle} badge={!online&&value?tr("主机离线"):startupPending?tr("启动待核对"):native?.label??(evidence&&tr(trackingLabel[evidence.status]??"项目进度"))}
   actions={editing?null:legacy?ui.button(tr("停用记录"),()=>Q(!confirmStop),busy):ui.button(batch?tr("编辑分批"):tr("设置分批"),begin,busy)}>
   {!editing&&evidence?.verified!==undefined?small(tr("已核验 ")+evidence.verified+' / '+evidence.total+(evidence.next?.length?tr(" · 下一批：")+evidence.next.join(tr("、")):'')):null}
   {!editing&&evidence&&evidence.status!=='unverified'?small(localizedDiagnostic(evidence.detail)+' · '+date(evidence.checkedAt)):null}
   {!editing&&evidence?.artifact?small(tr("产物：")+evidence.artifact):null}
   {!editing&&legacy&&evidence?small(tr("最近启动：")+date(evidence.latestAt)+tr(" · 最近成功：")+date(evidence.lastSuccessAt)):null}
   {!editing&&evidence?.status==='unverified'&&(!native||legacy)?small(tr("尚无可核实的运行记录。")):null}
   {confirmStop&&!editing?<View style={{gap:8}}>
    {small(tr("停用只移除这张卡的跟踪设置，不会停止原会话。"))}
    <View style={{flexDirection:'row',gap:8,justifyContent:'flex-end'}}>
     {ui.button(tr("取消"),()=>Q(false),busy)}{ui.button(tr("确认停用"),()=>{Q(false);save();},busy,true)}
    </View>
   </View>:null}
   {editing?<View testID="batch-fields" style={{gap:12,borderTopWidth:1,borderColor:ui.border,paddingTop:12}}>
    <View style={{flexDirection:'row',alignItems:'flex-start',gap:12,flexWrap:'wrap'}}>
     <View style={{flexGrow:1,flexShrink:1,flexBasis:230,minWidth:0,gap:4}}>
      {field(tr("目标清单"),targets,T,true,tr("每行填写一个目标"))}
      {small(targetList.length?tr("已填 ")+targetList.length+tr(" 个目标 · 一行一项"):tr("用名称或编号区分目标，一行一项。"))}
     </View>
     <View style={{width:108,gap:4}}>{field(tr("每批条数"),size,S)}{small(tr("1–20 项"))}</View>
    </View>
    {field(tr("验收条件"),criterion,C,true,tr("说明这一批怎样才算完成"))}
    {err?<Text accessibilityLiveRegion="polite" style={{color:ui.fg,fontWeight:'600',fontSize:13}}>{err}</Text>:null}
    <View testID="batch-footer" style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:6,borderTopWidth:1,borderColor:ui.border,paddingTop:8}}>
     <View style={{flexGrow:1,flexShrink:1,minWidth:0,alignItems:'flex-start',gap:4}}>
      {small(startupPending?tr("先核对上次启动，避免重复执行。"):!online?tr("目标主机离线，连接后才能启动。"):tr("会立即启动一批，不会自动接着跑。"))}
      {batch?ui.button(confirmStop?tr("确认停用分批"):tr("停用分批"),()=>{if(confirmStop){close();save();}else Q(true);},busy):null}
     </View>
     <View style={{flexDirection:'row',alignItems:'center',gap:6,marginLeft:'auto'}}>
      {ui.button(tr("取消"),close,busy)}
      {ui.button(tr("保存并启动"),commit,busy||!online||!!startupPending,true)}
     </View>
    </View>
   </View>:null}
  </TrackingRow>
  {schedule}
 </View>;
}

