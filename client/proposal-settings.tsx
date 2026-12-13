import {localizedDiagnostic,tr} from '../shared/i18n';
import {useWorkbenchLanguage} from './language';
import {useRef,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {useHosts,useSettings,type PluginSurfaceProps} from '@getpaseo/plugin/client';
import {boardSettings} from '../shared/settings';
import {settingsPayload} from '../shared/team';

export function ProposalSettings({host,theme}:PluginSurfaceProps){
 const settings=useSettings(boardSettings),hosts=useHosts();
 useWorkbenchLanguage(settings.status==='ready'?settings.values.localePreference:undefined);
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 const online=!!host?.id&&hosts.some(h=>h.serverId===host.id&&h.status==='online');
 const active=settings.status==='ready'&&settings.values.proposalPilotHost===host?.id;
 const toggle=async()=>{
  if(!online||lock.current||settings.status!=='ready')return;
  lock.current=true;setBusy(true);setNotice('');
  try{
   if(!await settings.save(settingsPayload({...settings.values,proposalPilotHost:active?undefined:host.id}),settings.revision))throw Error(tr("未确认保存。请重新读取设置，勿重复操作。"));
   setNotice(active?tr("已关闭派工建议，已有会话不能再提交新建议。"):tr("已开启派工建议；已绑定看板的会话在下次正常打开时才会获得工具。没有重开或启动会话。"));
  }catch(e){setNotice(e instanceof Error?localizedDiagnostic(e.message):String(e));}
  finally{lock.current=false;setBusy(false);}
 };
 const disabled=busy||!online||settings.status!=='ready';
 const style={color:theme.colors.foreground,fontSize:14,lineHeight:21};
 return <View style={{padding:20,gap:10}} testID="proposal-settings">
  <Text style={{...style,fontWeight:'700',fontSize:18}}>{tr("Agent 派工建议")}</Text>
  <Text style={style}>{tr("只对当前主机生效：")+(host?.label||tr("未识别主机"))+tr("。已绑定任务的会话可提出认领或新任务建议。建议仅在「待我批准」显示，不会自动认领、派工或启动。")}</Text>
  <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={()=>{void toggle();}} style={{alignSelf:'flex-start',padding:10,borderWidth:1,borderRadius:8,borderColor:theme.colors.border,opacity:disabled?0.5:1}}>
   <Text style={style}>{active?tr("关闭本机派工建议"):tr("启用本机派工建议")}</Text>
  </Pressable>
  {notice?<Text accessibilityLiveRegion="polite" style={style}>{notice}</Text>:null}
  {!online?<Text style={style}>{tr("当前设置主机离线。")}</Text>:null}
 </View>;
}
