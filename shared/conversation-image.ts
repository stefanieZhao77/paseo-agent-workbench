import {defineRpc} from '@getpaseo/plugin';
import {z} from 'zod';
export type ConversationImageScope={serverId:string;agentId:string;workspaceId:string;cwd:string};
const key=z.string().min(1).max(240);
export const conversationImage=defineRpc({name:'conversation.image',input:z.object({
 serverId:key,agentId:key,workspaceId:key,cwd:z.string().min(1).max(3000),href:z.string().max(4000).regex(/^file:\/\/\/(?!\/)/i),
}),output:z.object({base64:z.string().max(700000).nullable()})});
