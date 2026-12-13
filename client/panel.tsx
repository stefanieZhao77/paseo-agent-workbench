import {tr} from '../shared/i18n';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { usePaseo, useWorkspace, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { buildPrompt, isDemoDirectory } from '../shared/handoff';
const goalDefault=()=>tr("给一间虚构工作室设计一个 30 分钟的远程需求澄清会：产出三项核心议题，并写清楚会后交给谁。");
const rulesDefault=()=>tr("参与者最多三人，总时长 30 分钟；尚无预算，不许替客户作出任何承诺。");
type StageKey = 'planner' | 'reviewer';
type Run = { id?: string; state: string };
type Snapshot = { goal: string; rules: string; role: string; handoff: string; model: string; prompt: string };
export function HandoffPanel({ workspaceId, theme }: PluginWorkspacePanelProps) {
  const ws = useWorkspace(workspaceId, ({ name, directory }) => ({ name, directory }));
  // Reset local state when changing the selected workspace.
  return <Lab key={workspaceId} directory={ws?.directory ?? ''} workspaceId={workspaceId} colors={theme.colors}/>;
}
function Lab({workspaceId,directory,colors}: {workspaceId:string;directory:string;colors:PluginWorkspacePanelProps['theme']['colors']}) {
  const paseo = usePaseo();
  const init = useRef('demo-' + Date.now().toString(36));
  const locks = useRef<Record<StageKey,boolean>>({planner:false, reviewer:false});
  const [goal,setGoal]=useState(goalDefault());
  const [rules,setRules]=useState(rulesDefault());
  const [roleA,setRoleA]=useState(tr("方案员：基于已知条件提出可行议程，标注假设，不代替用户承诺。"));
  const [roleB,setRoleB]=useState(tr("复核员：检验时间是否闭合、责任人是否明确；提出至少一项缺失信息。"));
  const [modelA,setModelA]=useState('codex');
  const [modelB,setModelB]=useState('codex');
  const [notes,setNotes]=useState(tr("仅 A 可见的测试信息：青松-62。不要把这行写进交接。"));
  const [handoff,setHandoff]=useState('');
  const [snap,setSnap]=useState<Snapshot>();
  const [a,setA]=useState<Run>();
  const [b,setB]=useState<Run>();
  const [error,setError]=useState('');
  const ready=isDemoDirectory(directory);
  const ink=colors.foreground, line=colors.border;
  function field(label:string,value:string,onChangeText:(v:string)=>void,maxLength=3000,editable=true,multiline=true) {
    return <View style={{gap:4}}><Text style={{color:ink,fontWeight:'600'}}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} maxLength={maxLength} multiline={multiline} editable={editable}
       style={{color:ink,borderColor:line,borderWidth:1,borderRadius:6,padding:9,minHeight:multiline?52:36,opacity:editable?1:0.7}}/></View>;
  }
  function action(label:string,onPress:()=>void,disabled=false) {
    return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
      style={{borderColor:line,borderWidth:1,borderRadius:6,padding:9,opacity:disabled?0.5:1}}><Text style={{color:ink,fontWeight:'600'}}>{label}</Text></Pressable>;
  }
  function provider(value:string) {
    const p=value.trim();
    if(!/^[a-zA-Z0-9_.:-]+(?:\/[a-zA-Z0-9_.:-]+)*$/.test(p) || p.length>110) throw new Error(tr("请填写该主机支持的 provider 或 provider/model。"));
    return p;
  }
  function preview() {
    setError('');
    try {
      if (!a?.id) throw new Error(tr("请先创建 A，再从其会话中挑选可交接的输出。"));
      const model=provider(modelB);
      setSnap({goal,rules,role:roleB,handoff,model,prompt:buildPrompt('reviewer',{key:init.current,goal,rules,role:roleB,handoff})});
    } catch (e) { setSnap(undefined); setError(e instanceof Error?e.message:String(e)); }
  }
  async function launch(which:StageKey) {
    if(!ready || locks.current[which] || (which==='reviewer'&&!snap)) return;
    setError('');
    const setRun=which==='planner'?setA:setB;
    try {
      const prompt=which==='planner'
        ? buildPrompt('planner',{key:init.current,goal,rules,role:roleA,privateNotes:notes})
        : snap!.prompt;
      const model=which==='planner'?provider(modelA):snap!.model;
      locks.current[which]=true;
      setRun({state:tr("正在创建；不重复提交")});
      const ag=await paseo.workspaces.ref(workspaceId).agents.create({
        config:{provider:model}, title:'[Handoff '+init.current+'] '+(which==='planner'?tr("A 方案员"):tr("B 复核员")),
        prompt, labels:{'handoff-lab':init.current,stage:which}
      });
      setRun({id:ag.id,state:tr("已启动")});
    } catch(e) {
      if(locks.current[which]) setRun({state:tr("启动结果不明；先查工作区，勿重复提交")});
      setError(e instanceof Error?e.message:String(e));
    }
  }
  return <ScrollView contentContainerStyle={{padding:16,gap:11}}>
    <Text style={{color:ink,fontSize:21,fontWeight:'700'}}>{tr("角色接力 · Handoff Lab")}</Text>
    <Text style={{color:ink}}>{tr("任务")}{init.current} ｜ {directory || tr("未读到工作区")}</Text>
    <Text style={{color:ink}}>{ready?tr("只用合成数据。A 和 B 都在这个试验工作区。"):tr("仅允许从名为 paseo-handoff-demo 的独立试验工作区启动 Agent。")}</Text>
    {field(tr("共同目标"),goal,v=>{setGoal(v);setSnap(undefined)},3000,!a)}
    {field(tr("共同约束"),rules,v=>{setRules(v);setSnap(undefined)},3000,!a)}
    {field(tr("角色 A"),roleA,setRoleA,2000,!a)}
    {field(tr("A 模型：provider 或 provider/model"),modelA,setModelA,110,!a,false)}
    {field(tr("仅 A 的补充：不要粘贴真实秘密"),notes,setNotes,4000,!a)}
    {action(tr("启动 A"),()=>{void launch('planner')},!ready || !!a)}
    {a&&<Text selectable style={{color:ink}}>A：{a.state} {a.id??''}{tr("。在当前工作区按 [Handoff")}{init.current}{tr("] 找会话。")}</Text>}
    {field(tr("角色 B"),roleB,v=>{setRoleB(v);setSnap(undefined)},2000,!b)}
    {field(tr("B 模型：provider 或 provider/model"),modelB,v=>{setModelB(v);setSnap(undefined)},110,!b,false)}
    {field(tr("从 A 的输出中选择要给 B 的内容（先检查再粘贴）"),handoff,v=>{setHandoff(v);setSnap(undefined)},6000,!b)}
    {action(tr("预览 B 将收到的完整提示"),preview,!a?.id || !!b)}
    {snap&&<View style={{borderColor:line,borderWidth:1,borderRadius:6,padding:9,gap:5}}>
      <Text style={{color:ink,fontWeight:'700'}}>{tr("即将发送给")}{snap.model}</Text><Text style={{color:ink}} selectable>{snap.prompt}</Text>
    </View>}
    {action(tr("确认这份上下文并启动 B"),()=>{void launch('reviewer')},!ready || !snap || !!b)}
    {b&&<Text selectable style={{color:ink}}>B：{b.state} {b.id??''}{tr("。成果请在 B 会话核对，未自动验收。")}</Text>}
    {error?<Text selectable style={{color:ink}}>{tr("提示：")}{error}</Text>:null}
    <Text style={{color:ink}}>{tr("本版不写 Beads、不定时派活、不取历史聊天。关闭或重载面板会丢失草稿，请从工作区会话核对已启动的任务。")}</Text>
  </ScrollView>;
}
