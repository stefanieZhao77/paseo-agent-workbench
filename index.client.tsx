import {useWorkbenchLanguage} from './client/language';
import {tr} from './shared/i18n';
import type { PluginClientContext, PluginSidebarItemProps } from '@getpaseo/plugin/client';
import { SidebarRow } from '@getpaseo/plugin/client/ui';
import { TeamBoard } from './client/board';
import { ProposalSettings } from './client/proposal-settings';
function Entry({currentScreen,openScreen}:PluginSidebarItemProps){
 useWorkbenchLanguage();
 return <SidebarRow label={tr("Agent 工作台")} icon="Columns3" active={currentScreen?.screenId==='team-board'} onPress={()=>openScreen({screenId:'team-board'})}/>;
}
export default function contribute(client:PluginClientContext){
 client.addScreen({id:'team-board',title:tr("Agent 工作台"),Component:TeamBoard});
 client.addSettingsScreen?.({id:'agent-dispatch-suggestions',title:tr("Agent 派工建议"),icon:'Columns3',Component:ProposalSettings});
 client.addSidebarHeaderItem({id:'team-board',title:tr("Agent 工作台"),Component:Entry});
 return () => {};
}
